from __future__ import annotations

from datetime import datetime, timedelta, timezone
import logging
from pathlib import Path
import sys
from typing import Any, cast

import pytest
from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import db, main
from app.agents import nodes, workflow
from app.rag import KnowledgeBaseRAG, chunk_text


def _create_test_rag(tmp_dir: Path) -> KnowledgeBaseRAG:
    kb_dir = Path(__file__).resolve().parents[1] / "knowledge_base"
    rag = KnowledgeBaseRAG(
        chroma_dir=tmp_dir / "chroma",
        knowledge_dir=kb_dir,
        use_gemini_embeddings=False,
        sync_mysql=False,
    )
    rag.ensure_seeded()
    return rag


def test_chunk_text_and_chromadb_retrieval(tmp_path: Path):
    rag = _create_test_rag(tmp_path)
    assert rag.collection.count() >= 10

    wm_hits = rag.retrieve(
        "Samsung washer shows 5C drain error and water not draining",
        appliance_type="washing_machine",
        brand="Samsung",
        top_k=3,
    )
    assert len(wm_hits) >= 1
    assert any("Samsung" in h["title"] or "5C" in h["snippet"] for h in wm_hits)

    mw_hits = rag.retrieve(
        "Microwave sparking inside cavity",
        appliance_type="microwave",
        brand="Samsung",
        top_k=3,
    )
    assert len(mw_hits) >= 1
    assert any(h["applianceType"] == "microwave" for h in mw_hits)

    wp_hits = rag.retrieve(
        "RO water purifier slow flow tank not filling",
        appliance_type="water_purifier",
        brand="Kent / Aquaguard",
        top_k=3,
    )
    assert len(wp_hits) >= 1
    assert any(h["applianceType"] == "water_purifier" for h in wp_hits)

    chunks = chunk_text("A " * 500, chunk_size=250, overlap=50)
    assert len(chunks) >= 3


def test_full_five_agent_workflow_new_ticket_and_repeat_detection(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)

    # Disable live Gemini network call in deterministic test so fallback NLU + grounded RAG runs cleanly
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])

    stored_tickets: list[dict] = []
    stored_messages: list[dict] = []

    def fake_fetch_open(user_id: int):
        return [t for t in stored_tickets if t["user_id"] == user_id]

    def fake_create_ticket(data: dict) -> dict[str, Any]:
        cid = len(stored_tickets) + 1
        rec: dict[str, Any] = {
            "id": cid,
            "ticket_code": f"RSV-TEST-{cid:04d}",
            "user_id": data["user_id"],
            "appliance_type": data["appliance_type"],
            "brand": data["brand"],
            "model": data["model"],
            "complaint_category": data["complaint_category"],
            "issue_summary": data["issue_summary"],
            "issue_signature": data["issue_signature"],
            "description": data["description"],
            "priority": data["priority"],
            "safety_risk": data["safety_risk"],
            "status": data["status"],
            "repeat_count": data["repeat_count"],
            "overdue_after": datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=48),
        }
        stored_tickets.append(rec)
        return rec

    def fake_update_ticket(complaint_id: int, data: dict) -> dict[str, Any]:
        for rec in stored_tickets:
            if rec["id"] == complaint_id:
                rec.update(
                    {
                        "priority": data["priority"],
                        "safety_risk": data["safety_risk"],
                        "status": data["status"],
                        "repeat_count": data["repeat_count"],
                    }
                )
                return rec
        return {}

    def fake_escalate_ticket(complaint_id: int, reason: str, _trace: list):
        for rec in stored_tickets:
            if rec["id"] == complaint_id:
                rec["status"] = "Escalated"
                rec["escalation_status"] = "escalated"
                rec["customer_confirmation_status"] = "not_requested"
                rec["escalated_reason"] = reason
                return rec
        return {}

    def fake_add_message(**kwargs):
        stored_messages.append(kwargs)
        return len(stored_messages)

    def fake_save_complaint_and_messages(
        ticket_action: str,
        matched_ticket_id: int | None,
        payload: dict,
        messages: list[dict],
    ):
        if ticket_action == "update_existing_ticket" and matched_ticket_id:
            rec = fake_update_ticket(matched_ticket_id, payload)
            rec["agent_trace"] = payload.get("agent_trace", [])
        else:
            rec = fake_create_ticket(payload)
            rec["agent_trace"] = payload.get("agent_trace", [])
        cid = int(rec["id"])
        for msg in messages:
            fake_add_message(complaint_id=cid, **msg)
        return rec

    def fake_escalate_and_log(
        complaint_id: int,
        reason: str,
        agent_trace: list,
        message_text: str,
        metadata: dict | None = None,
        **_kw,
    ):
        rec = fake_escalate_ticket(complaint_id, reason, agent_trace)
        rec["agent_trace"] = agent_trace
        fake_add_message(
            complaint_id=complaint_id,
            sender_type="ai_agent",
            agent_name="Agent 5 - Follow-up & Escalation",
            message_text=message_text,
            metadata=metadata,
        )
        return rec

    def fake_update_trace(complaint_id: int, agent_trace: list, **_kw):
        for rec in stored_tickets:
            if rec["id"] == complaint_id:
                rec["agent_trace"] = agent_trace
                return rec
        return {}

    monkeypatch.setattr(nodes.db, "save_complaint_and_messages", fake_save_complaint_and_messages)
    monkeypatch.setattr(nodes.db, "escalate_ticket_and_log", fake_escalate_and_log)
    monkeypatch.setattr(nodes.db, "update_complaint_agent_trace", fake_update_trace)
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: [])

    app_graph = workflow.build_resolveai_workflow(
        rag_store=rag,
        complaints_fetcher=fake_fetch_open,
    )

    # 1st submission: new Samsung washing machine 5C drain issue
    first = app_graph.invoke(
        {
            "user_id": 42,
            "customer_name": "Ananya",
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "My Samsung washing machine displays error code 5C and water is not draining.",
            "agent_trace": [],
        }
    )

    assert first["ticket_action"] == "create_new_ticket"
    assert first["is_repeat_complaint"] is False
    assert first["ticket_code"] == "RSV-TEST-0001"
    assert first["rag_confident"] is True
    assert first["ask_customer_confirmation"] is True
    assert first["escalated"] is False
    assert len(first["agent_trace"]) == 5
    assert [step["agent"] for step in first["agent_trace"]] == [
        "Agent 1: Customer Understanding",
        "Agent 2: Previous Complaint Recognition",
        "Agent 3: Knowledge Retrieval & Solution",
        "Agent 4: Resolution & Ticket Manager",
        "Agent 5: Follow-up & Escalation",
    ]
    assert len(first["ticket"]["agent_trace"]) == 5

    # 2nd submission by same customer: same unresolved issue -> repeat recognition + escalation!
    second = app_graph.invoke(
        {
            "user_id": 42,
            "customer_name": "Ananya",
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "The 5C drain error came back again and water still will not drain.",
            "agent_trace": [],
        }
    )

    assert second["ticket_action"] == "update_existing_ticket"
    assert second["is_repeat_complaint"] is True
    assert second["matched_ticket_code"] == "RSV-TEST-0001"
    assert second["matched_repeat_count"] == 2
    assert second["escalated"] is True
    assert second["ticket_status"] == "Escalated"
    assert len(second["agent_trace"]) == 5


def test_safety_emergency_blocks_diy_and_escalates(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])

    monkeypatch.setattr(
        nodes.db,
        "save_complaint_and_messages",
        lambda ticket_action, matched_ticket_id, payload, messages: {
            "id": 99,
            "ticket_code": "RSV-SAFE-0099",
            **payload,
        },
    )
    monkeypatch.setattr(
        nodes.db,
        "escalate_ticket_and_log",
        lambda complaint_id, reason, agent_trace, **_kw: {
            "id": complaint_id,
            "ticket_code": "RSV-SAFE-0099",
            "status": "Escalated",
            "escalated_reason": reason,
            "agent_trace": agent_trace,
        },
    )
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: [])

    app_graph = workflow.build_resolveai_workflow(
        rag_store=rag,
        complaints_fetcher=lambda _uid: [],
    )

    result = app_graph.invoke(
        {
            "user_id": 10,
            "appliance_type": "microwave",
            "brand": "LG",
            "complaint_text": "There are sparks and a burning smell coming from inside the microwave cabinet!",
            "agent_trace": [],
        }
    )

    assert result["safety_emergency"] is True
    assert result["safety_risk"] == "critical"
    assert result["ask_customer_confirmation"] is False
    assert result["escalated"] is True
    assert "STOP USE IMMEDIATELY" in result["solution_text"]
    assert len(result["agent_trace"]) == 5


