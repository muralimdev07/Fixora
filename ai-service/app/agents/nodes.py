from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Any

from .. import db
from ..rag import KnowledgeBaseRAG
from .llm import call_gemini_json
from .state import ResolveAIState

APPLIANCE_ALIASES = {
    "washing machine": "washing_machine",
    "washer": "washing_machine",
    "laundry": "washing_machine",
    "washing_machine": "washing_machine",
    "refrigerator": "refrigerator",
    "fridge": "refrigerator",
    "freezer": "refrigerator",
    "air conditioner": "air_conditioner",
    "air_conditioner": "air_conditioner",
    "ac": "air_conditioner",
    "hvac": "air_conditioner",
    "split ac": "air_conditioner",
    "microwave": "microwave",
    "microwave oven": "microwave",
    "dishwasher": "dishwasher",
    "water purifier": "water_purifier",
    "water_purifier": "water_purifier",
    "ro purifier": "water_purifier",
    "ro": "water_purifier",
    "television": "television",
    "tv": "television",
    "smart tv": "television",
}

KNOWN_BRANDS = [
    "Samsung",
    "LG",
    "Whirlpool",
    "Bosch",
    "IFB",
    "Voltas",
    "Daikin",
    "Kent",
    "Aquaguard",
    "Haier",
    "Godrej",
    "Hitachi",
    "Panasonic",
    "Sony",
]

SAFETY_CRITICAL_REGEX = re.compile(
    r"\b(spark|sparks|sparking|smoke|smoking|burning\s+smell|burnt|fire|flame|melted|charred|"
    r"exposed\s+wire|frayed\s+cord|electric\s+shock|arcing|tripped\s+breaker|gas\s+leak|"
    r"refrigerant\s+leak|freon|chemical\s+smell)\b",
    re.IGNORECASE,
)

SAFETY_MODERATE_REGEX = re.compile(
    r"\b(water\s+leak|leaking|flooding|puddle|dripping|standing\s+water|wet\s+floor|"
    r"shattered|cracked\s+glass|broken\s+glass|e15|aquastop|overheating|very\s+hot)\b",
    re.IGNORECASE,
)

ERROR_CODE_REGEX = re.compile(
    r"\b(?:code|error|err)?\s*[:#-]?\s*(?:[efuc]\d{1,2}|4[ce]|5[ce]|ue|ub|dc|de|ie|oe|le|se|ch\d{2}|e-\d{2})\b",
    re.IGNORECASE,
)

CATEGORY_RULES: list[tuple[str, re.Pattern[str], str]] = [
    (
        "safety_electrical_hazard",
        re.compile(r"\b(spark|smoke|burn|shock|fire|wire|breaker|arcing|gas\s+leak)\b", re.I),
        "critical",
    ),
    (
        "water_leakage",
        re.compile(r"\b(leak|leaking|drip|dripping|puddle|flood|e15|gasket|door\s+seal)\b", re.I),
        "high",
    ),
    (
        "drainage_issue",
        re.compile(r"\b(drain|draining|not\s+draining|5c|5e|oe|e18|e24|f21|f02|clogged\s+filter)\b", re.I),
        "medium",
    ),
    (
        "water_supply_or_flow",
        re.compile(r"\b(4c|4e|ie|not\s+filling|low\s+flow|slow\s+flow|tank\s+not\s+filling|ro|tds)\b", re.I),
        "medium",
    ),
    (
        "cooling_or_frost_issue",
        re.compile(r"\b(not\s+cooling|warm|frost|ice|icing|freezer|ch05|compressor)\b", re.I),
        "high",
    ),
    (
        "heating_issue",
        re.compile(r"\b(not\s+heating|cold\s+food|won't\s+heat|magnetron|heating)\b", re.I),
        "high",
    ),
    (
        "noise_or_vibration",
        re.compile(r"\b(noise|noisy|loud|rattle|rattling|knocking|banging|vibrat|ue|ub|spin)\b", re.I),
        "medium",
    ),
    (
        "power_or_control_error",
        re.compile(r"\b(not\s+turning\s+on|not\s+starting|dead|power|display|keypad|se\b|dc|de)\b", re.I),
        "medium",
    ),
]


