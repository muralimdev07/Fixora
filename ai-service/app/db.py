from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import json
import secrets
from typing import Any

import pymysql
from pymysql.cursors import DictCursor

from .config import settings


def get_mysql_connection():
    return pymysql.connect(
        host=settings.db_host,
        port=settings.db_port,
        user=settings.db_user,
        password=settings.db_password,
        database=settings.db_name,
        charset="utf8mb4",
        cursorclass=DictCursor,
        autocommit=True,
    )


@contextmanager
def mysql_cursor():
    conn = get_mysql_connection()
    try:
        with conn.cursor() as cursor:
            yield cursor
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
                   priority, safety_risk, status, repeat_count, parent_ticket_id,
                   ai_solution_summary, escalated_reason, overdue_after,
                   created_at, updated_at
            FROM complaints
            WHERE user_id = %s
            ORDER BY created_at DESC
            LIMIT 25
            """,
            (user_id,),
        )
        rows = cur.fetchall() or []
        return list(rows)


def fetch_complaint_by_id(complaint_id: int) -> dict[str, Any] | None:
    with mysql_cursor() as cur:
        cur.execute("SELECT * FROM complaints WHERE id = %s LIMIT 1", (complaint_id,))
        row = cur.fetchone()
        if not row:
            return None
        row["rag_sources"] = _parse_json_field(row.get("rag_sources_json"), [])
        row["vision_analysis"] = _parse_json_field(row.get("vision_analysis_json"), None)
        row["safety_warnings"] = _parse_json_field(row.get("safety_warnings_json"), [])
        row["agent_trace"] = _parse_json_field(row.get("agent_trace_json"), [])
        return row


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


def create_complaint_ticket(data: dict[str, Any]) -> dict[str, Any]:
    ticket_code = generate_ticket_code()
    overdue_after = compute_overdue_deadline(data.get("priority", "medium"))
    with mysql_cursor() as cur:
        cur.execute(
            """
            INSERT INTO complaints (
              ticket_code, user_id, appliance_type, brand, model,
              complaint_category, issue_summary, issue_signature, description,
              priority, safety_risk, status, repeat_count, parent_ticket_id,
              ai_solution_summary, rag_sources_json, vision_analysis_json,
              safety_warnings_json, agent_trace_json,
              needs_customer_confirmation, customer_confirmed_resolved,
              escalated_reason, escalated_at, overdue_after, last_customer_activity_at
            ) VALUES (
              %s, %s, %s, %s, %s,
              %s, %s, %s, %s,
              %s, %s, %s, %s, %s,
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
                data.get("status", "In Progress"),
                int(data.get("repeat_count", 1)),
                data.get("parent_ticket_id"),
                data.get("ai_solution_summary"),
                _json_dumps(data.get("rag_sources", [])),
                _json_dumps(data.get("vision_analysis")),
                _json_dumps(data.get("safety_warnings", [])),
                _json_dumps(data.get("agent_trace", [])),
                1 if data.get("needs_customer_confirmation", True) else 0,
                data.get("escalated_reason"),
                data.get("escalated_at"),
                overdue_after,
            ),
        )
        complaint_id = cur.lastrowid
    return fetch_complaint_by_id(complaint_id) or {"id": complaint_id, "ticket_code": ticket_code}


def update_existing_ticket(complaint_id: int, data: dict[str, Any]) -> dict[str, Any]:
    with mysql_cursor() as cur:
        cur.execute(
            """
            UPDATE complaints
            SET complaint_category = COALESCE(%s, complaint_category),
                priority = %s,
                safety_risk = %s,
                status = %s,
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
                data.get("status", "In Progress"),
                int(data.get("repeat_count", 1)),
                data.get("ai_solution_summary"),
                _json_dumps(data.get("rag_sources", [])),
                _json_dumps(data.get("vision_analysis")) if data.get("vision_analysis") else None,
                _json_dumps(data.get("safety_warnings", [])),
                _json_dumps(data.get("agent_trace", [])),
                1 if data.get("needs_customer_confirmation", True) else 0,
                data.get("escalated_reason"),
                data.get("escalated_at"),
                complaint_id,
            ),
        )
    return fetch_complaint_by_id(complaint_id) or {"id": complaint_id}


def add_complaint_message(
    complaint_id: int,
    sender_type: str,
    message_text: str,
    agent_name: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> int:
    with mysql_cursor() as cur:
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


def escalate_ticket(complaint_id: int, reason: str, agent_trace: list[dict[str, Any]]) -> dict[str, Any]:
    with mysql_cursor() as cur:
        cur.execute(
            """
            UPDATE complaints
            SET status = 'Escalated',
                escalated_reason = %s,
                escalated_at = COALESCE(escalated_at, NOW()),
                agent_trace_json = %s,
                needs_customer_confirmation = 0
            WHERE id = %s AND status != 'Resolved'
            """,
            (reason[:255], _json_dumps(agent_trace), complaint_id),
        )
    return fetch_complaint_by_id(complaint_id) or {"id": complaint_id}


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
            WHERE status IN ('Open', 'In Progress')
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
            cur.execute(
                """
                UPDATE complaints
                SET status = 'Escalated',
                    escalated_reason = COALESCE(escalated_reason, %s),
                    escalated_at = COALESCE(escalated_at, NOW()),
                    needs_customer_confirmation = 0
                WHERE id = %s
                """,
                (reason[:255], cid),
            )
            cur.execute(
                """
                INSERT INTO complaint_messages (complaint_id, sender_type, agent_name, message_text, metadata_json)
                VALUES (%s, 'ai_agent', 'Agent 5 - Follow-up & Escalation', %s, %s)
                """,
                (
                    cid,
                    f"Automatic SLA overdue check escalated ticket {row['ticket_code']} to Admin Operations.",
                    json.dumps({"trigger": "overdue_scan", "reason": reason}),
                ),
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