def test_unsupported_appliance_no_kb_escalates_cleanly(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])
    monkeypatch.setattr(
        nodes.db,
        "save_complaint_and_messages",
        lambda ticket_action, matched_ticket_id, payload, messages: {
            "id": 100,
            "ticket_code": "RSV-NOKB-0100",
            **payload,
        },
    )
    monkeypatch.setattr(
        nodes.db,
        "escalate_ticket_and_log",
        lambda complaint_id, reason, agent_trace, **_kw: {
            "id": complaint_id,
            "ticket_code": "RSV-NOKB-0100",
            "status": "Escalated",
            "escalated_reason": reason,
            "agent_trace": agent_trace,
        },
    )
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: [])

    app_graph = workflow.build_resolveai_workflow(
        rag_store=rag,
        complaints_fetcher=lambda _uid: [],
    )

    result = app_graph.invoke(
        {
            "user_id": 12,
            "appliance_type": "other_appliance",
            "brand": "Generic",
            "complaint_text": "Industrial pottery kiln digital PID relay throws code X99.",
            "agent_trace": [],
        }
    )

    assert result["rag_confident"] is False
    assert result["rag_sources"] == []
    assert result["unsupported_or_unsafe"] is True
    assert result["escalated"] is True
    assert len(result["agent_trace"]) == 5


def test_agent2_db_failure_raises_and_blocks_duplicate_creation(tmp_path: Path, monkeypatch, caplog):
    rag = _create_test_rag(tmp_path)
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])

    save_called: bool = False

    def fail_complaints_fetch(_user_id: int):
        raise RuntimeError("MySQL connection dropped during Agent 2 lookup")

    def fail_if_agent4_reached(*_args, **_kwargs):
        nonlocal save_called
        save_called = True
        return {}

    monkeypatch.setattr(nodes.db, "save_complaint_and_messages", fail_if_agent4_reached)

    app_graph = workflow.build_resolveai_workflow(
        rag_store=rag,
        complaints_fetcher=fail_complaints_fetch,
    )

    with caplog.at_level(logging.ERROR):
        with pytest.raises(nodes.DatabaseOperationError, match="previous complaints"):
            app_graph.invoke(
                {
                    "user_id": 55,
                    "appliance_type": "washing_machine",
                    "brand": "Samsung",
                    "complaint_text": "Samsung washer 5C drain error returned.",
                    "agent_trace": [],
                }
            )

    assert save_called is False
    assert any("Agent 2 failed" in rec.message for rec in caplog.records)


def test_agent5_db_failure_raises_instead_of_hiding_booking_outage(tmp_path: Path, monkeypatch, caplog):
    rag = _create_test_rag(tmp_path)
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])
    monkeypatch.setattr(
        nodes.db,
        "save_complaint_and_messages",
        lambda ticket_action, matched_ticket_id, payload, messages: {
            "id": 101,
            "ticket_code": "RSV-DBERR-0101",
            **payload,
        },
    )

    def fail_booking_fetch(_complaint_id: int):
        raise RuntimeError("MySQL read timeout in technician_bookings")

    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", fail_booking_fetch)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: [])

    app_graph = workflow.build_resolveai_workflow(
        rag_store=rag,
        complaints_fetcher=lambda _uid: [],
    )

    with caplog.at_level(logging.ERROR):
        with pytest.raises(nodes.DatabaseOperationError, match="technician booking"):
            app_graph.invoke(
                {
                    "user_id": 56,
                    "appliance_type": "washing_machine",
                    "brand": "Samsung",
                    "complaint_text": "Samsung washer displays 5C drain fault.",
                    "agent_trace": [],
                }
            )

    assert any("Agent 5 failed" in rec.message for rec in caplog.records)


class _FakeCursor:
    def __init__(self, fail_on_substring: str):
        self.fail_on_substring = fail_on_substring
        self.executed: list[str] = []
        self.lastrowid = 777

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, sql: str, _params=None):
        self.executed.append(sql)
        if self.fail_on_substring in sql:
            raise RuntimeError(f"Simulated SQL failure on {self.fail_on_substring}")

    def fetchone(self):
        return {"id": 777, "ticket_code": "RSV-TX-0777"}


class _FakeConnection:
    def __init__(self, fail_on_substring: str):
        self.cursor_obj = _FakeCursor(fail_on_substring)
        self.begin_called = False
        self.commit_called = False
        self.rollback_called = False
        self.closed = False

    def begin(self):
        self.begin_called = True

    def cursor(self):
        return self.cursor_obj

    def commit(self):
        self.commit_called = True

    def rollback(self):
        self.rollback_called = True

    def close(self):
        self.closed = True


def test_save_complaint_and_messages_rolls_back_on_message_failure(monkeypatch):
    fake_conn = _FakeConnection("INSERT INTO complaint_messages")
    monkeypatch.setattr(db, "get_mysql_connection", lambda autocommit=True: fake_conn)

    with pytest.raises(RuntimeError, match="Simulated SQL failure"):
        db.save_complaint_and_messages(
            ticket_action="create_new_ticket",
            matched_ticket_id=None,
            payload={
                "user_id": 1,
                "appliance_type": "washing_machine",
                "issue_summary": "5C drain error",
                "issue_signature": "drainage_issue:code:5c",
                "description": "Water not draining",
            },
            messages=[
                {
                    "sender_type": "customer",
                    "message_text": "Water not draining",
                }
            ],
        )

    assert fake_conn.begin_called is True
    assert fake_conn.rollback_called is True
    assert fake_conn.commit_called is False
    assert fake_conn.closed is True


def test_escalate_ticket_and_log_rolls_back_on_message_failure(monkeypatch):
    fake_conn = _FakeConnection("INSERT INTO complaint_messages")
    monkeypatch.setattr(db, "get_mysql_connection", lambda autocommit=True: fake_conn)

    with pytest.raises(RuntimeError, match="Simulated SQL failure"):
        db.escalate_ticket_and_log(
            complaint_id=777,
            reason="High/critical safety risk",
            agent_trace=[{"agent": "Agent 5"}],
            message_text="Escalated to Admin Operations.",
            metadata={"booking_status": None},
        )

    assert fake_conn.begin_called is True
    assert fake_conn.rollback_called is True
    assert fake_conn.commit_called is False
    assert fake_conn.closed is True


def test_resolve_complaint_endpoint_sanitizes_errors(monkeypatch):
    req = main.ResolveComplaintRequest(
        user_id=10,
        appliance_type="washing_machine",
        brand="Samsung",
        complaint_text="Washer shows 5C error code.",
    )

    monkeypatch.setattr(main, "rag_store", object())

    class _DbFailWorkflow:
        @staticmethod
        def invoke(_state):
            raise nodes.DatabaseOperationError("DB password=supersecret failed")

    monkeypatch.setattr(main, "workflow_app", _DbFailWorkflow())
    with pytest.raises(HTTPException) as db_exc:
        main.resolve_complaint(req)
    assert db_exc.value.status_code == 503
    assert "supersecret" not in db_exc.value.detail

    class _GenericFailWorkflow:
        @staticmethod
        def invoke(_state):
            raise ValueError("Internal key AQ.ABC123 stack trace detail")

    monkeypatch.setattr(main, "workflow_app", _GenericFailWorkflow())
    with pytest.raises(HTTPException) as err_exc:
        main.resolve_complaint(req)
    assert err_exc.value.status_code == 500
    assert "AQ.ABC123" not in err_exc.value.detail
    assert "stack trace" not in err_exc.value.detail


def _patch_common_workflow_db(monkeypatch, *, available_techs: list[dict] | None = None):
    stored: list[dict] = []

    def fake_save(ticket_action: str, matched_ticket_id: int | None, payload: dict, messages: list[dict]):
        _ = messages
        if ticket_action == "update_existing_ticket" and matched_ticket_id:
            for rec in stored:
                if rec["id"] == matched_ticket_id:
                    rec.update(payload)
                    return rec
        cid = len(stored) + 1
        rec = {
            "id": cid,
            "ticket_code": f"RSV-REG-{cid:04d}",
            **payload,
        }
        stored.append(rec)
        return rec

    def fake_escalate(complaint_id: int, reason: str, agent_trace: list, **_kw):
        for rec in stored:
            if rec["id"] == complaint_id:
                rec["status"] = "Escalated"
                rec["escalation_status"] = "escalated"
                rec["escalated_reason"] = reason
                rec["agent_trace"] = agent_trace
                return rec
        return {"id": complaint_id, "status": "Escalated", "escalation_status": "escalated", "agent_trace": agent_trace}

    def fake_trace(complaint_id: int, agent_trace: list, **kw):
        for rec in stored:
            if rec["id"] == complaint_id:
                rec["agent_trace"] = agent_trace
                rec.update({k: v for k, v in kw.items() if v is not None})
                return rec
        return {"id": complaint_id, "agent_trace": agent_trace}

    monkeypatch.setattr(nodes.db, "save_complaint_and_messages", fake_save)
    monkeypatch.setattr(nodes.db, "escalate_ticket_and_log", fake_escalate)
    monkeypatch.setattr(nodes.db, "update_complaint_agent_trace", fake_trace)
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: list(available_techs or []))
    return stored


