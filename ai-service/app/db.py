from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import json
import logging
import secrets
import threading
from typing import Any

import pymysql
from pymysql.cursors import DictCursor

from .config import settings

logger = logging.getLogger("resolveai.db")

_USER_LOCKS_GUARD = threading.Lock()
_USER_THREAD_LOCKS: dict[int, threading.RLock] = {}


def _get_user_thread_lock(user_id: int) -> threading.RLock:
    uid = int(user_id)
    with _USER_LOCKS_GUARD:
        lock = _USER_THREAD_LOCKS.get(uid)
        if lock is None:
            lock = threading.RLock()
            _USER_THREAD_LOCKS[uid] = lock
        return lock


@contextmanager
def user_submission_lock(user_id: int, timeout_seconds: int = 15):
    """
    Serialize complaint evaluation + ticket persistence per customer across threads
    (in-process RLock) and across worker processes (MySQL advisory GET_LOCK).
    Prevents concurrent identical submissions from creating duplicate tickets.
    """
    uid = int(user_id)
    thread_lock = _get_user_thread_lock(uid)
    lock_name = f"resolveai_complaint_user_{uid}"
    with thread_lock:
        conn = None
        mysql_locked = False
        try:
            conn = get_mysql_connection(autocommit=True)
            with conn.cursor() as cur:
                cur.execute("SELECT GET_LOCK(%s, %s) AS acquired", (lock_name, int(timeout_seconds)))
                row = cur.fetchone()
                mysql_locked = bool(row and row.get("acquired") == 1)
                if not mysql_locked:
                    logger.warning(
                        "MySQL GET_LOCK timed out for user_id=%s; proceeding under in-process thread lock.",
                        uid,
                    )
        except Exception as exc:
            logger.debug(
                "MySQL advisory lock unavailable for user_id=%s (%s); using in-process thread lock.",
                uid,
                exc,
            )
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
                conn = None

        try:
            yield
        finally:
            if conn is not None:
                try:
                    if mysql_locked:
                        with conn.cursor() as cur:
                            cur.execute("SELECT RELEASE_LOCK(%s)", (lock_name,))
                except Exception:
                    logger.debug("Failed releasing MySQL advisory lock for user_id=%s", uid)
                finally:
                    try:
                        conn.close()
                    except Exception:
                        pass


def get_mysql_connection(autocommit: bool = True):
    return pymysql.connect(
        host=settings.db_host,
        port=settings.db_port,
        user=settings.db_user,
        password=settings.db_password,
        database=settings.db_name,
        charset="utf8mb4",
        cursorclass=DictCursor,
        autocommit=autocommit,
    )


@contextmanager
def mysql_cursor():
    conn = get_mysql_connection(autocommit=True)
    try:
        with conn.cursor() as cursor:
            yield cursor
    finally:
        conn.close()


@contextmanager
def mysql_transaction():
    conn = get_mysql_connection(autocommit=False)
    try:
        conn.begin()
        with conn.cursor() as cursor:
            yield cursor
        conn.commit()
    except Exception:
        logger.exception("MySQL write transaction failed; rolling back changes.")
        try:
            conn.rollback()
        except Exception:
            logger.exception("MySQL transaction rollback encountered an error.")
        raise
    finally:
        conn.close()


def check_db_health() -> bool:
    with mysql_cursor() as cur:
        cur.execute("SELECT 1 AS ok")
        row = cur.fetchone()
        return bool(row and row.get("ok") == 1)


def generate_ticket_code() -> str:
    date_part = datetime.now(timezone.utc).strftime("%Y%m%d")
    suffix = secrets.token_hex(2).upper()
    return f"RSV-{date_part}-{suffix}"


def _json_dumps(value: Any) -> str | None:
    if value is None:
        return None
    return json.dumps(value, ensure_ascii=False)