def _normalize_appliance(raw: str, text: str) -> str:
    candidate = (raw or "").strip().lower()
    if candidate in APPLIANCE_ALIASES:
        return APPLIANCE_ALIASES[candidate]
    lowered_text = (text or "").lower()
    for alias, canonical in APPLIANCE_ALIASES.items():
        if re.search(rf"\b{re.escape(alias)}\b", lowered_text):
            return canonical
    return candidate if candidate else "other_appliance"


def _detect_brand(raw_brand: str, text: str) -> str:
    cleaned = (raw_brand or "").strip()
    if cleaned and cleaned.lower() not in {"", "other", "unknown"}:
        return cleaned
    for brand in KNOWN_BRANDS:
        if re.search(rf"\b{re.escape(brand)}\b", text or "", re.IGNORECASE):
            return brand
    return cleaned or "Generic"


def _extract_error_codes(text: str, vision_context: dict[str, Any] | None) -> list[str]:
    found: list[str] = []
    combined = text or ""
    if vision_context:
        obs = vision_context.get("visible_observations") or []
        summary = vision_context.get("issueSummary") or vision_context.get("symptomSummary") or ""
        combined = f"{combined} {' '.join(obs)} {summary}"

    for match in ERROR_CODE_REGEX.findall(combined):
        cleaned = re.sub(r"^(?:code|error|err)\s*[:#-]?\s*", "", match, flags=re.I).strip().upper()
        if cleaned and cleaned not in found:
            found.append(cleaned)
    return found[:5]


def _build_issue_signature(
    category: str,
    error_codes: list[str],
    text: str,
) -> str:
    if error_codes:
        return f"{category}:code:{error_codes[0].lower()}"
    keywords = re.findall(r"[a-z0-9]{4,}", (text or "").lower())
    stop = {"that", "with", "this", "from", "have", "machine", "appliance", "problem", "issue", "please"}
    meaningful = [kw for kw in keywords if kw not in stop][:4]
    if meaningful:
        return f"{category}:{'_'.join(meaningful)}"
    return category


def _text_token_similarity(a: str, b: str) -> float:
    tokens_a = set(re.findall(r"[a-z0-9]{3,}", (a or "").lower()))
    tokens_b = set(re.findall(r"[a-z0-9]{3,}", (b or "").lower()))
    if not tokens_a or not tokens_b:
        return 0.0
    return len(tokens_a & tokens_b) / len(tokens_a | tokens_b)