def test_scenario_a_exact_brand_model_and_b_wrong_brand_rejected(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)
    _patch_common_workflow_db(monkeypatch, available_techs=[{"user_id": 9, "full_name": "Ravi Tech"}])

    monkeypatch.setattr(
        nodes,
        "call_gemini_json",
        lambda **kwargs: (
            {
                "appliance_type": "washing_machine",
                "brand": "Samsung",
                "model": "WW70",
                "complaint_category": "drainage_issue",
                "error_codes": ["5C"],
                "reported_symptoms": ["water not draining", "5C error"],
                "ai_assumptions": ["Possibility: clogged drain pump filter or kinked drain hose"],
                "missing_information": [],
                "urgency": "high",
                "severity": "high",
                "understanding_confidence": "high",
                "safety_risk": "low",
                "safety_warnings": [],
                "issue_summary": "Samsung WW70 washer displays 5C and will not drain",
                "issue_signature": "drainage_issue:code:5c",
            }
            if "Agent 1" in kwargs.get("system_instruction", "")
            else {
                "solution_text": "Per Samsung WW70 manual, clean the front-lower debris filter and inspect the drain hose for kinks.",
                "troubleshooting_steps": [
                    "Switch off power and drain residual water via emergency tube.",
                    "Clean debris filter and verify drain hose height.",
                ],
                "extra_safety_warning": "",
                "requires_technician_escalation": False,
            }
        ),
    )

    graph_a = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=lambda _uid: [])
    res_a = graph_a.invoke(
        {
            "user_id": 201,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "Samsung WW70 washer shows 5C and is not draining water.",
            "agent_trace": [],
        }
    )
    assert res_a["diagnosis_confidence"] in {"high", "medium"}
    assert res_a["ticket_status"] == "Awaiting Customer Confirmation"
    assert res_a["escalation_status"] == "none"
    assert res_a["customer_confirmation_status"] == "pending"
    assert len(res_a["rag_sources"]) >= 1
    assert all(d.get("brandCompatible") for d in res_a["rag_sources"])
    assert all(d.get("brand") == "Samsung" for d in res_a["rag_sources"])
    assert all(
        all(k in step for k in ("responsibility", "operation", "evidence", "decision", "explanation", "output_to_next_agent"))
        for step in res_a["agent_trace"]
    )

    # Scenario B: Wrong-brand LG Direct Drive KB must be rejected for Whirlpool WM466
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])
    graph_b = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=lambda _uid: [])
    res_b = graph_b.invoke(
        {
            "user_id": 202,
            "appliance_type": "washing_machine",
            "brand": "Whirlpool",
            "model": "WM466",
            "complaint_text": "Whirlpool WM466 washing machine drum will not spin properly.",
            "agent_trace": [],
        }
    )
    assert res_b["rag_confident"] is False
    assert res_b["rag_sources"] == []
    assert len(res_b["rejected_mismatched_sources"]) >= 1
    assert any(d.get("brand") != "Whirlpool" for d in res_b["rejected_mismatched_sources"])
    assert "does not match" in (res_b["withheld_reason"] or "")
    assert res_b["diagnosis_confidence"] == "low"
    assert res_b["escalated"] is True
    assert res_b["ticket_status"] == "Escalated"
    assert res_b["customer_confirmation_status"] == "not_requested"
    assert "LG" not in res_b["solution_text"] or "does not match" in res_b["solution_text"]


def test_scenario_e_previously_resolved_recurring_and_h_gemini_unavailable(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)
    stored = _patch_common_workflow_db(monkeypatch, available_techs=[{"user_id": 12, "full_name": "Kiran Tech"}])

    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])

    prior_resolved = [
        {
            "id": 88,
            "ticket_code": "RSV-PREV-0088",
            "user_id": 301,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_category": "drainage_issue",
            "issue_summary": "Samsung WW70 washer 5C drain fault",
            "issue_signature": "drainage_issue:code:5c",
            "description": "Samsung WW70 displays 5C error and water is not draining.",
            "priority": "High",
            "safety_risk": "low",
            "status": "Resolved",
            "repeat_count": 1,
        }
    ]

    graph = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=lambda _uid: prior_resolved)
    res_e_prompt = graph.invoke(
        {
            "user_id": 301,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "My Samsung WW70 washing machine has error code 5C again and water is not draining.",
            "agent_trace": [],
        }
    )
    assert res_e_prompt["history_relationship"] == "repeated_after_resolution"
    assert res_e_prompt["ticket_action"] == "ask_recurrence_confirmation"
    assert res_e_prompt["recurrence_confirmation_needed"] is True
    assert res_e_prompt["matched_ticket_code"] == "RSV-PREV-0088"
    assert "confirm" in res_e_prompt["solution_text"].lower()
    assert len(stored) == 0

    res_e = graph.invoke(
        {
            "user_id": 301,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "My Samsung WW70 washing machine has error code 5C again and water is not draining.",
            "confirm_recurrence": True,
            "agent_trace": [],
        }
    )

    assert res_e["llm_available"] is False
    assert "Gemini synthesis unavailable" in res_e["solution_text"]
    assert res_e["history_relationship"] == "repeated_after_resolution"
    assert res_e["ticket_action"] == "create_new_ticket"
    assert res_e["parent_ticket_id"] == 88
    assert res_e["matched_ticket_status"] == "Resolved"
    assert res_e["escalated"] is True
    assert res_e["ticket_status"] == "Escalated"
    assert res_e["customer_confirmation_status"] == "not_requested"
    assert res_e["agent_trace"][2]["status"] == "fallback_mode"
    assert len(stored) == 1


def test_scenario_g_low_confidence_and_j_technician_unavailable(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)
    _patch_common_workflow_db(monkeypatch, available_techs=[])
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])

    graph = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=lambda _uid: [])
    res = graph.invoke(
        {
            "user_id": 401,
            "appliance_type": "refrigerator",
            "brand": "Bosch",
            "model": "",
            "complaint_text": "not working",
            "agent_trace": [],
        }
    )

    assert res["understanding_confidence"] == "low"
    assert res["diagnosis_confidence"] == "low"
    assert len(res["missing_information"]) >= 1
    assert res["clarification_needed"] is True
    assert res["escalated"] is False
    assert res["ticket_status"] == "Open"
    assert res["follow_up_status"] == "awaiting_customer_clarification"
    assert res["technician_assignment_status"] == "unassigned_no_technician_available"
    assert res["available_technicians_count"] == 0
    assert res["customer_notification_status"] == "in_app_clarification_requested"


def test_whirlpool_refrigerator_cooling_retrieves_verified_whirlpool_guide(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)
    _patch_common_workflow_db(monkeypatch, available_techs=[{"user_id": 5, "full_name": "Arun Tech"}])
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])

    graph = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=lambda _uid: [])
    res = graph.invoke(
        {
            "user_id": 505,
            "appliance_type": "refrigerator",
            "brand": "Whirlpool",
            "model": "IntelliFresh",
            "complaint_text": "Whirlpool refrigerator is not cooling properly and air vents feel warm.",
            "agent_trace": [],
        }
    )

    assert res["rag_confident"] is True
    assert len(res["rag_sources"]) >= 1
    assert res["rag_sources"][0]["brand"] == "Whirlpool"
    assert "Cooling" in res["rag_sources"][0]["title"]
    assert res["diagnosis_confidence"] in {"high", "medium"}
    assert res["ticket_status"] == "Awaiting Customer Confirmation"
    assert len(res["troubleshooting_steps"]) >= 2


