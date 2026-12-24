from __future__ import annotations

from contextlib import asynccontextmanager
import logging
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .agents.nodes import DatabaseOperationError
from .agents.workflow import build_resolveai_workflow
from .assistant import answer_conversational_query
from .config import settings
from .db import check_db_health, scan_and_escalate_overdue_complaints, user_submission_lock
from .rag import KnowledgeBaseRAG

logger = logging.getLogger("resolveai.api")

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
    title="TechCare AI Agentic Support & RAG Service",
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
    confirm_recurrence: bool = False
    vision_context: dict[str, Any] | None = None


class IngestDocItem(BaseModel):
    doc_slug: str = Field(..., min_length=2, max_length=120)
    title: str = Field(..., min_length=3, max_length=200)
    appliance_type: str = Field(..., min_length=2, max_length=64)
    brand: str = "Generic"
    model: str = ""
    category: str = "troubleshooting"
    source_attribution: str = "TechCare AI Authorized Knowledge Base"
    content: str = Field(..., min_length=20)


class IngestRequest(BaseModel):
    documents: list[IngestDocItem]


class AskMessageItem(BaseModel):
    role: str = Field(..., min_length=1, max_length=32)
    content: str = Field(..., min_length=1, max_length=4000)


class AskAssistantRequest(BaseModel):
    user_id: int = Field(..., gt=0)
    question: str = Field(..., min_length=2, max_length=4000)
    conversation_history: list[AskMessageItem] = Field(default_factory=list)
    appliance_type: str = ""
    brand: str = ""
    vision_context: dict[str, Any] | None = None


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
        "confirm_recurrence": bool(payload.confirm_recurrence),
        "vision_context": payload.vision_context,
        "agent_trace": [],
    }

    try:
        with user_submission_lock(payload.user_id):
            result = workflow_app.invoke(initial_state)
    except DatabaseOperationError as exc:
        logger.exception("Database error in /ai/resolve-complaint for user_id=%s", payload.user_id)
        raise HTTPException(
            status_code=503,
            detail="Complaint database is temporarily unavailable. Please try again shortly.",
        ) from exc
    except Exception as exc:
        logger.exception("Unhandled error in /ai/resolve-complaint for user_id=%s", payload.user_id)
        raise HTTPException(
            status_code=500,
            detail="Unable to process complaint workflow right now. Please try again.",
        ) from exc

    ticket = _serialize_ticket(result.get("ticket") or {})

    return {
        "ticket": ticket,
        "ticketCode": result.get("ticket_code") or ticket.get("ticket_code"),
        "status": result.get("ticket_status") or ticket.get("status"),
        "escalationStatus": result.get("escalation_status") or ticket.get("escalation_status") or "none",
        "customerConfirmationStatus": result.get("customer_confirmation_status")
        or ticket.get("customer_confirmation_status")
        or "not_requested",
        "isRepeatComplaint": bool(result.get("is_repeat_complaint")),
        "historyRelationship": result.get("history_relationship") or "no_previous_complaint",
        "historyEvidence": result.get("history_evidence") or {},
        "matchedTicketCode": result.get("matched_ticket_code"),
        "matchedTicketStatus": result.get("matched_ticket_status"),
        "parentTicketCode": ticket.get("parent_ticket_code")
        or (
            result.get("matched_ticket_code")
            if result.get("history_relationship") == "repeated_after_resolution"
            else None
        ),
        "matchedPreviousDiagnosis": result.get("matched_previous_diagnosis"),
        "matchedPreviousSolution": result.get("matched_previous_solution"),
        "matchedTechnicianRemarks": result.get("matched_technician_remarks"),
        "matchedResolvedAt": result.get("matched_resolved_at"),
        "historyMissingDetails": result.get("history_missing_details") or [],
        "repeatCount": int(result.get("matched_repeat_count") or ticket.get("repeat_count") or 1),
        "parentTicketId": result.get("parent_ticket_id") or ticket.get("parent_ticket_id"),
        "recurrenceConfirmationNeeded": bool(result.get("recurrence_confirmation_needed")),
        "ticketAction": result.get("ticket_action"),
        "applianceType": result.get("normalized_appliance_type"),
        "brand": result.get("normalized_brand"),
        "model": result.get("normalized_model"),
        "complaintCategory": result.get("complaint_category"),
        "faultClassification": result.get("fault_classification"),
        "priority": result.get("urgency"),
        "severity": result.get("severity"),
        "safetyRisk": result.get("safety_risk"),
        "safetyWarnings": result.get("safety_warnings") or [],
        "extractedFacts": result.get("extracted_facts") or {},
        "aiAssumptions": result.get("ai_assumptions") or {},
        "missingInformation": result.get("missing_information") or [],
        "reportedSymptoms": result.get("reported_symptoms")
        or (result.get("extracted_facts") or {}).get("reported_symptoms")
        or [],
        "reportedFaultCategories": result.get("reported_fault_categories")
        or (result.get("extracted_facts") or {}).get("reported_fault_categories")
        or [],
        "clarificationNeeded": bool(result.get("clarification_needed")),
        "clarificationQuestions": result.get("clarification_questions")
        or (result.get("extracted_facts") or {}).get("clarification_questions")
        or [],
        "solutionText": result.get("solution_text") or "",
        "troubleshootingSteps": result.get("troubleshooting_steps") or [],
        "ragSources": result.get("rag_sources") or [],
        "rejectedMismatchedSources": result.get("rejected_mismatched_sources") or [],
        "compatibilitySummary": result.get("compatibility_summary") or "",
        "relevantFaultEvidence": result.get("relevant_fault_evidence") or [],
        "diagnosisConfidence": result.get("diagnosis_confidence") or "medium",
        "withheldReason": result.get("withheld_reason"),
        "llmAvailable": bool(result.get("llm_available", True)),
        "needsCustomerConfirmation": bool(result.get("ask_customer_confirmation")),
        "escalated": bool(result.get("escalated")),
        "escalationReason": result.get("escalation_reason"),
        "escalationEvidence": result.get("escalation_evidence") or [],
        "assignedQueue": result.get("assigned_queue") or ticket.get("assigned_queue"),
        "technicianAssignmentStatus": result.get("technician_assignment_status")
        or ticket.get("technician_assignment_status")
        or "unassigned",
        "requiredNextAction": result.get("required_next_action") or "",
        "customerNotificationStatus": result.get("customer_notification_status")
        or ticket.get("customer_notification_status")
        or "pending",
        "availableTechniciansCount": int(result.get("available_technicians_count") or 0),
        "followUpStatus": result.get("follow_up_status"),
        "agentTrace": result.get("agent_trace") or [],
    }


