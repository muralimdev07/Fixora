from __future__ import annotations

import operator
from typing import Annotated, Any, Literal, TypedDict


class ResolveAIState(TypedDict, total=False):
    # Input payload from Node.js backend
    user_id: int
    customer_name: str
    appliance_type: str
    brand: str
    model: str
    complaint_text: str
    ticket_id: int | None
    confirm_recurrence: bool
    vision_context: dict[str, Any] | None
    overdue_hours_threshold: int | None

    # Agent 1 outputs: Customer Understanding Agent
    normalized_appliance_type: str
    normalized_brand: str
    normalized_model: str
    issue_summary: str
    issue_signature: str
    complaint_category: str
    fault_classification: str
    urgency: Literal["low", "medium", "high", "critical"]
    severity: Literal["low", "moderate", "high", "critical"]
    safety_risk: Literal["low", "moderate", "high", "critical"]
    safety_warnings: list[str]
    safety_emergency: bool
    extracted_error_codes: list[str]
    reported_symptoms: list[str]
    reported_fault_categories: list[str]
    clarification_questions: list[str]
    extracted_facts: dict[str, Any]
    ai_assumptions: dict[str, Any]
    missing_information: list[str]
    understanding_confidence: Literal["low", "medium", "high"]
    agent1_llm_available: bool

    # Agent 2 outputs: Previous Complaint Recognition Agent
    previous_complaints: list[dict[str, Any]]
    history_relationship: Literal[
        "exact_duplicate",
        "similar_previous_complaint",
        "repeated_after_resolution",
        "uncertain_relationship",
        "unrelated_history",
        "no_previous_complaint",
    ]
    is_repeat_complaint: bool
    matched_ticket_id: int | None
    matched_ticket_code: str | None
    matched_ticket_status: str | None
    matched_previous_diagnosis: str | None
    matched_previous_solution: str | None
    matched_technician_remarks: str | None
    matched_resolved_at: str | None
    history_missing_details: list[str]
    parent_ticket_id: int | None
    matched_repeat_count: int
    similarity_score: float
    history_evidence: dict[str, Any]
    recurrence_confirmation_needed: bool
    ticket_action: Literal["create_new_ticket", "update_existing_ticket", "ask_recurrence_confirmation"]

    # Agent 3 outputs: Knowledge Retrieval & Solution Agent
    rag_sources: list[dict[str, Any]]
    rejected_mismatched_sources: list[dict[str, Any]]
    rag_confident: bool
    compatibility_summary: str
    relevant_fault_evidence: list[str]
    diagnosis_confidence: Literal["low", "medium", "high"]
    withheld_reason: str | None
    llm_available: bool
    solution_text: str
    troubleshooting_steps: list[str]
    ask_customer_confirmation: bool
    unsupported_or_unsafe: bool
    clarification_needed: bool

    # Agent 4 outputs: Resolution & Ticket Management Agent
    ticket: dict[str, Any]
    ticket_code: str
    ticket_status: str
    escalation_status: Literal["none", "escalated"]
    customer_confirmation_status: Literal["not_requested", "pending", "confirmed", "rejected"]

    # Agent 5 outputs: Follow-up & Escalation Agent
    escalated: bool
    escalation_reason: str | None
    escalation_evidence: list[str]
    assigned_queue: str
    technician_assignment_status: str
    required_next_action: str
    customer_notification_status: str
    available_technicians_count: int
    booking_status: str | None
    follow_up_status: str

    # Shared LangGraph trace (additive reducer preserves steps across nodes)
    agent_trace: Annotated[list[dict[str, Any]], operator.add]