def test_agent2_audit_matrix_duplicates_recurrence_changed_code_missing_solution_and_uncertain(
    tmp_path: Path, monkeypatch
):
    rag = _create_test_rag(tmp_path)
    stored: list[dict] = []

    def fake_fetch_history(uid: int):
        return [t for t in stored if t["user_id"] == uid]

    def fake_save(ticket_action: str, matched_ticket_id: int | None, payload: dict, messages: list[dict]):
        _ = messages
        if ticket_action == "update_existing_ticket" and matched_ticket_id:
            for rec in stored:
                if rec["id"] == matched_ticket_id:
                    rec.update(payload)
                    return rec
        cid = len(stored) + 1
        rec = {
            "id": cid,
            "ticket_code": f"RSV-AUD-{cid:04d}",
            **payload,
        }
        if payload.get("parent_ticket_id"):
            parent = next((p for p in stored if p["id"] == payload["parent_ticket_id"]), None)
            if parent:
                rec["parent_ticket_code"] = parent["ticket_code"]
        stored.append(rec)
        return rec

    def fake_escalate(complaint_id: int, reason: str, agent_trace: list, **_kw):
        for rec in stored:
            if rec["id"] == complaint_id:
                rec["status"] = "Escalated"
                rec["escalation_status"] = "escalated"
                rec["escalated_reason"] = reason
                rec["agent_trace"] = agent_trace
                return rec
        return {"id": complaint_id, "status": "Escalated", "agent_trace": agent_trace}

    def fake_trace(complaint_id: int, agent_trace: list, **kw):
        for rec in stored:
            if rec["id"] == complaint_id:
                rec["agent_trace"] = agent_trace
                rec.update({k: v for k, v in kw.items() if v is not None})
                return rec
        return {"id": complaint_id, "agent_trace": agent_trace}

    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])
    monkeypatch.setattr(nodes.db, "save_complaint_and_messages", fake_save)
    monkeypatch.setattr(nodes.db, "escalate_ticket_and_log", fake_escalate)
    monkeypatch.setattr(nodes.db, "update_complaint_agent_trace", fake_trace)
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: [{"user_id": 8, "full_name": "Meena Tech"}])

    graph = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=fake_fetch_history)

    # Scenario 1 & 12: Active complaint submitted twice -> updates same ticket, no duplicate
    first = graph.invoke(
        {
            "user_id": 701,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "Samsung WW70 washer displays 5C and water is not draining.",
            "agent_trace": [],
        }
    )
    assert first["ticket_action"] == "create_new_ticket"
    assert len(stored) == 1

    # Scenario 6: Repeated complaint with changed error code (5C -> 5E) on same machine with recurrence cue
    changed_code = graph.invoke(
        {
            "user_id": 701,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "Water still not draining on Samsung WW70 and now showing error 5E instead of 5C.",
            "agent_trace": [],
        }
    )
    assert changed_code["ticket_action"] == "update_existing_ticket"
    assert changed_code["matched_ticket_code"] == first["ticket_code"]
    assert changed_code["is_repeat_complaint"] is True
    assert len(stored) == 1

    # Scenario 3: Same appliance (Samsung WW70 washer) with completely different problem -> separate ticket
    diff_prob = graph.invoke(
        {
            "user_id": 701,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "Samsung WW70 door latch handle physically snapped and door will not close.",
            "agent_trace": [],
        }
    )
    assert diff_prob["history_relationship"] == "unrelated_history"
    assert diff_prob["ticket_action"] == "create_new_ticket"
    assert len(stored) == 2

    # Scenario 4: Same leakage symptom on different appliance (Refrigerator vs Washer) -> separate ticket
    stored.append(
        {
            "id": 990,
            "ticket_code": "RSV-AUD-0990",
            "user_id": 701,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_category": "water_leakage",
            "issue_summary": "Washer water leakage",
            "issue_signature": "water_leakage:leaking_water",
            "description": "Water leaking onto floor from front.",
            "status": "Open",
            "repeat_count": 1,
        }
    )
    diff_app = graph.invoke(
        {
            "user_id": 701,
            "appliance_type": "refrigerator",
            "brand": "Samsung",
            "model": "RT28",
            "complaint_text": "Samsung refrigerator has water leaking inside crisper drawer onto floor.",
            "agent_trace": [],
        }
    )
    assert diff_app["history_relationship"] == "unrelated_history"
    assert diff_app["ticket_action"] == "create_new_ticket"

    # Scenario 5: Similar complaint from a second customer -> isolated per user_id
    other_cust = graph.invoke(
        {
            "user_id": 702,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "Samsung WW70 washer displays 5C and water is not draining.",
            "agent_trace": [],
        }
    )
    assert other_cust["history_relationship"] == "no_previous_complaint"
    assert other_cust["ticket_action"] == "create_new_ticket"

    # Scenario 7 + Case B: Previously resolved ticket WITH NO recorded solution & technician remarks recurring
    stored.append(
        {
            "id": 995,
            "ticket_code": "RSV-PREV-NOSOL",
            "user_id": 703,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_category": "drainage_issue",
            "issue_summary": "Samsung WW70 drain blockage 5C",
            "issue_signature": "drainage_issue:code:5c",
            "description": "Samsung WW70 shows 5C and water is not draining.",
            "status": "Resolved",
            "repeat_count": 1,
            "ai_solution_summary": None,
            "technician_remarks": "Cleared coin trap during visit; advised monitoring drain pump.",
            "resolved_at": "2026-12-20T12:00:00",
        }
    )
    no_sol_prompt = graph.invoke(
        {
            "user_id": 703,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "Samsung WW70 shows 5C again and water is not draining.",
            "agent_trace": [],
        }
    )
    assert no_sol_prompt["history_relationship"] == "repeated_after_resolution"
    assert no_sol_prompt["ticket_action"] == "ask_recurrence_confirmation"
    assert no_sol_prompt["recurrence_confirmation_needed"] is True
    assert "Cleared coin trap" in (no_sol_prompt["matched_technician_remarks"] or "")

    no_sol_recur = graph.invoke(
        {
            "user_id": 703,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW70",
            "complaint_text": "Samsung WW70 shows 5C again and water is not draining.",
            "confirm_recurrence": True,
            "agent_trace": [],
        }
    )
    assert no_sol_recur["history_relationship"] == "repeated_after_resolution"
    assert no_sol_recur["parent_ticket_id"] == 995
    assert no_sol_recur["matched_previous_solution"] is None
    assert "Cleared coin trap" in (no_sol_recur["matched_technician_remarks"] or "")
    assert no_sol_recur["ticket_action"] == "create_new_ticket"
    assert "No prior AI solution recorded" in no_sol_recur["solution_text"]

    # Case D: Similar symptoms with uncertain identity (unspecified brand against prior branded washer)
    uncertain = graph.invoke(
        {
            "user_id": 701,
            "appliance_type": "washing_machine",
            "brand": "",
            "model": "",
            "complaint_text": "Washing machine is draining slowly.",
            "agent_trace": [],
        }
    )
    assert uncertain["history_relationship"] == "uncertain_relationship"
    assert uncertain["is_repeat_complaint"] is False
    assert uncertain["ticket_action"] == "create_new_ticket"
    assert len(uncertain["history_missing_details"]) >= 1


def test_unrelated_complaint_photo_excluded_and_flagged(monkeypatch, tmp_path):
    rag = _create_test_rag(tmp_path)
    stored: list[dict] = []

    def fake_save(ticket_action: str, matched_ticket_id: int | None, payload: dict, messages: list[dict]):
        _ = (ticket_action, matched_ticket_id, messages)
        cid = len(stored) + 1
        rec = {"id": cid, "ticket_code": f"RSV-TEST-{cid:04d}", **payload}
        stored.append(rec)
        return rec

    def fake_trace(complaint_id: int, agent_trace: list, **kw):
        return {"id": complaint_id, "agent_trace": agent_trace, **kw}

    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])
    monkeypatch.setattr(nodes.db, "save_complaint_and_messages", fake_save)
    monkeypatch.setattr(nodes.db, "update_complaint_agent_trace", fake_trace)
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: [])

    app_graph = workflow.build_resolveai_workflow(
        rag_store=rag,
        complaints_fetcher=lambda _uid: stored,
    )

    result = app_graph.invoke(
        {
            "user_id": 704,
            "appliance_type": "washing_machine",
            "brand": "LG",
            "model": "FHM1207",
            "complaint_text": "LG washer is not draining water properly.",
            "vision_context": {
                "appliance_type": "television",
                "detected_appliance_id": "unrelated_image",
                "condition_classification": "unrelated_image",
                "visible_observations": ["A flat-screen television on a stand."],
                "limitations_note": "The uploaded image shows a Television rather than a Washing Machine.",
            },
            "agent_trace": [],
        }
    )

    assert result["extracted_facts"]["visual_mismatch"] is True
    assert any("did not match" in item.lower() for item in result["missing_information"])
    assert "Photo Check Notice:" in result["solution_text"]