@app.post("/ai/ask")
def ask_assistant(payload: AskAssistantRequest):
    if rag_store is None:
        raise HTTPException(status_code=503, detail="AI assistant is still initializing.")
    try:
        return answer_conversational_query(
            user_id=payload.user_id,
            question=payload.question,
            conversation_history=[m.model_dump() for m in payload.conversation_history],
            appliance_type_hint=payload.appliance_type,
            brand_hint=payload.brand,
            vision_context=payload.vision_context,
            rag_store=rag_store,
        )
    except Exception as exc:
        logger.exception("Unhandled error in /ai/ask for user_id=%s", payload.user_id)
        raise HTTPException(
            status_code=500,
            detail="Unable to answer assistant query right now. Please try again.",
        ) from exc


@app.post("/ai/ingest")
def ingest_knowledge(payload: IngestRequest):
    if rag_store is None:
        raise HTTPException(status_code=503, detail="RAG store not initialized.")
    try:
        result = rag_store.ingest_documents([doc.model_dump() for doc in payload.documents])
        return result
    except Exception as exc:
        logger.exception("Knowledge ingestion error in /ai/ingest")
        raise HTTPException(
            status_code=500,
            detail="Unable to index knowledge documents right now.",
        ) from exc


@app.get("/ai/knowledge/search")
def search_knowledge(
    q: str,
    appliance_type: str = "",
    brand: str = "",
    model: str = "",
    top_k: int = 4,
):
    if rag_store is None:
        raise HTTPException(status_code=503, detail="RAG store not initialized.")
    return {
        "query": q,
        "results": rag_store.retrieve(
            q,
            appliance_type=appliance_type,
            brand=brand,
            model=model,
            top_k=top_k,
        ),
    }


@app.post("/ai/escalation-scan")
def run_escalation_scan():
    try:
        escalated = scan_and_escalate_overdue_complaints()
        return {
            "scanned": True,
            "escalatedCount": len(escalated),
            "escalatedTickets": escalated,
        }
    except Exception as exc:
        logger.exception("Overdue escalation scan failed in /ai/escalation-scan")
        raise HTTPException(
            status_code=503,
            detail="Unable to complete escalation scan due to a database error.",
        ) from exc