def agent1_customer_understanding(state: ResolveAIState) -> dict[str, Any]:
    """Agent 1: Customer Understanding Agent."""
    text = (state.get("complaint_text") or "").strip()
    vision_context = state.get("vision_context") or None

    enriched_text = text
    if vision_context:
        vis_obs = vision_context.get("visible_observations") or []
        vis_faults = vision_context.get("possible_faults") or []
        if vis_obs or vis_faults:
            enriched_text = (
                f"{text}\nVisual findings (secondary check): "
                f"{'; '.join(str(x) for x in (vis_obs + vis_faults)[:5])}"
            ).strip()

    raw_appliance = state.get("appliance_type") or ""
    if not raw_appliance and vision_context:
        raw_appliance = str(vision_context.get("appliance_type") or "")

    appliance_type = _normalize_appliance(raw_appliance, enriched_text)
    brand = _detect_brand(state.get("brand") or "", enriched_text)
    model = (state.get("model") or "").strip()
    error_codes = _extract_error_codes(text, vision_context)

    # Deterministic safety & category baselines
    default_category = "general_troubleshooting"
    default_urgency = "medium"
    for cat_name, regex, cat_urgency in CATEGORY_RULES:
        if regex.search(enriched_text):
            default_category = cat_name
            default_urgency = cat_urgency
            break

    safety_warnings: list[str] = []
    safety_risk = "low"
    safety_emergency = False

    if SAFETY_CRITICAL_REGEX.search(enriched_text) or (
        vision_context and vision_context.get("safety_risk") in {"high", "critical"}
    ):
        safety_risk = "critical"
        safety_emergency = True
        default_urgency = "critical"
        safety_warnings.append(
            "Potential electrical, fire, microwave high-voltage, or refrigerant hazard detected. Disconnect power/gas safely at the wall switch or breaker and wait for a certified technician."
        )
    elif SAFETY_MODERATE_REGEX.search(enriched_text) or (
        vision_context and vision_context.get("safety_risk") == "moderate"
    ):
        safety_risk = "moderate"
        safety_warnings.append(
            "Turn off power and water supply valves before performing any external inspection near moisture or broken glass."
        )

    fallback_nlu = {
        "appliance_type": appliance_type,
        "brand": brand,
        "model": model,
        "complaint_category": default_category,
        "urgency": default_urgency,
        "issue_summary": (text[:180] or f"{brand} {appliance_type.replace('_', ' ')} support request"),
    }

    nlu_result = call_gemini_json(
        system_instruction=(
            "You are ResolveAI Agent 1 (Customer Understanding Agent) for the home appliances industry. "
            "Extract structured complaint metadata strictly from the user's input and optional visual summary. "
            "Return JSON with keys: appliance_type (one of washing_machine, refrigerator, air_conditioner, microwave, dishwasher, water_purifier, television, other_appliance), "
            "brand, model, complaint_category (concise snake_case), urgency (low|medium|high|critical), issue_summary (max 140 chars)."
        ),
        prompt=(
            f"Customer complaint text: {text}\n"
            f"User-selected appliance: {appliance_type}\n"
            f"User-provided brand: {brand}\n"
            f"User-provided model: {model}\n"
            f"Extracted error codes: {error_codes}\n"
            f"Secondary vision cues: {vision_context if vision_context else 'None'}"
        ),
        fallback=fallback_nlu,
    )

    final_appliance = _normalize_appliance(
        str(nlu_result.get("appliance_type") or appliance_type), enriched_text
    )
    if state.get("appliance_type") and state.get("appliance_type") != "other_appliance":
        # Preserve explicit user appliance selection when provided
        final_appliance = _normalize_appliance(str(state["appliance_type"]), enriched_text)

    final_brand = _detect_brand(str(nlu_result.get("brand") or brand), enriched_text)
    final_model = str(nlu_result.get("model") or model).strip()
    final_category = str(nlu_result.get("complaint_category") or default_category).strip().lower()
    final_urgency = str(nlu_result.get("urgency") or default_urgency).strip().lower()
    if final_urgency not in {"low", "medium", "high", "critical"}:
        final_urgency = default_urgency
    if safety_emergency:
        final_urgency = "critical"

    issue_summary = str(nlu_result.get("issue_summary") or fallback_nlu["issue_summary"]).strip()[:240]
    issue_signature = _build_issue_signature(final_category, error_codes, text)

    trace = list(state.get("agent_trace") or [])
    trace.append(
        {
            "agent": "Agent 1: Customer Understanding",
            "decision": f"category={final_category}, urgency={final_urgency}, safety={safety_risk}",
            "summary": (
                f"Identified {final_brand} {final_appliance.replace('_', ' ')} "
                f"({final_model or 'model unspecified'}) — {issue_summary}"
            ),
        }
    )

    return {
        "normalized_appliance_type": final_appliance,
        "normalized_brand": final_brand,
        "normalized_model": final_model,
        "complaint_category": final_category,
        "urgency": final_urgency,
        "safety_risk": safety_risk,
        "safety_warnings": safety_warnings,
        "safety_emergency": safety_emergency,
        "issue_summary": issue_summary,
        "issue_signature": issue_signature,
        "extracted_error_codes": error_codes,
        "agent_trace": trace,
    }