def test_chromadb_unavailable_and_agent1_no_brand_invention_and_same_appliance_different_fault(
    monkeypatch, tmp_path
):
    stored: list[dict] = []

    def fake_save(ticket_action: str, matched_ticket_id: int | None, payload: dict, messages: list[dict]):
        _ = (ticket_action, matched_ticket_id, messages)
        cid = len(stored) + 1
        rec = {"id": cid, "ticket_code": f"RSV-RAGOUT-{cid:04d}", **payload}
        stored.append(rec)
        return rec

    def fake_trace(complaint_id: int, agent_trace: list, **kw):
        for rec in stored:
            if rec["id"] == complaint_id:
                rec["agent_trace"] = agent_trace
                rec.update({k: v for k, v in kw.items() if v is not None})
                return rec
        return {"id": complaint_id, "agent_trace": agent_trace}

    def fake_escalate(complaint_id: int, reason: str, agent_trace: list, **kw):
        for rec in stored:
            if rec["id"] == complaint_id:
                rec["status"] = "Escalated"
                rec["escalation_status"] = "escalated"
                rec["escalated_reason"] = reason
                rec["agent_trace"] = agent_trace
                rec.update({k: v for k, v in kw.items() if v is not None})
                return rec
        return {"id": complaint_id, "status": "Escalated", "agent_trace": agent_trace}

    # Agent 1 LLM tries to invent Samsung + WW90 when customer never gave them
    monkeypatch.setattr(
        nodes,
        "call_gemini_json",
        lambda **kwargs: {
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "WW90",
            "complaint_category": "drainage_issue",
            "urgency": "medium",
            "severity": "moderate",
            "issue_summary": "Washer drainage fault",
        },
    )
    monkeypatch.setattr(nodes.db, "save_complaint_and_messages", fake_save)
    monkeypatch.setattr(nodes.db, "update_complaint_agent_trace", fake_trace)
    monkeypatch.setattr(nodes.db, "escalate_ticket_and_log", fake_escalate)
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: [])

    class _BrokenRag:
        def retrieve(self, **_kwargs):
            raise RuntimeError("Simulated ChromaDB offline")

    # Scenario 11: ChromaDB unavailable -> degrades safely, creates Escalated ticket, does not invent brand/model
    app_broken_rag = workflow.build_resolveai_workflow(
        rag_store=cast(Any, _BrokenRag()),
        complaints_fetcher=lambda uid: [t for t in stored if t["user_id"] == uid],
    )
    out = app_broken_rag.invoke(
        {
            "user_id": 801,
            "appliance_type": "washing_machine",
            "brand": "",
            "model": "",
            "complaint_text": "Water is not draining from the tub cleanly.",
            "agent_trace": [],
        }
    )
    assert out["normalized_brand"] == "Generic"
    assert out["normalized_model"] == ""
    assert out["rag_confident"] is False
    assert out["ticket_status"] == "Escalated"
    assert out["escalated"] is True
    assert "ChromaDB" in (out["withheld_reason"] or "")

    # Scenario 7: Same appliance + different fault for same customer with healthy RAG -> new ticket (unrelated_history)
    rag = _create_test_rag(tmp_path)
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])
    app_ok = workflow.build_resolveai_workflow(
        rag_store=rag,
        complaints_fetcher=lambda uid: [t for t in stored if t["user_id"] == uid],
    )
    t1 = app_ok.invoke(
        {
            "user_id": 802,
            "appliance_type": "refrigerator",
            "brand": "Whirlpool",
            "model": "IF278",
            "complaint_text": "Whirlpool IF278 freezer compartment is not cooling and has ice buildup.",
            "agent_trace": [],
        }
    )
    assert t1["ticket_action"] == "create_new_ticket"

    t2 = app_ok.invoke(
        {
            "user_id": 802,
            "appliance_type": "refrigerator",
            "brand": "Whirlpool",
            "model": "IF278",
            "complaint_text": "Whirlpool IF278 exterior door hinge is noisy and leaking water at base.",
            "agent_trace": [],
        }
    )
    assert t2["history_relationship"] == "unrelated_history"
    assert t2["ticket_action"] == "create_new_ticket"
    assert t2["ticket_code"] != t1["ticket_code"]


def test_ask_ai_conversational_intents_and_fallbacks(tmp_path: Path, monkeypatch):
    from app import assistant

    rag = _create_test_rag(tmp_path)
    # Stub Gemini as available with dynamic echo of prompt context so unit tests stay deterministic & offline
    monkeypatch.setattr(
        assistant,
        "_invoke_llm_json",
        lambda **kwargs: (
            {
                **kwargs["fallback"],
                "answer": f"[{kwargs['fallback'].get('answer', '')}]",
            },
            {"gemini_available": True, "provider": "mock-gemini", "error": None},
        ),
    )

    # 1. Safety-critical microwave query -> specific hazard guidance, never generic doc-mismatch fallback
    mw = assistant.answer_conversational_query(
        user_id=901,
        question="My microwave is not turning on and some burning smell also comes.",
        rag_store=rag,
        complaints_fetcher=lambda uid: [],
    )
    assert mw["intent"] == "safety_critical"
    assert mw["detectedAppliance"] == "microwave"
    assert mw["recommendFormalComplaint"] is True
    assert "Generic unknown" not in mw["answer"]
    assert "unplug" in mw["safetyWarning"].lower() or "power" in mw["safetyWarning"].lower()
    assert mw["geminiAvailable"] is True
    assert mw["ragAvailable"] is True

    # 2. Error code lookup -> extracts E1 and answers
    err = assistant.answer_conversational_query(
        user_id=901,
        question="What does E1 error mean?",
        rag_store=rag,
        complaints_fetcher=lambda uid: [],
    )
    assert err["intent"] == "error_code"
    assert "E1" in err["errorCodes"]
    assert len(err["answer"]) > 20

    # 3. General comparison question
    cmp_res = assistant.answer_conversational_query(
        user_id=901,
        question="What is the difference between inverter and non-inverter AC?",
        rag_store=rag,
        complaints_fetcher=lambda uid: [],
    )
    assert cmp_res["intent"] == "general_info"
    assert cmp_res["detectedAppliance"] == "air_conditioner"
    assert cmp_res["recommendFormalComplaint"] is False

    # 4. Authenticated ticket status lookup with real tickets vs empty tickets (no invented IDs)
    ticket_res = assistant.answer_conversational_query(
        user_id=901,
        question="How can I check my previous complaint status?",
        rag_store=rag,
        complaints_fetcher=lambda uid: [
            {
                "id": 77,
                "ticket_code": "RSV-20261221-9001",
                "appliance_type": "washing_machine",
                "brand": "Samsung",
                "status": "In Progress",
                "issue_summary": "Drum not spinning",
            }
        ],
    )
    assert ticket_res["intent"] == "ticket_status"
    assert ticket_res["groundedBy"] == "customer_tickets"
    assert "RSV-20261221-9001" in ticket_res["answer"]

    empty_ticket_res = assistant.answer_conversational_query(
        user_id=902,
        question="Check my previous complaint status",
        rag_store=rag,
        complaints_fetcher=lambda uid: [],
    )
    assert empty_ticket_res["intent"] == "ticket_status"
    assert "RSV-" not in empty_ticket_res["answer"]

    # 5. Session-scoped follow-up carry-over vs fresh session isolation
    followup = assistant.answer_conversational_query(
        user_id=901,
        question="Why does it make that loud noise during spin?",
        conversation_history=[
            {"role": "user", "content": "My LG washing machine is leaking water."},
            {"role": "assistant", "content": "Check the door gasket and inlet hose."},
        ],
        rag_store=rag,
        complaints_fetcher=lambda uid: [],
    )
    assert followup["detectedAppliance"] == "washing_machine"
    assert followup["detectedBrand"] == "LG"

    isolated = assistant.answer_conversational_query(
        user_id=903,
        question="Why does it make that loud noise?",
        conversation_history=[],
        rag_store=rag,
        complaints_fetcher=lambda uid: [],
    )
    assert isolated["detectedBrand"] is None

    # Assistant citation of other brands in prior turn must NOT leak into detectedBrand on follow-up
    no_assistant_brand_leak = assistant.answer_conversational_query(
        user_id=904,
        question="Why does it blow warm air even when the fan runs?",
        conversation_history=[
            {"role": "user", "content": "AC not cooling"},
            {"role": "assistant", "content": "Reference note from LG / Daikin / Voltas guide: clean the filter."},
        ],
        rag_store=rag,
        complaints_fetcher=lambda uid: [],
    )
    assert no_assistant_brand_leak["detectedAppliance"] == "air_conditioner"
    assert no_assistant_brand_leak["detectedBrand"] is None

    # 6. Out-of-scope polite handling
    oos = assistant.answer_conversational_query(
        user_id=901,
        question="What is the capital of France?",
        rag_store=rag,
        complaints_fetcher=lambda uid: [],
    )
    assert oos["intent"] == "out_of_scope"
    assert oos["recommendFormalComplaint"] is False
    assert "appliance" in oos["answer"].lower()

    # 7. Gemini outage fallback
    monkeypatch.setattr(
        assistant,
        "_invoke_llm_json",
        lambda **kwargs: (kwargs["fallback"], {"gemini_available": False, "provider": "none", "error": "timeout"}),
    )
    no_llm = assistant.answer_conversational_query(
        user_id=901,
        question="How should I maintain my washing machine?",
        rag_store=rag,
        complaints_fetcher=lambda uid: [],
    )
    assert no_llm["intent"] == "maintenance"
    assert no_llm["geminiAvailable"] is False
    assert len(no_llm["answer"]) > 20

    # 8. ChromaDB outage fallback
    class _BrokenRag:
        def retrieve(self, **kwargs):
            raise RuntimeError("chromadb unavailable")

    no_rag = assistant.answer_conversational_query(
        user_id=901,
        question="Refrigerator forming excessive ice in freezer",
        rag_store=cast(Any, _BrokenRag()),
        complaints_fetcher=lambda uid: [],
    )
    assert no_rag["ragAvailable"] is False
    assert no_rag["detectedAppliance"] == "refrigerator"
    assert len(no_rag["answer"]) > 20


