from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .agents.workflow import build_resolveai_workflow
from .config import settings
from .db import check_db_health, scan_and_escalate_overdue_complaints
from .rag import KnowledgeBaseRAG

rag_store: KnowledgeBaseRAG | None = None
workflow_app = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global rag_store, workflow_app
    rag_store = KnowledgeBaseRAG()
    rag_store.ensure_seeded()
    workflow_app = build_resolveai_workflow(rag_store=rag_store)
    yield


app = FastAPI(
    title="ResolveAI Agentic Support & RAG Service",
    version="1.0.0",
    lifespan=lifespan,
)


class ResolveComplaintRequest(BaseModel):
    user_id: int = Field(..., gt=0)
    customer_name: str = ""
    appliance_type: str = ""
    brand: str = ""
    model: str = ""
    complaint_text: str = Field(..., min_length=3, max_length=4000)
    ticket_id: int | None = None
    vision_context: dict[str, Any] | None = None


class IngestDocItem(BaseModel):
    doc_slug: str = Field(..., min_length=2, max_length=120)
    title: str = Field(..., min_length=3, max_length=200)
    appliance_type: str = Field(..., min_length=2, max_length=64)
    brand: str = "Generic"
    model: str = ""
    category: str = "troubleshooting"
    source_attribution: str = "ResolveAI Authorized Knowledge Base"
    content: str = Field(..., min_length=20)


class IngestRequest(BaseModel):
    documents: list[IngestDocItem]


def _serialize_ticket(ticket: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in (ticket or {}).items():
        if hasattr(v, "isoformat"):
            out[k] = v.isoformat()
        else:
            out[k] = v
    return out


@app.get("/ai/health")
def ai_health():
    db_ok = False
    try:
        db_ok = check_db_health()
    except Exception:
        db_ok = False

    chunks_count = 0
    emb_mode = "uninitialized"
    if rag_store is not None:
        chunks_count = rag_store.collection.count()
        emb_mode = rag_store.embedding_mode

    return {
        "status": "ok",
        "service": "resolveai-python-langgraph",
        "database_connected": db_ok,
        "gemini_configured": bool(settings.gemini_api_key),
        "chromadb_chunks": chunks_count,
        "embedding_mode": emb_mode,
    }


@app.post("/ai/resolve-complaint")
def resolve_complaint(payload: ResolveComplaintRequest):
    if workflow_app is None or rag_store is None:
        raise HTTPException(status_code=503, detail="AI workflow is still initializing.")

    initial_state = {
        "user_id": payload.user_id,
        "customer_name": payload.customer_name,
        "appliance_type": payload.appliance_type,
        "brand": payload.brand,
        "model": payload.model,
        "complaint_text": payload.complaint_text,
        "ticket_id": payload.ticket_id,
        "vision_context": payload.vision_context,
        "agent_trace": [],
    }

    result = workflow_app.invoke(initial_state)
    ticket = _serialize_ticket(result.get("ticket") or {})

    return {
        "ticket": ticket,
        "ticketCode": result.get("ticket_code") or ticket.get("ticket_code"),
        "status": result.get("ticket_status") or ticket.get("status"),
        "isRepeatComplaint": bool(result.get("is_repeat_complaint")),
        "repeatCount": int(result.get("matched_repeat_count") or ticket.get("repeat_count") or 1),
        "ticketAction": result.get("ticket_action"),
        "applianceType": result.get("normalized_appliance_type"),
        "brand": result.get("normalized_brand"),
        "model": result.get("normalized_model"),
        "complaintCategory": result.get("complaint_category"),
        "priority": result.get("urgency"),
        "safetyRisk": result.get("safety_risk"),
        "safetyWarnings": result.get("safety_warnings") or [],
        "solutionText": result.get("solution_text") or "",
        "troubleshootingSteps": result.get("troubleshooting_steps") or [],
        "ragSources": result.get("rag_sources") or [],
        "needsCustomerConfirmation": bool(result.get("ask_customer_confirmation")),
        "escalated": bool(result.get("escalated")),
        "escalationReason": result.get("escalation_reason"),
        "followUpStatus": result.get("follow_up_status"),
        "agentTrace": result.get("agent_trace") or [],
    }


@app.post("/ai/ingest")
def ingest_knowledge(payload: IngestRequest):
    if rag_store is None:
        raise HTTPException(status_code=503, detail="RAG store not initialized.")
    result = rag_store.ingest_documents([doc.model_dump() for doc in payload.documents])
    return result


@app.get("/ai/knowledge/search")
def search_knowledge(q: str, appliance_type: str = "", brand: str = "", top_k: int = 4):
    if rag_store is None:
        raise HTTPException(status_code=503, detail="RAG store not initialized.")
    return {
        "query": q,
        "results": rag_store.retrieve(q, appliance_type=appliance_type, brand=brand, top_k=top_k),
    }


@app.post("/ai/escalation-scan")
def run_escalation_scan():
    escalated = scan_and_escalate_overdue_complaints()
    return {
        "scanned": True,
        "escalatedCount": len(escalated),
        "escalatedTickets": escalated,
    }