def agent2_previous_complaint_recognition(
    state: ResolveAIState,
    complaints_fetcher=db.fetch_customer_open_complaints,
) -> dict[str, Any]:
    """Agent 2: Previous Complaint Recognition Agent (deterministic MySQL history match)."""
    user_id = int(state["user_id"])
    requested_ticket_id = state.get("ticket_id")
    appliance_type = state.get("normalized_appliance_type", "other_appliance")
    issue_signature = state.get("issue_signature", "")
    category = state.get("complaint_category", "")
    complaint_text = state.get("complaint_text", "")
    error_codes = set(c.lower() for c in (state.get("extracted_error_codes") or []))

    try:
        previous = complaints_fetcher(user_id)
    except Exception:
        previous = []

    matched_ticket: dict[str, Any] | None = None

    # 1. Explicit follow-up inside an open/active ticket
    if requested_ticket_id:
        for row in previous:
            if int(row["id"]) == int(requested_ticket_id) and row.get("status") != "Resolved":
                matched_ticket = row
                break

    # 2. Automatic duplicate/repeat unresolved complaint recognition
    if matched_ticket is None:
        unresolved = [r for r in previous if r.get("status") != "Resolved"]
        for row in unresolved:
            if str(row.get("appliance_type", "")).lower() != appliance_type:
                continue

            row_sig = str(row.get("issue_signature") or "").lower()
            row_cat = str(row.get("complaint_category") or "").lower()
            row_text = f"{row.get('issue_summary', '')} {row.get('description', '')}"
            row_codes = {
                c.lower() for c in _extract_error_codes(row_text, None)
            }

            exact_signature_match = bool(issue_signature and row_sig == issue_signature.lower())
            code_match = bool(error_codes and row_codes and (error_codes & row_codes))
            same_cat_and_similar_text = (
                row_cat == category
                and _text_token_similarity(complaint_text, row_text) >= 0.22
            )

            if exact_signature_match or code_match or same_cat_and_similar_text:
                matched_ticket = row
                break

    trace = list(state.get("agent_trace") or [])
    if matched_ticket:
        repeat_count = int(matched_ticket.get("repeat_count") or 1) + 1
        trace.append(
            {
                "agent": "Agent 2: Previous Complaint Recognition",
                "decision": f"update_existing_ticket ({matched_ticket['ticket_code']}, repeat #{repeat_count})",
                "summary": (
                    f"Matched unresolved complaint {matched_ticket['ticket_code']} for the same "
                    f"{appliance_type.replace('_', ' ')} issue. Linking update instead of creating duplicate."
                ),
            }
        )
        return {
            "previous_complaints": previous,
            "is_repeat_complaint": True,
            "matched_ticket_id": int(matched_ticket["id"]),
            "matched_ticket_code": str(matched_ticket["ticket_code"]),
            "matched_repeat_count": repeat_count,
            "ticket_action": "update_existing_ticket",
            "agent_trace": trace,
        }

    trace.append(
        {
            "agent": "Agent 2: Previous Complaint Recognition",
            "decision": "create_new_ticket",
            "summary": (
                f"Checked {len(previous)} prior complaint(s) for customer #{user_id}; "
                "no matching unresolved ticket found. Creating new ticket."
            ),
        }
    )
    return {
        "previous_complaints": previous,
        "is_repeat_complaint": False,
        "matched_ticket_id": None,
        "matched_ticket_code": None,
        "matched_repeat_count": 1,
        "ticket_action": "create_new_ticket",
        "agent_trace": trace,
    }