def test_six_user_complaint_scenarios_and_relevance_gates(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)
    stored = _patch_common_workflow_db(monkeypatch, available_techs=[{"user_id": 21, "full_name": "Suresh Tech"}])

    # Simulate Gemini trying to drift Test 1 to cooling or inject "Generic unknown" -> Agent 1 + Agent 3 must block it!
    def _mock_gemini(**kwargs):
        sys_inst = kwargs.get("system_instruction", "")
        prompt = kwargs.get("prompt", "")
        if "Agent 1" in sys_inst:
            if "Not turning ON" in prompt:
                return {
                    **kwargs["fallback"],
                    "complaint_category": "cooling_or_frost_issue",  # Drift attempt
                    "brand": "LG",
                }
            if "incomplete complaint" in prompt.lower():
                return {
                    **kwargs["fallback"],
                    "brand": "Generic unknown",
                    "model": "unknown",
                    "complaint_category": "cooling_or_frost_issue",
                }
            return kwargs["fallback"]
        if "Samsung refrigerator" in prompt and "Not cooling" in prompt:
            return {
                "solution_text": "Inspect the Samsung refrigerator thermostat, air vents, and rubber door gasket seal for frost buildup.",
                "troubleshooting_steps": [
                    "Set fresh food compartment to 3°C and verify interior air vents are unobstructed.",
                    "Check the rubber door gasket seal using the paper-slide test.",
                ],
                "extra_safety_warning": "",
                "requires_technician_escalation": False,
            }
        return kwargs["fallback"]

    monkeypatch.setattr(nodes, "call_gemini_json", _mock_gemini)

    # Test 1: LG refrigerator – Not turning ON -> power_failure (NOT cooling), cooling guide rejected, NO cooling solutions
    # Also ensure Agent 2 does NOT confuse it with a prior LG refrigerator cooling ticket!
    prior_cooling = [
        {
            "id": 910,
            "ticket_code": "RSV-PREV-0910",
            "user_id": 701,
            "appliance_type": "refrigerator",
            "brand": "LG",
            "model": "",
            "complaint_category": "cooling_or_frost_issue",
            "issue_summary": "LG refrigerator not cooling properly",
            "issue_signature": "cooling_or_frost_issue:cooling",
            "description": "LG refrigerator is not cooling and vents are warm.",
            "priority": "high",
            "safety_risk": "low",
            "status": "In Progress",
            "repeat_count": 1,
        }
    ]
    g_with_history = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=lambda _uid: prior_cooling)
    t1 = g_with_history.invoke(
        {
            "user_id": 701,
            "appliance_type": "refrigerator",
            "brand": "LG",
            "model": "GL-T292",
            "complaint_text": "LG refrigerator – Not turning ON",
            "agent_trace": [],
        }
    )
    assert t1["normalized_appliance_type"] == "refrigerator"
    assert t1["normalized_brand"] == "LG"
    assert t1["normalized_model"] == "GL-T292"
    assert t1["complaint_category"] == "power_failure"
    assert t1["history_relationship"] == "unrelated_history"
    assert t1["ticket_action"] == "create_new_ticket"
    assert t1["rag_confident"] is False
    assert t1["rag_sources"] == []
    assert any("fault_mismatch:power_failure" in str(d.get("rejectionReason", "")) for d in t1["rejected_mismatched_sources"])
    assert "thermostat" not in t1["solution_text"].lower()
    assert not any("thermostat" in s.lower() or "defrost" in s.lower() for s in t1["troubleshooting_steps"])
    assert t1["diagnosis_confidence"] == "low"
    assert t1["escalated"] is True

    # Test 2: Samsung refrigerator – Not cooling -> cooling_or_frost_issue + relevant Samsung guide
    g_clean = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=lambda _uid: [])
    t2 = g_clean.invoke(
        {
            "user_id": 702,
            "appliance_type": "refrigerator",
            "brand": "Samsung",
            "model": "RT28",
            "complaint_text": "Samsung refrigerator – Not cooling properly",
            "agent_trace": [],
        }
    )
    assert t2["normalized_appliance_type"] == "refrigerator"
    assert t2["normalized_brand"] == "Samsung"
    assert t2["normalized_model"] == "RT28"
    assert t2["complaint_category"] == "cooling_or_frost_issue"
    assert t2["rag_confident"] is True
    assert any("Cooling" in src["title"] for src in t2["rag_sources"])
    assert t2["diagnosis_confidence"] in {"medium", "high"}
    assert t2["ticket_status"] == "Awaiting Customer Confirmation"

    # Test 3: Whirlpool washing machine – Water leakage and unusual noise -> preserves both symptoms & fault categories
    t3 = g_clean.invoke(
        {
            "user_id": 703,
            "appliance_type": "washing_machine",
            "brand": "Whirlpool",
            "model": "",
            "complaint_text": "Whirlpool washing machine – Water leakage and unusual noise",
            "agent_trace": [],
        }
    )
    assert t3["normalized_appliance_type"] == "washing_machine"
    assert t3["normalized_brand"] == "Whirlpool"
    assert "water_leakage" in t3["extracted_facts"]["reported_fault_categories"]
    assert "noise_or_vibration" in t3["extracted_facts"]["reported_fault_categories"]
    assert any("leak" in s.lower() for s in t3["extracted_facts"]["reported_symptoms"])
    assert any("noise" in s.lower() for s in t3["extracted_facts"]["reported_symptoms"])
    # Unrelated Samsung/LG/Bosch washer guides must not be passed off as Whirlpool manuals
    assert t3["rag_sources"] == []
    assert t3["diagnosis_confidence"] == "low"

    # Test 4: LG refrigerator – Burning smell -> safety warning + immediate escalation, NO DIY repair steps
    t4 = g_clean.invoke(
        {
            "user_id": 704,
            "appliance_type": "refrigerator",
            "brand": "LG",
            "model": "",
            "complaint_text": "LG refrigerator has a burning smell from the back",
            "agent_trace": [],
        }
    )
    assert t4["safety_emergency"] is True
    assert t4["safety_risk"] == "critical"
    assert t4["complaint_category"] == "safety_electrical_hazard"
    assert len(t4["safety_warnings"]) >= 1
    assert t4["escalated"] is True
    assert t4["ticket_status"] == "Escalated"
    assert t4["ask_customer_confirmation"] is False
    assert "do not attempt diy" in t4["solution_text"].lower()

    # Test 5: Unknown brand and incomplete complaint -> asks clarification instead of guessing or escalating, never "Generic unknown"
    t5 = g_clean.invoke(
        {
            "user_id": 705,
            "appliance_type": "other_appliance",
            "brand": "Unknown",
            "model": "unknown",
            "complaint_text": "Unknown brand and incomplete complaint",
            "agent_trace": [],
        }
    )
    assert "Generic unknown" not in str(t5)
    assert t5["normalized_brand"] == "Generic"
    assert t5["normalized_model"] == ""
    assert t5["understanding_confidence"] == "low"
    assert t5["diagnosis_confidence"] == "low"
    assert t5["complaint_category"] == "incomplete_information"
    assert t5["rag_sources"] == []
    assert len(t5["extracted_facts"]["clarification_questions"]) >= 2
    assert t5["clarification_needed"] is True
    assert t5["escalated"] is False
    assert t5["escalation_status"] == "none"
    assert t5["ticket_status"] == "Open"
    assert t5["follow_up_status"] == "awaiting_customer_clarification"

    # Test 6: Gemini API unavailable -> safe fallback without fabricated diagnosis or unrelated documentation
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])
    t6_no_doc = g_clean.invoke(
        {
            "user_id": 706,
            "appliance_type": "refrigerator",
            "brand": "LG",
            "model": "",
            "complaint_text": "LG refrigerator – Not turning ON",
            "agent_trace": [],
        }
    )
    assert t6_no_doc["agent1_llm_available"] is False
    assert t6_no_doc["llm_available"] is False
    assert t6_no_doc["rag_sources"] == []
    assert "We could not find verified troubleshooting documentation" in t6_no_doc["solution_text"]
    assert t6_no_doc["escalated"] is True

    t6_with_doc = g_clean.invoke(
        {
            "user_id": 707,
            "appliance_type": "refrigerator",
            "brand": "Samsung",
            "model": "",
            "complaint_text": "Samsung refrigerator is not cooling",
            "agent_trace": [],
        }
    )
    assert t6_with_doc["llm_available"] is False
    assert "Gemini synthesis unavailable" in t6_with_doc["solution_text"]
    assert len(t6_with_doc["rag_sources"]) >= 1
    assert len(stored) >= 6


