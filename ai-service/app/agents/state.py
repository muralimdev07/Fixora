from __future__ import annotations

from typing import Any, Literal, TypedDict


class ResolveAIState(TypedDict, total=False):
    # Input payload from Node.js backend
    user_id: int
    customer_name: str
    appliance_type: str
    brand: str
    model: str
    complaint_text: str
    ticket_id: int | None
    vision_context: dict[str, Any] | None
    overdue_hours_threshold: int | None

    # Agent 1 outputs: Customer Understanding Agent
    normalized_appliance_type: str
    normalized_brand: str
    normalized_model: str
    issue_summary: str
    issue_signature: str
    complaint_category: str
    urgency: Literal["low", "medium", "high", "critical"]
    safety_risk: Literal["low", "moderate", "high", "critical"]
    safety_warnings: list[str]
    safety_emergency: bool
    extracted_error_codes: list[str]

    # Agent 2 outputs: Previous Complaint Recognition Agent
    previous_complaints: list[dict[str, Any]]
    is_repeat_complaint: bool
    matched_ticket_id: int | None
    matched_ticket_code: str | None
    matched_repeat_count: int
    ticket_action: Literal["create_new_ticket", "update_existing_ticket"]

    # Agent 3 outputs: Knowledge Retrieval & Solution Agent
    rag_sources: list[dict[str, Any]]
    rag_confident: bool
    solution_text: str
    troubleshooting_steps: list[str]
    ask_customer_confirmation: bool
    unsupported_or_unsafe: bool

    # Agent 4 outputs: Resolution & Ticket Management Agent
    ticket: dict[str, Any]
    ticket_code: str
    ticket_status: str

    # Agent 5 outputs: Follow-up & Escalation Agent
    escalated: bool
    escalation_reason: str | None
    booking_status: str | None
    follow_up_status: str

    # Shared LangGraph trace
    agent_trace: list[dict[str, Any]]