def agent3_knowledge_retrieval_and_solution(
    state: ResolveAIState,
    rag_store: KnowledgeBaseRAG | None = None,
) -> dict[str, Any]:
    """Agent 3: Knowledge Retrieval & Solution Agent (ChromaDB + Gemini)."""
    appliance_type = state.get("normalized_appliance_type", "other_appliance")
    brand = state.get("normalized_brand", "Generic")
    model = state.get("normalized_model", "")
    complaint_text = state.get("complaint_text", "")
    safety_emergency = bool(state.get("safety_emergency"))
    safety_warnings = list(state.get("safety_warnings") or [])
    error_codes = state.get("extracted_error_codes") or []
    vision_context = state.get("vision_context") or None

    query = (
        f"{brand} {appliance_type.replace('_', ' ')} {model} "
        f"{' '.join(error_codes)} {complaint_text}"
    ).strip()

    rag = rag_store or KnowledgeBaseRAG()
    retrieved = rag.retrieve(query=query, appliance_type=appliance_type, brand=brand, top_k=4)

    relevant_docs = [doc for doc in retrieved if float(doc.get("relevanceScore") or 0) >= 0.18]
    rag_confident = len(relevant_docs) > 0

    trace = list(state.get("agent_trace") or [])

    if safety_emergency:
        solution_text = (
            "SAFETY PRIORITY — STOP USE IMMEDIATELY: Based on the reported safety indicators "
            "(such as electrical sparking, smoke, burning odor, gas/refrigerant leak, or high-voltage exposure), "
            "do not attempt DIY repair or restart the appliance. Switch off the appliance at the wall socket or MCB breaker "
            "only if safe to reach, keep clear of standing water, and allow a certified ResolveAI technician to inspect it."
        )
        trace.append(
            {
                "agent": "Agent 3: Knowledge Retrieval & Solution",
                "decision": "safety_halt_escalate",
                "summary": "Blocked DIY steps due to high/critical safety risk and flagged immediate technician escalation.",
            }
        )
        return {
            "rag_sources": relevant_docs[:3],
            "rag_confident": rag_confident,
            "solution_text": solution_text,
            "troubleshooting_steps": [
                "Safely disconnect power at the wall switch or circuit breaker.",
                "Do not open internal panels, electrical boards, or pressurized lines.",
                "Proceed with escalated technician inspection.",
            ],
            "ask_customer_confirmation": False,
            "unsupported_or_unsafe": True,
            "safety_warnings": safety_warnings,
            "agent_trace": trace,
        }

    if not rag_confident:
        solution_text = (
            f"I could not find verified product documentation matching your {brand} "
            f"{appliance_type.replace('_', ' ')} issue with enough certainty to recommend a DIY fix. "
            "To avoid guesswork or unsafe repairs, I have logged your complaint and escalated it for specialist review."
        )
        trace.append(
            {
                "agent": "Agent 3: Knowledge Retrieval & Solution",
                "decision": "insufficient_kb_escalate",
                "summary": "No sufficiently relevant manual/guide found in ChromaDB; declined to invent steps and flagged escalation.",
            }
        )
        return {
            "rag_sources": retrieved[:2],
            "rag_confident": False,
            "solution_text": solution_text,
            "troubleshooting_steps": [
                "Note the exact model/serial label inside the appliance door or back panel.",
                "Wait for technician or support specialist review on your escalated ticket.",
            ],
            "ask_customer_confirmation": False,
            "unsupported_or_unsafe": True,
            "safety_warnings": safety_warnings,
            "agent_trace": trace,
        }

    context_blocks = "\n\n".join(
        f"[Source {idx+1}: {doc['title']} ({doc['brand']} | {doc['category']})]\n{doc['snippet']}"
        for idx, doc in enumerate(relevant_docs)
    )

    fallback_steps = [
        line.strip("-• ").strip()
        for line in relevant_docs[0]["snippet"].splitlines()
        if len(line.strip()) > 18
    ][:4]
    if not fallback_steps:
        fallback_steps = [relevant_docs[0]["snippet"][:220]]

    fallback_solution = {
        "solution_text": (
            f"Based on {relevant_docs[0]['title']}, review these safe troubleshooting checks first. "
            "If the fault persists or repeats, confirm below so we can escalate to a certified technician."
        ),
        "troubleshooting_steps": fallback_steps,
        "extra_safety_warning": "",
        "requires_technician_escalation": bool(state.get("is_repeat_complaint")),
    }

    gemini_out = call_gemini_json(
        system_instruction=(
            "You are ResolveAI Agent 3 (Knowledge Retrieval & Solution Agent). "
            "Use ONLY the provided verified appliance documentation excerpts and reported symptoms/vision cues. "
            "NEVER invent error codes, specs, or DIY electrical/sealed-system disassembly instructions. "
            "NEVER claim hidden internal hardware failure is confirmed from an image alone. "
            "Return JSON with keys: solution_text (concise, helpful paragraph citing document guidance), "
            "troubleshooting_steps (array of 2-5 safe actionable customer checks), "
            "extra_safety_warning (string or empty), requires_technician_escalation (boolean)."
        ),
        prompt=(
            f"Appliance: {brand} {appliance_type} {model}\n"
            f"Complaint: {complaint_text}\n"
            f"Error codes: {error_codes}\n"
            f"Is repeat unresolved complaint: {bool(state.get('is_repeat_complaint'))}\n"
            f"Secondary image observations: {vision_context if vision_context else 'None'}\n\n"
            f"Verified Knowledge Base Context:\n{context_blocks}"
        ),
        fallback=fallback_solution,
    )

    extra_warn = str(gemini_out.get("extra_safety_warning") or "").strip()
    if extra_warn and extra_warn not in safety_warnings:
        safety_warnings.append(extra_warn)

    steps = gemini_out.get("troubleshooting_steps")
    if not isinstance(steps, list) or not steps:
        steps = fallback_steps
    steps = [str(s).strip() for s in steps if str(s).strip()][:5]

    solution_text = str(gemini_out.get("solution_text") or fallback_solution["solution_text"]).strip()
    requires_escalation = bool(gemini_out.get("requires_technician_escalation"))

    trace.append(
        {
            "agent": "Agent 3: Knowledge Retrieval & Solution",
            "decision": f"rag_grounded ({len(relevant_docs)} source(s))",
            "summary": (
                f"Retrieved {len(relevant_docs)} document chunk(s) from ChromaDB "
                f"(top: {relevant_docs[0]['title']}) and generated safe guidance."
            ),
        }
    )

    return {
        "rag_sources": relevant_docs,
        "rag_confident": True,
        "solution_text": solution_text,
        "troubleshooting_steps": steps,
        "ask_customer_confirmation": True,
        "unsupported_or_unsafe": requires_escalation,
        "safety_warnings": safety_warnings,
        "agent_trace": trace,
    }