def test_real_gemini_service_boundary_timeout_and_five_agent_handoff(tmp_path: Path, monkeypatch):
    from app.agents import llm as llm_mod

    rag = _create_test_rag(tmp_path)
    captured_payloads: list[dict] = []
    captured_messages: list[list[dict]] = []

    def fake_save_and_messages(*, ticket_action, matched_ticket_id, payload, messages):
        captured_payloads.append(payload)
        captured_messages.append(messages)
        return {
            "id": 900 + len(captured_payloads),
            "ticket_code": f"RSV-HANDOFF-{len(captured_payloads)}",
            **payload,
        }

    monkeypatch.setattr(nodes.db, "save_complaint_and_messages", fake_save_and_messages)
    monkeypatch.setattr(
        nodes.db,
        "escalate_ticket_and_log",
        lambda complaint_id, reason, agent_trace, **_kw: {
            "id": complaint_id,
            "ticket_code": f"RSV-HANDOFF-{complaint_id}",
            "status": "Escalated",
            "escalated_reason": reason,
            "agent_trace": agent_trace,
        },
    )
    monkeypatch.setattr(
        nodes.db,
        "update_complaint_agent_trace",
        lambda complaint_id, agent_trace, **_kw: {
            "id": complaint_id,
            "ticket_code": f"RSV-HANDOFF-{complaint_id}",
            "status": "Open",
            "agent_trace": agent_trace,
        },
    )
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: [{"user_id": 55, "full_name": "Kiran"}])

    # Simulate an actual Gemini API TimeoutError inside llm.get_gemini_client -> models.generate_content
    class _TimeoutModels:
        def generate_content(self, **_kwargs):
            raise TimeoutError("Simulated Gemini API 504 gateway timeout")

    class _TimeoutClient:
        models = _TimeoutModels()

    monkeypatch.setattr(llm_mod, "get_gemini_client", lambda: _TimeoutClient())

    seen_customer_ids: list[int] = []

    def _fetcher(uid: int):
        seen_customer_ids.append(uid)
        return []

    g = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=_fetcher)

    # 1. Service-boundary timeout on LG refrigerator Not turning ON
    res_power = g.invoke(
        {
            "user_id": 8801,
            "appliance_type": "refrigerator",
            "brand": "LG",
            "model": "GL-B201",
            "complaint_text": "LG refrigerator - Not turning ON",
            "agent_trace": [],
        }
    )
    assert seen_customer_ids[-1] == 8801
    assert res_power["agent1_llm_available"] is False
    assert res_power["llm_available"] is False
    assert res_power["normalized_appliance_type"] == "refrigerator"
    assert res_power["normalized_brand"] == "LG"
    assert res_power["normalized_model"] == "GL-B201"
    assert res_power["complaint_category"] == "power_failure"
    assert res_power["rag_sources"] == []
    assert "We could not find verified troubleshooting documentation" in res_power["solution_text"]
    assert res_power["agent_trace"][0]["status"] == "fallback_mode"

    # 2. Multi-symptom handoff preservation across all 5 agents + persisted metadata
    res_multi = g.invoke(
        {
            "user_id": 8802,
            "appliance_type": "washing_machine",
            "brand": "Whirlpool",
            "model": "WM360",
            "complaint_text": "Whirlpool washing machine – Water leakage and unusual noise",
            "agent_trace": [],
        }
    )
    assert seen_customer_ids[-1] == 8802
    assert len(res_multi["agent_trace"]) == 5
    assert "water_leakage" in res_multi["reported_fault_categories"]
    assert "noise_or_vibration" in res_multi["reported_fault_categories"]
    assert any("leak" in s.lower() for s in res_multi["reported_symptoms"])
    assert any("noise" in s.lower() for s in res_multi["reported_symptoms"])
    # Verify both persisted message metadata and Agent 4 trace preserve full handoff facts
    cust_msg_meta = captured_messages[-1][0]["metadata"]
    agent_msg_meta = captured_messages[-1][1]["metadata"]
    assert "water_leakage" in cust_msg_meta["reported_fault_categories"]
    assert "noise_or_vibration" in cust_msg_meta["reported_fault_categories"]
    assert agent_msg_meta["extracted_facts"]["exact_model"] == "WM360"
    assert "water_leakage" in res_multi["agent_trace"][3]["evidence"]
    assert "noise_or_vibration" in res_multi["agent_trace"][3]["evidence"]


def test_lg_ac_appliance_isolation_and_customer_facing_language(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)
    _patch_common_workflow_db(
        monkeypatch,
        available_techs=[{"user_id": 31, "full_name": "Arvind HVAC"}],
    )
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])

    graph = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=lambda _uid: [])

    # 1 & 3 & 4 & 5: LG Air Conditioner + unusual noise must reject LG washing machine manual,
    # withhold unsupported solutions, explain specialist inspection honestly, and NEVER expose raw internals
    res_ac = graph.invoke(
        {
            "user_id": 9101,
            "appliance_type": "air_conditioner",
            "brand": "LG",
            "model": "",
            "complaint_text": "LG Air Conditioner is making loud unusual noise",
            "agent_trace": [],
        }
    )
    assert res_ac["normalized_appliance_type"] == "air_conditioner"
    assert res_ac["normalized_brand"] == "LG"
    assert res_ac["complaint_category"] == "noise_or_vibration"
    assert res_ac["safety_risk"] == "low"
    assert res_ac["rag_confident"] is False
    assert res_ac["rag_sources"] == []
    # Never pull or pass washing machine manual for AC
    assert all(
        src.get("applianceType") == "air_conditioner"
        for src in res_ac["rejected_mismatched_sources"]
    )
    assert not any("washing machine" in str(src.get("title", "")).lower() for src in res_ac["rag_sources"])
    assert (
        res_ac["solution_text"]
        == "We could not find verified troubleshooting documentation for this appliance and issue. Your complaint has been forwarded to a specialist for inspection."
    )
    # Customer-facing fields must never expose raw internal terms or safety emergency false claims
    customer_visible_blob = " ".join(
        [
            res_ac["solution_text"],
            " ".join(res_ac["troubleshooting_steps"]),
            str(res_ac.get("escalation_reason") or ""),
            " ".join(str(s.get("summary") or "") for s in res_ac["agent_trace"]),
            " ".join(str(s.get("explanation") or "") for s in res_ac["agent_trace"]),
            " ".join(str(s.get("result") or "") for s in res_ac["agent_trace"]),
        ]
    )
    assert "ChromaDB" not in customer_visible_blob
    assert "noise_or_vibration" not in customer_visible_blob
    assert "insufficient_kb" not in customer_visible_blob
    assert "unassigned_(" not in customer_visible_blob
    assert "safety emergency" not in customer_visible_blob.lower()
    assert "Unusual Noise or Vibration" in res_ac["agent_trace"][0]["result"]

    # 2: LG washing machine + LE motor overload/noise may accept ONLY washing_machine documentation (never AC)
    res_washer = graph.invoke(
        {
            "user_id": 9102,
            "appliance_type": "washing_machine",
            "brand": "LG",
            "model": "",
            "complaint_text": "LG washing machine making unusual noise with LE motor overload error",
            "agent_trace": [],
        }
    )
    assert res_washer["normalized_appliance_type"] == "washing_machine"
    assert len(res_washer["rag_sources"]) >= 1
    assert all(src.get("applianceType") == "washing_machine" for src in res_washer["rag_sources"])
    assert all(src.get("brand") == "LG" for src in res_washer["rag_sources"])