def _parse_json_field(value: Any, default: Any):
    if value is None:
        return default
    if isinstance(value, (list, dict)):
        return value
    if isinstance(value, (bytes, bytearray)):
        value = value.decode("utf-8", errors="ignore")
    if isinstance(value, str):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return default
    return default


def fetch_customer_open_complaints(user_id: int) -> list[dict[str, Any]]:
    with mysql_cursor() as cur:
        cur.execute(
            """
            SELECT id, ticket_code, user_id, appliance_type, brand, model,
                   complaint_category, issue_summary, issue_signature, description,
                   priority, safety_risk, status, escalation_status,
                   customer_confirmation_status, repeat_count, parent_ticket_id,
                   ai_solution_summary, escalated_reason, overdue_after,
                   resolved_at, created_at, updated_at
            FROM complaints
            WHERE user_id = %s
            ORDER BY updated_at DESC, created_at DESC
            LIMIT 100
            """,
            (user_id,),
        )
        rows = list(cur.fetchall() or [])
        if rows:
            complaint_ids = [int(r["id"]) for r in rows]
            placeholders = ",".join(["%s"] * len(complaint_ids))
            cur.execute(
                f"""
                SELECT complaint_id, booking_code, status, technician_notes, preferred_date, updated_at
                FROM technician_bookings
                WHERE complaint_id IN ({placeholders})
                ORDER BY created_at DESC, id DESC
                """,
                tuple(complaint_ids),
            )
            booking_rows = cur.fetchall() or []
            latest_booking_by_cid: dict[int, dict[str, Any]] = {}
            for b in booking_rows:
                cid = int(b["complaint_id"])
                if cid not in latest_booking_by_cid:
                    latest_booking_by_cid[cid] = b

            for r in rows:
                b = latest_booking_by_cid.get(int(r["id"]))
                r["technician_remarks"] = b.get("technician_notes") if b else None
                r["latest_booking_status"] = b.get("status") if b else None
                r["latest_booking_code"] = b.get("booking_code") if b else None

            cur.execute(
                f"""
                SELECT complaint_id, message_text, agent_name, created_at
                FROM complaint_messages
                WHERE complaint_id IN ({placeholders})
                  AND sender_type = 'ai_agent'
                ORDER BY created_at DESC, id DESC
                """,
                tuple(complaint_ids),
            )
            ai_msg_rows = cur.fetchall() or []
            latest_ai_by_cid: dict[int, str] = {}
            for m in ai_msg_rows:
                cid = int(m["complaint_id"])
                if cid not in latest_ai_by_cid and m.get("message_text"):
                    latest_ai_by_cid[cid] = str(m["message_text"])

            for r in rows:
                cid = int(r["id"])
                r["latest_ai_message"] = latest_ai_by_cid.get(cid)
        return rows


def fetch_customer_assistant_interactions(user_id: int, limit: int = 30) -> list[dict[str, Any]]:
    """Fetch persisted Ask AI Q&A history strictly scoped to a single customer user_id."""
    with mysql_cursor() as cur:
        cur.execute(
            """
            SELECT id, user_id, appliance_type, brand, question_text, question_signature,
                   answer_text, intent, detected_appliance, detected_brand,
                   error_codes_json, safety_warning, follow_up_questions_json,
                   rag_sources_json, grounded_by, recommend_formal_complaint, created_at
            FROM assistant_interactions
            WHERE user_id = %s
            ORDER BY created_at DESC, id DESC
            LIMIT %s
            """,
            (int(user_id), int(limit)),
        )
        rows = list(cur.fetchall() or [])
        for r in rows:
            r["error_codes"] = _parse_json_field(r.get("error_codes_json"), [])
            r["follow_up_questions"] = _parse_json_field(r.get("follow_up_questions_json"), [])
            r["rag_sources"] = _parse_json_field(r.get("rag_sources_json"), [])
        return rows