def agent4_resolution_and_ticket_management(state: ResolveAIState) -> dict[str, Any]:
    """Agent 4: Resolution & Ticket Management Agent (MySQL ticket CRUD + audit trail)."""
    trace = list(state.get("agent_trace") or [])
    ticket_action = state.get("ticket_action", "create_new_ticket")
    matched_ticket_id = state.get("matched_ticket_id")
    repeat_count = int(state.get("matched_repeat_count") or 1)

    needs_confirmation = bool(state.get("ask_customer_confirmation"))
    initial_status = "In Progress" if needs_confirmation else "Open"
    if state.get("safety_emergency") or state.get("unsupported_or_unsafe"):
        initial_status = "Escalated"

    solution_text = state.get("solution_text") or ""
    steps = state.get("troubleshooting_steps") or []
    formatted_solution = solution_text
    if steps:
        formatted_solution = (
            f"{solution_text}\n\nRecommended Steps:\n"
            + "\n".join(f"{idx + 1}. {step}" for idx, step in enumerate(steps))
        )

    trace.append(
        {
            "agent": "Agent 4: Resolution & Ticket Management",
            "decision": f"{ticket_action} -> {initial_status}",
            "summary": (
                "Updating existing unresolved ticket and preserving confirmation requirement before Resolved."
                if ticket_action == "update_existing_ticket"
                else "Created new unique complaint ticket in MySQL; awaiting customer confirmation before marking Resolved."
            ),
        }
    )

    payload = {
        "user_id": state["user_id"],
        "appliance_type": state.get("normalized_appliance_type", "other_appliance"),
        "brand": state.get("normalized_brand", "Generic"),
        "model": state.get("normalized_model", ""),
        "complaint_category": state.get("complaint_category", "general_troubleshooting"),
        "issue_summary": state.get("issue_summary", "Appliance complaint"),
        "issue_signature": state.get("issue_signature", "general"),
        "description": state.get("complaint_text", ""),
        "priority": state.get("urgency", "medium"),
        "safety_risk": state.get("safety_risk", "low"),
        "status": initial_status,
        "repeat_count": repeat_count,
        "ai_solution_summary": formatted_solution,
        "rag_sources": state.get("rag_sources", []),
        "vision_analysis": state.get("vision_context"),
        "safety_warnings": state.get("safety_warnings", []),
        "agent_trace": trace,
        "needs_customer_confirmation": needs_confirmation,
        "escalated_reason": (
            "Safety hazard or unsupported issue flagged during triage"
            if initial_status == "Escalated"
            else None
        ),
        "escalated_at": (
            datetime.now(timezone.utc).replace(tzinfo=None)
            if initial_status == "Escalated"
            else None
        ),
    }

    if ticket_action == "update_existing_ticket" and matched_ticket_id:
        ticket = db.update_existing_ticket(int(matched_ticket_id), payload)
    else:
        ticket = db.create_complaint_ticket(payload)

    complaint_id = int(ticket["id"])
    db.add_complaint_message(
        complaint_id=complaint_id,
        sender_type="customer",
        message_text=state.get("complaint_text", ""),
        metadata={
            "appliance_type": payload["appliance_type"],
            "brand": payload["brand"],
            "model": payload["model"],
            "has_vision_context": bool(state.get("vision_context")),
        },
    )
    db.add_complaint_message(
        complaint_id=complaint_id,
        sender_type="ai_agent",
        agent_name="Agent 3 & 4 - Solution & Ticket Manager",
        message_text=formatted_solution,
        metadata={
            "rag_sources": state.get("rag_sources", []),
            "needs_customer_confirmation": needs_confirmation,
            "safety_warnings": state.get("safety_warnings", []),
        },
    )

    return {
        "ticket": ticket,
        "ticket_code": str(ticket.get("ticket_code") or ""),
        "ticket_status": str(ticket.get("status") or initial_status),
        "agent_trace": trace,
    }