def test_agent2_intelligent_memory_duplicates_ask_ai_recurrence_concurrency_and_isolation(
    tmp_path: Path, monkeypatch
):
    from concurrent.futures import ThreadPoolExecutor
    import time
    from app import assistant as assistant_mod, main as main_mod

    rag = _create_test_rag(tmp_path)
    stored: list[dict] = []
    ask_rows: list[dict] = []
    storage_guard = __import__("threading").Lock()

    def fake_fetch(uid: int):
        with storage_guard:
            return [dict(r) for r in stored if int(r["user_id"]) == int(uid)]

    def fake_save(ticket_action: str, matched_ticket_id: int | None, payload: dict, messages: list[dict]):
        _ = messages
        with storage_guard:
            if ticket_action == "update_existing_ticket" and matched_ticket_id:
                for rec in stored:
                    if int(rec["id"]) == int(matched_ticket_id):
                        rec.update(payload)
                        return dict(rec)
            cid = len(stored) + 1
            rec = {
                "id": cid,
                "ticket_code": f"RSV-MEM-{cid:04d}",
                **payload,
            }
            if payload.get("parent_ticket_id"):
                parent = next((p for p in stored if p["id"] == payload["parent_ticket_id"]), None)
                if parent:
                    rec["parent_ticket_code"] = parent["ticket_code"]
            stored.append(rec)
            return dict(rec)

    def fake_escalate(complaint_id: int, reason: str, agent_trace: list, **kw):
        with storage_guard:
            for rec in stored:
                if int(rec["id"]) == int(complaint_id):
                    rec["status"] = "Escalated"
                    rec["escalation_status"] = "escalated"
                    rec["escalated_reason"] = reason
                    rec["agent_trace"] = agent_trace
                    rec.update({k: v for k, v in kw.items() if v is not None})
                    return dict(rec)
        return {"id": complaint_id, "status": "Escalated", "agent_trace": agent_trace}

    def fake_trace(complaint_id: int, agent_trace: list, **kw):
        with storage_guard:
            for rec in stored:
                if int(rec["id"]) == int(complaint_id):
                    rec["agent_trace"] = agent_trace
                    rec.update({k: v for k, v in kw.items() if v is not None})
                    return dict(rec)
        return {"id": complaint_id, "agent_trace": agent_trace}

    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])
    monkeypatch.setattr(nodes.db, "save_complaint_and_messages", fake_save)
    monkeypatch.setattr(nodes.db, "escalate_ticket_and_log", fake_escalate)
    monkeypatch.setattr(nodes.db, "update_complaint_agent_trace", fake_trace)
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)
    monkeypatch.setattr(nodes.db, "find_available_technicians", lambda **_kw: [{"user_id": 12, "full_name": "Ravi Tech"}])

    graph = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=fake_fetch)

    # Scenario 1: Exact LG AC complaint repeated ("Please help.") -> reuses ticket & explains cleanly
    first = graph.invoke(
        {
            "user_id": 9201,
            "appliance_type": "air_conditioner",
            "brand": "LG",
            "model": "",
            "complaint_text": "My LG AC is making unusual noise.",
            "agent_trace": [],
        }
    )
    assert first["ticket_action"] == "create_new_ticket"
    assert len(stored) == 1
    first_code = first["ticket_code"]

    second = graph.invoke(
        {
            "user_id": 9201,
            "appliance_type": "air_conditioner",
            "brand": "LG",
            "model": "",
            "complaint_text": "My LG AC is making unusual noise. Please help.",
            "agent_trace": [],
        }
    )
    assert second["ticket_action"] == "update_existing_ticket"
    assert second["matched_ticket_code"] == first_code
    assert second["ticket_code"] == first_code
    assert len(stored) == 1
    assert "already registered under ticket" in second["solution_text"]
    assert "No new ticket has been created" in second["solution_text"]

    # Scenario 2 & 3: Ask AI remembers prior question across sessions (user-scoped), but fresh if new symptoms added
    def fake_ask_fetch(uid: int):
        return [dict(r) for r in reversed(ask_rows) if int(r["user_id"]) == int(uid)]

    def fake_ask_save(**kw):
        rid = len(ask_rows) + 1
        ask_rows.append({"id": rid, **kw})
        return rid

    monkeypatch.setattr(
        assistant_mod,
        "_invoke_llm_json",
        lambda **_kw: (
            {
                "answer": "Check that your LG refrigerator door gasket seals tightly and vents are unblocked.",
                "safety_warning": "",
                "follow_up_questions": ["Is the freezer cold while the fridge compartment is warm?"],
                "recommend_formal_complaint": False,
            },
            {"gemini_available": True},
        ),
    )

    q1 = assistant_mod.answer_conversational_query(
        user_id=9201,
        question="My LG refrigerator is not cooling properly.",
        conversation_history=[],
        rag_store=rag,
        complaints_fetcher=fake_fetch,
        interactions_fetcher=fake_ask_fetch,
        interaction_saver=fake_ask_save,
    )
    assert q1["previousAnswerReused"] is False
    assert len(ask_rows) == 1

    # Simulated new login/session (empty conversation_history) with repeated question -> reused
    q2 = assistant_mod.answer_conversational_query(
        user_id=9201,
        question="My LG refrigerator is not cooling properly. Please help.",
        conversation_history=[],
        rag_store=rag,
        complaints_fetcher=fake_fetch,
        interactions_fetcher=fake_ask_fetch,
        interaction_saver=fake_ask_save,
    )
    assert q2["previousAnswerReused"] is True
    assert q2["groundedBy"] == "previous_customer_interaction"
    assert "previously asked question" in q2["answer"].lower()
    assert len(ask_rows) == 1

    # Scenario 9: Customer isolation -> another customer asking same question does NOT see customer 9201's history
    q_other_user = assistant_mod.answer_conversational_query(
        user_id=9202,
        question="My LG refrigerator is not cooling properly.",
        conversation_history=[],
        rag_store=rag,
        complaints_fetcher=fake_fetch,
        interactions_fetcher=fake_ask_fetch,
        interaction_saver=fake_ask_save,
    )
    assert q_other_user["previousAnswerReused"] is False
    assert len(ask_rows) == 2

    # Customer adds new critical symptom -> processes fresh instead of replaying stale answer
    q3_new_symptom = assistant_mod.answer_conversational_query(
        user_id=9201,
        question="My LG refrigerator is not cooling properly and now sparking with burning smell.",
        conversation_history=[],
        rag_store=rag,
        complaints_fetcher=fake_fetch,
        interactions_fetcher=fake_ask_fetch,
        interaction_saver=fake_ask_save,
    )
    assert q3_new_symptom["previousAnswerReused"] is False
    assert q3_new_symptom["intent"] == "safety_critical"
    assert q3_new_symptom["recommendFormalComplaint"] is True

    # Scenarios 5, 6, 7: Different problem on same appliance + different appliance with similar symptom
    diff_ac_fault = graph.invoke(
        {
            "user_id": 9201,
            "appliance_type": "air_conditioner",
            "brand": "LG",
            "model": "",
            "complaint_text": "My LG AC is not cooling and room stays warm.",
            "agent_trace": [],
        }
    )
    assert diff_ac_fault["ticket_action"] == "create_new_ticket"
    assert diff_ac_fault["ticket_code"] != first_code

    diff_appliance_same_symptom = graph.invoke(
        {
            "user_id": 9201,
            "appliance_type": "washing_machine",
            "brand": "Samsung",
            "model": "",
            "complaint_text": "My Samsung washing machine is making unusual noise.",
            "agent_trace": [],
        }
    )
    assert diff_appliance_same_symptom["ticket_action"] == "create_new_ticket"

    # Scenario 8: Concurrent duplicate requests via FastAPI handler + user_submission_lock
    orig_wf = main_mod.workflow_app
    orig_rag = main_mod.rag_store

    def slow_save(ticket_action: str, matched_ticket_id: int | None, payload: dict, messages: list[dict]):
        time.sleep(0.05)
        return fake_save(ticket_action, matched_ticket_id, payload, messages)

    monkeypatch.setattr(nodes.db, "save_complaint_and_messages", slow_save)
    main_mod.rag_store = rag
    main_mod.workflow_app = workflow.build_resolveai_workflow(rag_store=rag, complaints_fetcher=fake_fetch)
    try:
        req = main_mod.ResolveComplaintRequest(
            user_id=9299,
            customer_name="Concurrent Tester",
            appliance_type="washing_machine",
            brand="Samsung",
            model="WW70",
            complaint_text="Samsung WW70 washer shows 5C error and water is not draining.",
        )
        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(main_mod.resolve_complaint, req)
            f2 = pool.submit(main_mod.resolve_complaint, req)
            r1 = f1.result(timeout=15)
            r2 = f2.result(timeout=15)

        user_9299_tickets = [r for r in stored if int(r["user_id"]) == 9299]
        assert len(user_9299_tickets) == 1
        assert r1["ticketCode"] == r2["ticketCode"]
        assert {r1["ticketAction"], r2["ticketAction"]} == {"create_new_ticket", "update_existing_ticket"}
    finally:
        main_mod.workflow_app = orig_wf
        main_mod.rag_store = orig_rag