def save_assistant_interaction(
    *,
    user_id: int,
    appliance_type: str,
    brand: str,
    question_text: str,
    question_signature: str,
    answer_text: str,
    intent: str,
    detected_appliance: str,
    detected_brand: str | None,
    error_codes: list[str] | None = None,
    safety_warning: str = "",
    follow_up_questions: list[str] | None = None,
    rag_sources: list[dict[str, Any]] | None = None,
    grounded_by: str = "gemini_general_guidance",
    recommend_formal_complaint: bool = False,
) -> int:
    """Persist an Ask AI interaction for a customer so future sessions remember previous answers."""
    with mysql_transaction() as cur:
        cur.execute(
            """
            INSERT INTO assistant_interactions (
              user_id, appliance_type, brand, question_text, question_signature,
              answer_text, intent, detected_appliance, detected_brand,
              error_codes_json, safety_warning, follow_up_questions_json,
              rag_sources_json, grounded_by, recommend_formal_complaint
            ) VALUES (
              %s, %s, %s, %s, %s,
              %s, %s, %s, %s,
              %s, %s, %s,
              %s, %s, %s
            )
            """,
            (
                int(user_id),
                (appliance_type or "other_appliance")[:64],
                (brand or "")[:80],
                question_text,
                question_signature[:191],
                answer_text,
                (intent or "troubleshooting")[:48],
                (detected_appliance or "other_appliance")[:64],
                detected_brand[:80] if detected_brand else None,
                _json_dumps(error_codes or []),
                safety_warning or "",
                _json_dumps(follow_up_questions or []),
                _json_dumps(rag_sources or []),
                (grounded_by or "gemini_general_guidance")[:64],
                1 if recommend_formal_complaint else 0,
            ),
        )
        return int(cur.lastrowid)


def find_available_technicians(appliance_type: str = "", brand: str = "") -> list[dict[str, Any]]:
    with mysql_cursor() as cur:
        cur.execute(
            """
            SELECT tp.user_id, tp.appliance_expertise_json, tp.brand_expertise_json,
                   tp.service_area, tp.is_available, u.full_name
            FROM technician_profiles tp
            INNER JOIN users u ON u.id = tp.user_id
            WHERE tp.is_available = 1
            ORDER BY tp.updated_at DESC
            LIMIT 50
            """
        )
        rows = cur.fetchall() or []

    norm_app = (appliance_type or "").strip().lower()
    norm_brand = (brand or "").strip().lower()
    matched: list[dict[str, Any]] = []
    for row in rows:
        appliances = _parse_json_field(row.get("appliance_expertise_json"), [])
        brands = _parse_json_field(row.get("brand_expertise_json"), [])
        app_ok = not norm_app or not appliances or any(str(a).lower() == norm_app for a in appliances)
        if not app_ok:
            continue
        brand_ok = (
            not norm_brand
            or norm_brand in {"other", "generic", "unspecified", "unknown"}
            or not brands
            or any(str(b).lower() == norm_brand for b in brands)
        )
        matched.append(
            {
                "user_id": int(row["user_id"]),
                "full_name": row.get("full_name") or "Technician",
                "service_area": row.get("service_area") or "",
                "brand_match": bool(brand_ok),
            }
        )
    matched.sort(key=lambda item: (0 if item["brand_match"] else 1))
    return matched


def _fetch_complaint_row(cur, complaint_id: int) -> dict[str, Any] | None:
    cur.execute("SELECT * FROM complaints WHERE id = %s LIMIT 1", (complaint_id,))
    row = cur.fetchone()
    if not row:
        return None
    row["rag_sources"] = _parse_json_field(row.get("rag_sources_json"), [])
    row["vision_analysis"] = _parse_json_field(row.get("vision_analysis_json"), None)
    row["safety_warnings"] = _parse_json_field(row.get("safety_warnings_json"), [])
    row["agent_trace"] = _parse_json_field(row.get("agent_trace_json"), [])
    parent_id = row.get("parent_ticket_id")
    if parent_id:
        try:
            cur.execute(
                "SELECT ticket_code, issue_summary, ai_solution_summary FROM complaints WHERE id = %s LIMIT 1",
                (int(parent_id),),
            )
            parent_row = cur.fetchone()
            if parent_row:
                row["parent_ticket_code"] = parent_row.get("ticket_code")
                row["parent_issue_summary"] = parent_row.get("issue_summary")
                row["parent_ai_solution_summary"] = parent_row.get("ai_solution_summary")
        except Exception:
            pass
    return row