def agent5_follow_up_and_escalation(state: ResolveAIState) -> dict[str, Any]:
    """Agent 5: Follow-up & Escalation Agent."""
    ticket = dict(state.get("ticket") or {})
    complaint_id = int(ticket.get("id") or 0)
    trace = list(state.get("agent_trace") or [])

    safety_risk = state.get("safety_risk", "low")
    repeat_count = int(state.get("matched_repeat_count") or ticket.get("repeat_count") or 1)
    unsupported = bool(state.get("unsupported_or_unsafe"))
    priority = state.get("urgency", "medium")

    booking = None
    if complaint_id > 0:
        try:
            booking = db.fetch_latest_booking_for_complaint(complaint_id)
        except Exception:
            booking = None

    booking_status = str(booking.get("status")) if booking else None

    escalation_reasons: list[str] = []
    if safety_risk in {"high", "critical"} or state.get("safety_emergency"):
        escalation_reasons.append(f"High/critical safety risk ({safety_risk})")
    if repeat_count >= 2:
        escalation_reasons.append(f"Repeated unresolved complaint (occurrence #{repeat_count})")
    if unsupported:
        escalation_reasons.append("Unsupported fault or insufficient knowledge-base evidence for safe DIY fix")
    if booking_status == "Rejected":
        escalation_reasons.append("Assigned technician rejected booking; requires admin re-routing")

    overdue_after = ticket.get("overdue_after")
    if isinstance(overdue_after, datetime):
        now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
        if overdue_after < now_naive and ticket.get("status") != "Resolved":
            escalation_reasons.append("Complaint SLA deadline exceeded")

    escalated = len(escalation_reasons) > 0
    escalation_reason = "; ".join(escalation_reasons) if escalated else None

    if escalated:
        follow_up_status = "escalated_to_admin_dashboard"
        trace.append(
            {
                "agent": "Agent 5: Follow-up & Escalation",
                "decision": "escalate_to_admin",
                "summary": f"Escalated ticket {state.get('ticket_code')}: {escalation_reason}",
            }
        )
        if complaint_id > 0:
            ticket = db.escalate_ticket(complaint_id, escalation_reason or "Escalated", trace)
            db.add_complaint_message(
                complaint_id=complaint_id,
                sender_type="ai_agent",
                agent_name="Agent 5 - Follow-up & Escalation",
                message_text=(
                    f"Ticket escalated to Admin Operations Dashboard. Reason: {escalation_reason}. "
                    "A support manager or qualified technician can review this case immediately."
                ),
                metadata={"escalation_reason": escalation_reason, "booking_status": booking_status},
            )
    else:
        follow_up_status = "awaiting_customer_confirmation"
        trace.append(
            {
                "agent": "Agent 5: Follow-up & Escalation",
                "decision": "awaiting_customer_confirmation",
                "summary": (
                    f"Priority={priority}, booking={booking_status or 'none'}. "
                    "No escalation trigger active; waiting for customer confirmation on suggested steps."
                ),
            }
        )

    return {
        "ticket": ticket,
        "ticket_status": str(ticket.get("status") or state.get("ticket_status") or "In Progress"),
        "escalated": escalated,
        "escalation_reason": escalation_reason,
        "booking_status": booking_status,
        "follow_up_status": follow_up_status,
        "agent_trace": trace,
    }
