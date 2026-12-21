from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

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

    def fake_create_ticket(data: dict):
        cid = len(stored_tickets) + 1
        rec = {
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

    def fake_update_ticket(complaint_id: int, data: dict):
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
                rec["escalated_reason"] = reason
                return rec
        return {}

    def fake_add_message(**kwargs):
        stored_messages.append(kwargs)
        return len(stored_messages)

    monkeypatch.setattr(nodes.db, "create_complaint_ticket", fake_create_ticket)
    monkeypatch.setattr(nodes.db, "update_existing_ticket", fake_update_ticket)
    monkeypatch.setattr(nodes.db, "escalate_ticket", fake_escalate_ticket)
    monkeypatch.setattr(nodes.db, "add_complaint_message", fake_add_message)
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)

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


def test_safety_emergency_blocks_diy_and_escalates(tmp_path: Path, monkeypatch):
    rag = _create_test_rag(tmp_path)
    monkeypatch.setattr(nodes, "call_gemini_json", lambda **kwargs: kwargs["fallback"])

    monkeypatch.setattr(
        nodes.db,
        "create_complaint_ticket",
        lambda data: {
            "id": 99,
            "ticket_code": "RSV-SAFE-0099",
            **data,
        },
    )
    monkeypatch.setattr(nodes.db, "add_complaint_message", lambda **_kw: 1)
    monkeypatch.setattr(
        nodes.db,
        "escalate_ticket",
        lambda cid, reason, _trace: {
            "id": cid,
            "ticket_code": "RSV-SAFE-0099",
            "status": "Escalated",
            "escalated_reason": reason,
        },
    )
    monkeypatch.setattr(nodes.db, "fetch_latest_booking_for_complaint", lambda _cid: None)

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