def fetch_complaint_by_id(complaint_id: int, cursor=None) -> dict[str, Any] | None:
    if cursor is not None:
        return _fetch_complaint_row(cursor, complaint_id)
    with mysql_cursor() as cur:
        return _fetch_complaint_row(cur, complaint_id)


def fetch_latest_booking_for_complaint(complaint_id: int) -> dict[str, Any] | None:
    with mysql_cursor() as cur:
        cur.execute(
            """
            SELECT id, booking_code, technician_user_id, status, preferred_date, updated_at
            FROM technician_bookings
            WHERE complaint_id = %s
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (complaint_id,),
        )
        return cur.fetchone()


def compute_overdue_deadline(priority: str) -> datetime:
    now = datetime.now(timezone.utc)
    hours_map = {
        "critical": 4,
        "high": 12,
        "medium": 48,
        "low": 72,
    }
    hours = hours_map.get(priority, 48)
    return (now + timedelta(hours=hours)).replace(tzinfo=None)


def _insert_complaint_ticket(cur, data: dict[str, Any]) -> int:
    ticket_code = generate_ticket_code()
    overdue_after = compute_overdue_deadline(data.get("priority", "medium"))
    cur.execute(
        """
        INSERT INTO complaints (
          ticket_code, user_id, appliance_type, brand, model,
          complaint_category, issue_summary, issue_signature, description,
          priority, safety_risk, status, escalation_status,
          customer_confirmation_status, assigned_queue,
          technician_assignment_status, customer_notification_status,
          diagnosis_confidence, repeat_count, parent_ticket_id,
          ai_solution_summary, rag_sources_json, vision_analysis_json,
          safety_warnings_json, agent_trace_json,
          needs_customer_confirmation, customer_confirmed_resolved,
          escalated_reason, escalated_at, overdue_after, last_customer_activity_at
        ) VALUES (
          %s, %s, %s, %s, %s,
          %s, %s, %s, %s,
          %s, %s, %s, %s,
          %s, %s,
          %s, %s,
          %s, %s, %s,
          %s, %s, %s,
          %s, %s,
          %s, 0,
          %s, %s, %s, NOW()
        )
        """,
        (
            ticket_code,
            int(data["user_id"]),
            data["appliance_type"],
            data.get("brand", ""),
            data.get("model", ""),
            data.get("complaint_category", "general_support"),
            data["issue_summary"][:255],
            data["issue_signature"][:160],
            data["description"],
            data.get("priority", "medium"),
            data.get("safety_risk", "low"),
            data.get("status", "Open"),
            data.get("escalation_status", "none"),
            data.get("customer_confirmation_status", "not_requested"),
            data.get("assigned_queue"),
            str(data.get("technician_assignment_status", "unassigned"))[:64],
            str(data.get("customer_notification_status", "pending"))[:64],
            data.get("diagnosis_confidence"),
            int(data.get("repeat_count", 1)),
            data.get("parent_ticket_id"),
            data.get("ai_solution_summary"),
            _json_dumps(data.get("rag_sources", [])),
            _json_dumps(data.get("vision_analysis")),
            _json_dumps(data.get("safety_warnings", [])),
            _json_dumps(data.get("agent_trace", [])),
            1 if data.get("needs_customer_confirmation", False) else 0,
            data.get("escalated_reason"),
            data.get("escalated_at"),
            overdue_after,
        ),
    )
    return int(cur.lastrowid)


def _update_complaint_ticket(cur, complaint_id: int, data: dict[str, Any]) -> None:
    cur.execute(
        """
        UPDATE complaints
        SET complaint_category = COALESCE(%s, complaint_category),
            priority = %s,
            safety_risk = %s,
            status = %s,
            escalation_status = %s,
            customer_confirmation_status = %s,
            assigned_queue = COALESCE(%s, assigned_queue),
            technician_assignment_status = COALESCE(%s, technician_assignment_status),
            customer_notification_status = COALESCE(%s, customer_notification_status),
            diagnosis_confidence = COALESCE(%s, diagnosis_confidence),
            repeat_count = %s,
            ai_solution_summary = %s,
            rag_sources_json = %s,
            vision_analysis_json = COALESCE(%s, vision_analysis_json),
            safety_warnings_json = %s,
            agent_trace_json = %s,
            needs_customer_confirmation = %s,
            escalated_reason = COALESCE(%s, escalated_reason),
            escalated_at = COALESCE(%s, escalated_at),
            last_customer_activity_at = NOW()
        WHERE id = %s
        """,
        (
            data.get("complaint_category"),
            data.get("priority", "medium"),
            data.get("safety_risk", "low"),
            data.get("status", "Open"),
            data.get("escalation_status", "none"),
            data.get("customer_confirmation_status", "not_requested"),
            data.get("assigned_queue"),
            data.get("technician_assignment_status"),
            data.get("customer_notification_status"),
            data.get("diagnosis_confidence"),
            int(data.get("repeat_count", 1)),
            data.get("ai_solution_summary"),
            _json_dumps(data.get("rag_sources", [])),
            _json_dumps(data.get("vision_analysis")) if data.get("vision_analysis") else None,
            _json_dumps(data.get("safety_warnings", [])),
            _json_dumps(data.get("agent_trace", [])),
            1 if data.get("needs_customer_confirmation", False) else 0,
            data.get("escalated_reason"),
            data.get("escalated_at"),
            complaint_id,
        ),
    )


def _insert_complaint_message(
    cur,
    complaint_id: int,
    sender_type: str,
    message_text: str,
    agent_name: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> int:
    cur.execute(
        """
        INSERT INTO complaint_messages (complaint_id, sender_type, agent_name, message_text, metadata_json)
        VALUES (%s, %s, %s, %s, %s)
        """,
        (
            complaint_id,
            sender_type,
            agent_name,
            message_text,
            _json_dumps(metadata),
        ),
    )
    return int(cur.lastrowid)


def create_complaint_ticket(data: dict[str, Any], cursor=None) -> dict[str, Any]:
    if cursor is not None:
        complaint_id = _insert_complaint_ticket(cursor, data)
        return fetch_complaint_by_id(complaint_id, cursor=cursor) or {"id": complaint_id}
    with mysql_transaction() as cur:
        complaint_id = _insert_complaint_ticket(cur, data)
        return fetch_complaint_by_id(complaint_id, cursor=cur) or {"id": complaint_id}


def update_existing_ticket(complaint_id: int, data: dict[str, Any], cursor=None) -> dict[str, Any]:
    if cursor is not None:
        _update_complaint_ticket(cursor, complaint_id, data)
        return fetch_complaint_by_id(complaint_id, cursor=cursor) or {"id": complaint_id}
    with mysql_transaction() as cur:
        _update_complaint_ticket(cur, complaint_id, data)
        return fetch_complaint_by_id(complaint_id, cursor=cur) or {"id": complaint_id}


def add_complaint_message(
    complaint_id: int,
    sender_type: str,
    message_text: str,
    agent_name: str | None = None,
    metadata: dict[str, Any] | None = None,
    cursor=None,
) -> int:
    if cursor is not None:
        return _insert_complaint_message(
            cursor, complaint_id, sender_type, message_text, agent_name, metadata
        )
    with mysql_transaction() as cur:
        return _insert_complaint_message(
            cur, complaint_id, sender_type, message_text, agent_name, metadata
        )


def save_complaint_and_messages(
    ticket_action: str,
    matched_ticket_id: int | None,
    payload: dict[str, Any],
    messages: list[dict[str, Any]],
) -> dict[str, Any]:
    """Atomically create/update the complaint ticket and insert initial conversation messages."""
    with mysql_transaction() as cur:
        if ticket_action == "update_existing_ticket" and matched_ticket_id:
            complaint_id = int(matched_ticket_id)
            _update_complaint_ticket(cur, complaint_id, payload)
        else:
            complaint_id = _insert_complaint_ticket(cur, payload)

        for msg in messages:
            _insert_complaint_message(
                cur,
                complaint_id=complaint_id,
                sender_type=msg["sender_type"],
                message_text=msg["message_text"],
                agent_name=msg.get("agent_name"),
                metadata=msg.get("metadata"),
            )

        return fetch_complaint_by_id(complaint_id, cursor=cur) or {"id": complaint_id}


def _apply_escalation(
    cur,
    complaint_id: int,
    reason: str,
    agent_trace: list[dict[str, Any]],
    assigned_queue: str | None = None,
    technician_assignment_status: str | None = None,
    customer_notification_status: str | None = None,
) -> None:
    cur.execute(
        """
        UPDATE complaints
        SET status = 'Escalated',
            escalation_status = 'escalated',
            customer_confirmation_status = 'not_requested',
            escalated_reason = %s,
            escalated_at = COALESCE(escalated_at, NOW()),
            assigned_queue = COALESCE(%s, assigned_queue),
            technician_assignment_status = COALESCE(%s, technician_assignment_status),
            customer_notification_status = COALESCE(%s, customer_notification_status),
            agent_trace_json = %s,
            needs_customer_confirmation = 0
        WHERE id = %s AND status NOT IN ('Resolved', 'Closed')
        """,
        (
            reason[:255],
            assigned_queue,
            technician_assignment_status[:64] if technician_assignment_status else None,
            customer_notification_status[:64] if customer_notification_status else None,
            _json_dumps(agent_trace),
            complaint_id,
        ),
    )


def escalate_ticket(
    complaint_id: int,
    reason: str,
    agent_trace: list[dict[str, Any]],
    cursor=None,
) -> dict[str, Any]:
    if cursor is not None:
        _apply_escalation(cursor, complaint_id, reason, agent_trace)
        return fetch_complaint_by_id(complaint_id, cursor=cursor) or {"id": complaint_id}
    with mysql_transaction() as cur:
        _apply_escalation(cur, complaint_id, reason, agent_trace)
        return fetch_complaint_by_id(complaint_id, cursor=cur) or {"id": complaint_id}


def escalate_ticket_and_log(
    complaint_id: int,
    reason: str,
    agent_trace: list[dict[str, Any]],
    message_text: str,
    metadata: dict[str, Any] | None = None,
    assigned_queue: str | None = None,
    technician_assignment_status: str | None = None,
    customer_notification_status: str | None = None,
) -> dict[str, Any]:
    """Atomically mark complaint Escalated, save agent trace, and log Agent 5 message."""
    with mysql_transaction() as cur:
        _apply_escalation(
            cur,
            complaint_id,
            reason,
            agent_trace,
            assigned_queue=assigned_queue,
            technician_assignment_status=technician_assignment_status,
            customer_notification_status=customer_notification_status,
        )
        _insert_complaint_message(
            cur,
            complaint_id=complaint_id,
            sender_type="ai_agent",
            agent_name="Agent 5 - Follow-up & Escalation",
            message_text=message_text,
            metadata=metadata,
        )
        return fetch_complaint_by_id(complaint_id, cursor=cur) or {"id": complaint_id}


def update_complaint_agent_trace(
    complaint_id: int,
    agent_trace: list[dict[str, Any]],
    assigned_queue: str | None = None,
    technician_assignment_status: str | None = None,
    customer_notification_status: str | None = None,
) -> dict[str, Any]:
    """Persist completed 5-agent trace and operational routing metadata inside a transaction."""
    with mysql_transaction() as cur:
        cur.execute(
            """
            UPDATE complaints
            SET agent_trace_json = %s,
                assigned_queue = COALESCE(%s, assigned_queue),
                technician_assignment_status = COALESCE(%s, technician_assignment_status),
                customer_notification_status = COALESCE(%s, customer_notification_status)
            WHERE id = %s
            """,
            (
                _json_dumps(agent_trace),
                assigned_queue,
                technician_assignment_status[:64] if technician_assignment_status else None,
                customer_notification_status[:64] if customer_notification_status else None,
                complaint_id,
            ),
        )
        return fetch_complaint_by_id(complaint_id, cursor=cur) or {"id": complaint_id}


def scan_and_escalate_overdue_complaints() -> list[dict[str, Any]]:
    """
    Explicit admin/API-triggered scan for unresolved complaints whose SLA deadline passed
    without customer resolution confirmation.
    """
    with mysql_cursor() as cur:
        cur.execute(
            """
            SELECT id, ticket_code, appliance_type, brand, priority, status, repeat_count, overdue_after
            FROM complaints
            WHERE status IN ('Open', 'Assigned', 'In Progress', 'Awaiting Customer Confirmation')
              AND overdue_after IS NOT NULL
              AND overdue_after < NOW()
            ORDER BY overdue_after ASC
            LIMIT 50
            """
        )
        overdue_rows = cur.fetchall() or []

    escalated: list[dict[str, Any]] = []
    for row in overdue_rows:
        cid = int(row["id"])
        reason = (
            f"SLA overdue threshold ({row['overdue_after']}) exceeded for "
            f"{row['priority']} priority ticket without resolution."
        )
        with mysql_transaction() as tx_cur:
            tx_cur.execute(
                """
                UPDATE complaints
                SET status = 'Escalated',
                    escalation_status = 'escalated',
                    customer_confirmation_status = 'not_requested',
                    escalated_reason = COALESCE(escalated_reason, %s),
                    escalated_at = COALESCE(escalated_at, NOW()),
                    assigned_queue = COALESCE(assigned_queue, 'Admin Escalation Queue'),
                    needs_customer_confirmation = 0
                WHERE id = %s AND status NOT IN ('Resolved', 'Closed')
                """,
                (reason[:255], cid),
            )
            _insert_complaint_message(
                tx_cur,
                complaint_id=cid,
                sender_type="ai_agent",
                agent_name="Agent 5 - Follow-up & Escalation",
                message_text=f"Automatic SLA overdue check escalated ticket {row['ticket_code']} to Admin Operations.",
                metadata={"trigger": "overdue_scan", "reason": reason},
            )
        escalated.append(
            {
                "id": cid,
                "ticket_code": row["ticket_code"],
                "reason": reason,
            }
        )
    return escalated


def upsert_knowledge_document_record(doc: dict[str, Any], chunk_count: int) -> None:
    with mysql_cursor() as cur:
        cur.execute(
            """
            INSERT INTO knowledge_documents
              (doc_slug, title, appliance_type, brand, model, doc_category, source_attribution, chunk_count)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON DUPLICATE KEY UPDATE
              title = VALUES(title),
              appliance_type = VALUES(appliance_type),
              brand = VALUES(brand),
              model = VALUES(model),
              doc_category = VALUES(doc_category),
              source_attribution = VALUES(source_attribution),
              chunk_count = VALUES(chunk_count)
            """,
            (
                doc["doc_slug"][:120],
                doc["title"][:200],
                doc["appliance_type"][:64],
                doc.get("brand", "Generic")[:80],
                doc.get("model", "")[:100],
                doc.get("category", "troubleshooting")[:32],
                doc.get("source_attribution", "ResolveAI Knowledge Base")[:255],
                int(chunk_count),
            ),
        )
