from __future__ import annotations

import logging
import re
from typing import Any, Callable

from . import db
from .agents.nodes import (
    CATEGORY_RULES,
    SAFETY_CRITICAL_REGEX,
    SAFETY_MODERATE_REGEX,
    _detect_brand,
    _evaluate_doc_compatibility,
    _extract_error_codes,
    _invoke_llm_json,
    _normalize_appliance,
)
from .rag import KnowledgeBaseRAG

logger = logging.getLogger("resolveai.assistant")

OUT_OF_SCOPE_HINT = re.compile(
    r"\b(weather|capital\s+of|president|prime\s+minister|movie|cricket|football|recipe|cook\s+pasta|homework|poem|joke|python\s+code|javascript|stock\s+market|math\s+equation|translate)\b",
    re.I,
)
APPLIANCE_DOMAIN_HINT = re.compile(
    r"\b(appliance|wash(?:er|ing)|fridge|refrigerator|freezer|air\s*cond|ac\b|hvac|inverter|microwave|dishwasher|purifier|ro\b|tv\b|television|error\s*code|e\d{1,2}|f\d{2}|ch\d{2}|4[ce]|5[ce]|oe\b|ie\b|ue\b|drain|spin|cool(?:ing)?|frost|ice|leak|spark|smell|noise|vibrat|maintain|maintenance|clean|filter|complaint|ticket|status|warranty|technician|repair)\b",
    re.I,
)
TICKET_STATUS_INTENT_REGEX = re.compile(
    r"\b(my\s+(?:previous\s+)?complaint|complaint\s+status|ticket\s+status|my\s+tickets?|previous\s+ticket|check\s+status|track\s+(?:my\s+)?(?:complaint|ticket)|booking\s+status)\b",
    re.I,
)
MAINTENANCE_INTENT_REGEX = re.compile(
    r"\b(maintain|maintenance|care\s+tips?|clean(?:ing)?|descal|how\s+often|prevent|servicing|upkeep|longevity)\b",
    re.I,
)
COMPARISON_INFO_REGEX = re.compile(
    r"\b(difference\s+between|compare|vs\b|versus|what\s+is\s+(?:an?|the)\s+|how\s+does\s+.*\s+work|meaning\s+of|what\s+does\s+.*\s+mean|explain)\b",
    re.I,
)

APPLIANCE_SAFETY_HINTS: dict[str, str] = {
    "microwave": "Do not open the outer microwave cabinet or inspect internal wiring; high-voltage capacitors can retain lethal electrical charge even when unplugged.",
    "refrigerator": "Never use sharp knives or metal tools to chip ice inside the freezer—puncturing evaporator coils releases pressurized refrigerant.",
    "air_conditioner": "Switch off the AC at the wall breaker before rinsing accessible front mesh filters, and never tamper with copper refrigerant lines or outdoor high-voltage capacitors.",
    "washing_machine": "Disconnect mains power and close water inlet taps before checking the lower coin trap/drain filter, and keep standing water away from power cords.",
    "television": "Never remove the rear television cover due to high-voltage power supply capacitors and fragile display glass.",
    "dishwasher": "Shut off the circuit breaker and water inlet valve before clearing sump filters or if anti-flood protection activates.",
    "water_purifier": "Turn off both the purifier power switch and raw water valve before inspecting external push-fit tubes.",
}

_ASSISTANT_FILLER_TOKENS = {
    "the",
    "and",
    "for",
    "with",
    "that",
    "this",
    "from",
    "have",
    "has",
    "please",
    "help",
    "can",
    "could",
    "you",
    "tell",
    "what",
    "why",
    "how",
    "also",
    "again",
    "still",
    "previously",
    "asked",
    "check",
    "give",
    "need",
    "getting",
    "having",
    "facing",
    "issue",
    "problem",
}


def _extract_assistant_tokens(text: str) -> set[str]:
    return {
        tok
        for tok in re.findall(r"[a-z0-9]{3,}", (text or "").lower())
        if tok not in _ASSISTANT_FILLER_TOKENS
    }


def _extract_assistant_fault_markers(text: str) -> set[str]:
    markers: set[str] = set()
    lowered = (text or "").lower()
    if SAFETY_CRITICAL_REGEX.search(lowered):
        markers.add("safety_critical")
    if SAFETY_MODERATE_REGEX.search(lowered):
        markers.add("safety_moderate")
    for category_key, pattern, _keywords in CATEGORY_RULES:
        if pattern.search(lowered):
            markers.add(category_key)
    for code in _extract_error_codes(text, None):
        markers.add(f"code:{code.lower()}")
    return markers


def _build_question_signature(question: str, appliance_type: str, brand: str) -> str:
    tokens = sorted(_extract_assistant_tokens(question))
    norm_app = (appliance_type or "other_appliance").lower()
    norm_brand = (brand or "").strip().lower()
    core = "_".join(tokens[:10]) or "query"
    return f"{norm_app}:{norm_brand}:{core}"[:191]


def _find_matching_prior_interaction(
    *,
    clean_question: str,
    effective_appliance: str,
    effective_brand: str,
    error_codes: list[str],
    prior_interactions: list[dict[str, Any]],
) -> dict[str, Any] | None:
    if not prior_interactions:
        return None

    cur_tokens = _extract_assistant_tokens(clean_question)
    cur_markers = _extract_assistant_fault_markers(clean_question)
    cur_codes = {str(c).lower() for c in error_codes}
    cur_sig = _build_question_signature(clean_question, effective_appliance, effective_brand)

    best_match: dict[str, Any] | None = None
    best_score = 0.0

    for row in prior_interactions:
        row_intent = str(row.get("intent") or "")
        if row_intent in {"out_of_scope", "ticket_status"}:
            continue
        row_app = str(row.get("detected_appliance") or row.get("appliance_type") or "other_appliance").lower()
        row_brand = str(row.get("detected_brand") or row.get("brand") or "").strip().lower()
        row_q = str(row.get("question_text") or "").strip()
        if not row_q or not row.get("answer_text"):
            continue

        if (
            effective_appliance != "other_appliance"
            and row_app != "other_appliance"
            and effective_appliance != row_app
        ):
            continue
        if (
            effective_brand
            and row_brand
            and row_brand not in {"generic", "unspecified", "unknown"}
            and effective_brand.lower() != row_brand
        ):
            continue

        row_codes = {str(c).lower() for c in (row.get("error_codes") or _extract_error_codes(row_q, None))}
        if cur_codes and cur_codes != row_codes:
            continue

        row_tokens = _extract_assistant_tokens(row_q)
        row_markers = _extract_assistant_fault_markers(row_q)

        # If new fault categories or safety markers were added, process as a fresh updated query
        if cur_markers - row_markers:
            continue

        # Reject reuse if the user added substantial new symptoms/details beyond filler words
        added_tokens = cur_tokens - row_tokens
        if len(added_tokens) >= 2:
            continue

        if str(row.get("question_signature") or "") == cur_sig and not added_tokens:
            return row

        union = cur_tokens | row_tokens
        if not union:
            continue
        sim = len(cur_tokens & row_tokens) / len(union)
        if sim >= 0.72 and sim > best_score:
            best_score = sim
            best_match = row

    return best_match


def _infer_context_from_history(
    question: str,
    history: list[dict[str, str]],
) -> tuple[str, str, str]:
    """Carries over appliance/brand/topic only for the current user's session when follow-ups use pronouns."""
    q_norm_app = _normalize_appliance("", question)
    q_brand = _detect_brand("", question)
    q_codes = _extract_error_codes(question, None)

    has_follow_up_cue = bool(
        re.search(
            r"\b(it|its|that|this|those|them|same|above|previous|more|also|and\s+how|what\s+about|why\s+does|can\s+i)\b",
            question,
            re.I,
        )
    )
    resolved_app = q_norm_app if q_norm_app != "other_appliance" else ""
    resolved_brand = q_brand if q_brand not in {"Generic", ""} else ""
    prior_summary = ""

    if history:
        prior_user_text = " ".join(
            str(m.get("content") or "")
            for m in history[-6:]
            if str(m.get("role") or "").lower() == "user"
        )
        prior_text = " ".join(
            str(m.get("content") or "")
            for m in history[-6:]
            if str(m.get("role") or "").lower() in {"user", "assistant"}
        )
        if not resolved_app and (has_follow_up_cue or len(question.split()) <= 10):
            hist_app = _normalize_appliance("", prior_user_text)
            if hist_app == "other_appliance":
                hist_app = _normalize_appliance("", prior_text)
            if hist_app != "other_appliance":
                resolved_app = hist_app
        if not resolved_brand and (has_follow_up_cue or len(question.split()) <= 10):
            hist_brand = _detect_brand("", prior_user_text)
            if hist_brand not in {"Generic", ""}:
                resolved_brand = hist_brand
        if history:
            last_user = next(
                (str(m.get("content") or "") for m in reversed(history) if m.get("role") == "user"),
                "",
            )
            prior_summary = last_user[:160]

    _ = q_codes
    return (resolved_app or "other_appliance", resolved_brand, prior_summary)


def _classify_intent(
    question: str,
    appliance_type: str,
    history: list[dict[str, str]],
    vision_context: dict[str, Any] | None,
) -> str:
    if TICKET_STATUS_INTENT_REGEX.search(question):
        return "ticket_status"

    domain_present = bool(
        APPLIANCE_DOMAIN_HINT.search(question)
        or appliance_type != "other_appliance"
        or vision_context
        or any(APPLIANCE_DOMAIN_HINT.search(str(m.get("content") or "")) for m in history[-4:])
    )
    if OUT_OF_SCOPE_HINT.search(question) and not domain_present:
        return "out_of_scope"
    if not domain_present and len(question.split()) >= 2:
        # Check if clearly unrelated non-appliance chat
        if not re.search(r"\b(hello|hi|hey|help|what\s+can\s+you\s+do|inverter|error)\b", question, re.I):
            return "out_of_scope"

    if SAFETY_CRITICAL_REGEX.search(question):
        return "safety_critical"
    if _extract_error_codes(question, vision_context):
        return "error_code"
    if MAINTENANCE_INTENT_REGEX.search(question):
        return "maintenance"
    if COMPARISON_INFO_REGEX.search(question) and not re.search(
        r"\b(not\s+(?:cooling|heating|turning|starting|draining|spinning)|leaking|noise|vibrat|frost|ice|smell|spark)\b",
        question,
        re.I,
    ):
        return "general_info"
    if appliance_type != "other_appliance" or APPLIANCE_DOMAIN_HINT.search(question):
        return "troubleshooting"
    return "general_info"


def _build_deterministic_fallback(
    *,
    question: str,
    intent: str,
    appliance_type: str,
    brand: str,
    error_codes: list[str],
    safety_critical: bool,
    safety_moderate: bool,
    relevant_docs: list[dict[str, Any]],
    mismatched_brand_docs: list[dict[str, Any]],
    customer_tickets: list[dict[str, Any]],
    rag_unavailable: bool,
) -> dict[str, Any]:
    app_label = (
        appliance_type.replace("_", " ")
        if appliance_type != "other_appliance"
        else "home appliance"
    )
    brand_prefix = f"{brand} " if brand else ""
    safety_hint = APPLIANCE_SAFETY_HINTS.get(
        appliance_type,
        "Disconnect power at the wall socket before checking external cords, filters, or hoses, and never open sealed electrical panels.",
    )

    if intent == "out_of_scope":
        return {
            "answer": (
                "I'm the TechCare AI Assistant, designed specifically for home appliance troubleshooting, "
                "error codes, maintenance tips, safety advice, and checking your support tickets. "
                "Please ask me about an appliance like a washing machine, refrigerator, AC, microwave, dishwasher, water purifier, or television."
            ),
            "safety_warning": "",
            "follow_up_questions": [
                "Which home appliance are you asking about (for example: washer, fridge, AC, or microwave)?",
            ],
            "recommend_formal_complaint": False,
        }

    if intent == "ticket_status":
        if not customer_tickets:
            return {
                "answer": (
                    "You currently do not have any previous support complaints or tickets saved under your account. "
                    "You can submit an issue anytime using the Formal Complaint Form or directly from the History tab once created."
                ),
                "safety_warning": "",
                "follow_up_questions": [
                    "Would you like to troubleshoot an appliance issue here first or open the Formal Complaint Form?",
                ],
                "recommend_formal_complaint": False,
            }
        latest = customer_tickets[0]
        others = ", ".join(
            f"{t.get('ticket_code')} ({t.get('status')})" for t in customer_tickets[:4]
        )
        return {
            "answer": (
                f"To check your complaint status anytime, open the History tab in TechCare AI. "
                f"Your most recent ticket is {latest.get('ticket_code')} for your "
                f"{latest.get('brand') or ''} {str(latest.get('appliance_type') or '').replace('_', ' ')}, "
                f"currently marked '{latest.get('status')}' ({latest.get('issue_summary') or 'in review'}). "
                f"Recent tickets on your profile ({len(customer_tickets)} total): {others}."
            ),
            "safety_warning": "",
            "follow_up_questions": [
                f"Would you like more details or to send a follow-up update on {latest.get('ticket_code')}?",
            ],
            "recommend_formal_complaint": False,
        }

    if safety_critical:
        return {
            "answer": (
                f"Potential safety hazard detected with your {brand_prefix}{app_label}: "
                f"stop using the appliance immediately and switch off or unplug it at the wall outlet or breaker only if safe to reach. "
                f"{safety_hint} Because internal electrical faults cannot be confirmed safely from chat alone, arrange an inspection by a qualified technician."
            ),
            "safety_warning": f"SAFETY PRIORITY: Stop use immediately, disconnect mains power if safe, and never open internal enclosures. {safety_hint}",
            "follow_up_questions": [
                "Is any smoke, visible sparking, or a tripped circuit breaker present right now?",
                "When did the burning smell or power failure first start?",
            ],
            "recommend_formal_complaint": True,
        }

    doc_note = ""
    if relevant_docs:
        top = relevant_docs[0]
        snippet = str(top.get("snippet") or "").strip().replace("\n", " ")[:260]
        if top.get("citationScope") == "verified_brand_doc":
            doc_note = f" Verified manual guidance ({top.get('title')}): {snippet}"
        else:
            doc_note = f" Reference note from {top.get('brand')} guide ({top.get('title')}): {snippet}"
    elif rag_unavailable:
        doc_note = " (Note: verified manual lookup is temporarily offline, so only general safety guidance is shown.)"
    elif mismatched_brand_docs and brand:
        doc_note = f" (No exact {brand} manual was found in the library; sharing general safe checks rather than another brand's exact model instructions.)"

    if intent == "error_code":
        codes_str = ", ".join(error_codes)
        return {
            "answer": (
                f"Error code {codes_str} on a {brand_prefix}{app_label} can mean different checks depending on the exact manufacturer and model."
                + (
                    doc_note
                    if doc_note
                    else " For example, on split ACs E1 commonly indicates an indoor temperature sensor or communication issue, whereas on dishwashers/washers it can point to water supply/leak sensors."
                )
                + f" {safety_hint}"
            ),
            "safety_warning": safety_hint if safety_moderate else "",
            "follow_up_questions": [
                f"What brand and model is your {app_label}?",
                f"What symptoms happen alongside the {codes_str} code (e.g., not cooling, not draining, or stopping mid-cycle)?",
            ],
            "recommend_formal_complaint": False,
        }

    if intent == "maintenance":
        return {
            "answer": (
                f"Safe routine maintenance tips for your {brand_prefix}{app_label}: always disconnect power before external cleaning, keep vents/filters clear of lint or dust, wipe door seals dry, and avoid harsh tools or opening sealed panels."
                + doc_note
            ),
            "safety_warning": "",
            "follow_up_questions": [
                "Are you trying to prevent an odor, buildup, or reduced performance?",
            ],
            "recommend_formal_complaint": False,
        }

    if intent == "general_info":
        if "inverter" in question.lower():
            return {
                "answer": (
                    "An inverter AC varies its compressor speed continuously to maintain steady room temperature, "
                    "which usually reduces power spikes, noise, and energy use compared to a non-inverter AC whose compressor cycles fully ON and OFF."
                    + doc_note
                ),
                "safety_warning": "",
                "follow_up_questions": [
                    "Are you troubleshooting an existing AC or comparing models for a room size?",
                ],
                "recommend_formal_complaint": False,
            }
        return {
            "answer": (
                f"I can help explain {brand_prefix}{app_label} operation, common warning signs, safe external checks, and maintenance."
                + doc_note
            ),
            "safety_warning": "",
            "follow_up_questions": [
                "Could you share which specific symptom or component you want explained?",
            ],
            "recommend_formal_complaint": False,
        }

    # Troubleshooting default
    return {
        "answer": (
            f"For your {brand_prefix}{app_label}, start with safe external checks before assuming an internal component fault."
            + doc_note
            + f" {safety_hint}"
        ),
        "safety_warning": safety_hint if safety_moderate else "",
        "follow_up_questions": [
            f"What brand and model is your {app_label}?",
            "Does this happen continuously or only during a specific cycle or mode?",
        ],
        "recommend_formal_complaint": False,
    }


def answer_conversational_query(
    *,
    user_id: int,
    question: str,
    conversation_history: list[dict[str, str]] | None = None,
    appliance_type_hint: str = "",
    brand_hint: str = "",
    vision_context: dict[str, Any] | None = None,
    rag_store: KnowledgeBaseRAG | None = None,
    complaints_fetcher: Callable[[int], list[dict[str, Any]]] = db.fetch_customer_open_complaints,
    interactions_fetcher: Callable[[int], list[dict[str, Any]]] = db.fetch_customer_assistant_interactions,
    interaction_saver: Callable[..., int] = db.save_assistant_interaction,
) -> dict[str, Any]:
    """
    Conversational Ask AI pipeline — separate from formal 5-agent ticket creation.
    Understands intent, tracks session history, retrieves relevant RAG docs carefully,
    inspects this customer's real tickets only when relevant, and avoids canned escalation walls.
    """
    clean_question = (question or "").strip()
    history = list(conversation_history or [])

    inferred_app, inferred_brand, prior_summary = _infer_context_from_history(
        clean_question, history
    )
    effective_appliance = (
        _normalize_appliance(appliance_type_hint, clean_question)
        if appliance_type_hint and appliance_type_hint != "other_appliance"
        else inferred_app
    )
    if (
        effective_appliance == "other_appliance"
        and vision_context
        and str(vision_context.get("condition_classification") or "").lower() != "unrelated_image"
    ):
        vis_app = _normalize_appliance(str(vision_context.get("appliance_type") or ""), clean_question)
        if vis_app != "other_appliance":
            effective_appliance = vis_app

    effective_brand = _detect_brand(brand_hint, clean_question)
    if effective_brand in {"Generic", ""}:
        effective_brand = inferred_brand or ""

    error_codes = _extract_error_codes(clean_question, vision_context)
    intent = _classify_intent(clean_question, effective_appliance, history, vision_context)

    safety_critical = bool(SAFETY_CRITICAL_REGEX.search(clean_question))
    safety_moderate = bool(SAFETY_MODERATE_REGEX.search(clean_question))
    if vision_context and str(vision_context.get("condition_classification") or "").lower() != "unrelated_image":
        vis_safety = str(vision_context.get("safety_risk") or "").lower()
        if vis_safety in {"high", "critical"}:
            safety_critical = True
        elif vis_safety == "moderate":
            safety_moderate = True

    # Fetch ONLY this customer's real tickets when ticket-related
    customer_tickets: list[dict[str, Any]] = []
    ticket_fetch_error = False
    if intent == "ticket_status":
        try:
            customer_tickets = complaints_fetcher(int(user_id))
        except Exception:
            logger.exception("Ask AI failed reading customer tickets for user_id=%s", user_id)
            ticket_fetch_error = True

    # Check persistent Ask AI memory (scoped by user_id) for repeated identical/near-identical questions across sessions
    if intent not in {"out_of_scope", "ticket_status"} and not vision_context:
        try:
            prior_interactions = interactions_fetcher(int(user_id))
        except Exception:
            logger.debug("Ask AI history read skipped/unavailable for user_id=%s", user_id)
            prior_interactions = []

        matched_prior = _find_matching_prior_interaction(
            clean_question=clean_question,
            effective_appliance=effective_appliance,
            effective_brand=effective_brand,
            error_codes=error_codes,
            prior_interactions=prior_interactions,
        )
        if matched_prior is not None:
            prior_q = str(matched_prior.get("question_text") or "").strip()
            prior_answer = str(matched_prior.get("answer_text") or "").strip()
            prior_safety = str(matched_prior.get("safety_warning") or "").strip()
            if safety_critical and not prior_safety:
                prior_safety = APPLIANCE_SAFETY_HINTS.get(
                    effective_appliance,
                    "Please switch off power immediately and seek qualified inspection.",
                )
            return {
                "answer": (
                    f'From your previously asked question ("{prior_q[:120]}"):\n\n'
                    f"{prior_answer}\n\n"
                    "If you notice new symptoms, an error code, or want formal support, share the new details or submit a complaint ticket."
                ),
                "intent": str(matched_prior.get("intent") or intent),
                "detectedAppliance": str(
                    matched_prior.get("detected_appliance") or effective_appliance
                ),
                "detectedBrand": matched_prior.get("detected_brand") or effective_brand or None,
                "errorCodes": matched_prior.get("error_codes") or error_codes,
                "safetyWarning": prior_safety,
                "followUpQuestions": list(matched_prior.get("follow_up_questions") or [])[:2],
                "ragSources": list(matched_prior.get("rag_sources") or []),
                "groundedBy": "previous_customer_interaction",
                "recommendFormalComplaint": bool(
                    matched_prior.get("recommend_formal_complaint") or safety_critical
                ),
                "geminiAvailable": True,
                "ragAvailable": True,
                "previousAnswerReused": True,
                "reusedInteractionId": int(matched_prior.get("id") or 0) or None,
                "previousQuestion": prior_q,
            }

    # Retrieve ChromaDB docs ONLY for appliance-domain queries (not unrelated chat or ticket status)
    rag_unavailable = False
    relevant_docs: list[dict[str, Any]] = []
    mismatched_brand_docs: list[dict[str, Any]] = []

    if intent not in {"out_of_scope", "ticket_status"}:
        query_str = " ".join(
            part
            for part in [
                effective_brand,
                effective_appliance.replace("_", " ") if effective_appliance != "other_appliance" else "",
                " ".join(error_codes),
                clean_question,
                prior_summary if len(clean_question.split()) <= 8 else "",
            ]
            if part
        ).strip()
        try:
            rag = rag_store or KnowledgeBaseRAG()
            raw_docs = rag.retrieve(
                query=query_str,
                appliance_type=effective_appliance if effective_appliance != "other_appliance" else "",
                brand=effective_brand or "Generic",
                model="",
                top_k=4,
            )
            for doc in raw_docs:
                compat = _evaluate_doc_compatibility(
                    doc,
                    appliance_type=effective_appliance if effective_appliance != "other_appliance" else "other_appliance",
                    brand=effective_brand or "Generic",
                    model="",
                )
                doc_app = str(doc.get("applianceType") or "").lower()
                if effective_appliance != "other_appliance" and doc_app != effective_appliance and doc.get("category") != "warranty":
                    continue
                if effective_brand and compat.get("compatibility") == "brand_mismatch":
                    mismatched_brand_docs.append(doc)
                    continue
                if float(doc.get("relevanceScore") or 0) < 0.25:
                    continue
                citation_scope = (
                    "verified_brand_doc"
                    if effective_brand and compat.get("compatibility") in {"exact_match", "compatible_brand"}
                    else "reference_brand_doc"
                )
                relevant_docs.append({**doc, "citationScope": citation_scope})
            relevant_docs = relevant_docs[:3]
        except Exception as exc:
            rag_unavailable = True
            logger.exception("Ask AI ChromaDB retrieval error: %s", exc)

    fallback = _build_deterministic_fallback(
        question=clean_question,
        intent=intent,
        appliance_type=effective_appliance,
        brand=effective_brand,
        error_codes=error_codes,
        safety_critical=safety_critical,
        safety_moderate=safety_moderate,
        relevant_docs=relevant_docs,
        mismatched_brand_docs=mismatched_brand_docs,
        customer_tickets=customer_tickets,
        rag_unavailable=rag_unavailable,
    )

    if intent == "ticket_status" and ticket_fetch_error:
        return {
            "answer": "I could not verify your ticket history right now because the database is temporarily unavailable. Please open the History tab shortly to check your saved complaints.",
            "intent": intent,
            "detectedAppliance": effective_appliance,
            "detectedBrand": effective_brand or None,
            "errorCodes": error_codes,
            "safetyWarning": "",
            "followUpQuestions": [],
            "ragSources": [],
            "groundedBy": "database_unavailable",
            "recommendFormalComplaint": False,
            "geminiAvailable": False,
            "ragAvailable": not rag_unavailable,
        }

    # Skip LLM call for crisp out-of-scope or deterministic empty ticket checks? Still allow Gemini for conversational richness unless out_of_scope!
    if intent == "out_of_scope":
        return {
            "answer": fallback["answer"],
            "intent": intent,
            "detectedAppliance": "other_appliance",
            "detectedBrand": None,
            "errorCodes": [],
            "safetyWarning": "",
            "followUpQuestions": fallback["follow_up_questions"],
            "ragSources": [],
            "groundedBy": "scope_boundary",
            "recommendFormalComplaint": False,
            "geminiAvailable": True,
            "ragAvailable": True,
        }

    history_block = "\n".join(
        f"{str(m.get('role') or 'user').upper()}: {str(m.get('content') or '')[:350]}"
        for m in history[-6:]
    ) or "None"

    docs_block = "\n\n".join(
        f"[Doc {i+1} | scope={d['citationScope']} | brand={d.get('brand')} | title={d.get('title')}]\n{d.get('snippet')}"
        for i, d in enumerate(relevant_docs)
    ) or "No matching manual excerpt retrieved."

    tickets_block = (
        "\n".join(
            f"- {t.get('ticket_code')} | {t.get('brand') or ''} {t.get('appliance_type')} | status={t.get('status')} | issue={t.get('issue_summary')}"
            for t in customer_tickets[:5]
        )
        if intent == "ticket_status" and customer_tickets
        else ("No tickets found for this customer." if intent == "ticket_status" else "Not applicable.")
    )

    llm_out, llm_meta = _invoke_llm_json(
        system_instruction=(
            "You are TechCare AI Assistant, a helpful, cautious conversational assistant for home appliances "
            "(washing machines, refrigerators, air conditioners, microwaves, dishwashers, water purifiers, televisions). "
            "Answer the customer's ACTUAL question naturally and specifically according to their intent:\n"
            "- For safety hazards (burning smell, smoke, sparks, shock, gas/refrigerant leak, broken glass): immediately warn them to stop using and unplug/switch off power if safe, warn against opening internal enclosures (especially microwave high-voltage capacitors / TV HV boards / sealed refrigerant lines), ask 2 specific clarifying follow-up questions, and recommend qualified technician inspection.\n"
            "- NEVER confirm or invent hidden internal component failures without direct evidence; frame possible internal causes cautiously as possibilities.\n"
            "- NEVER claim a generic or other-brand excerpt is an exact manual for the user's unnamed/different brand; clearly separate verified brand documentation from general guidance.\n"
            "- NEVER invent previous complaints or ticket IDs—use ONLY the provided ticket records for this customer.\n"
            "- Keep answers clear, concise (3–6 sentences or crisp bullets), non-repetitive, and conversationally aware of prior turns.\n"
            "Return JSON with keys: answer (string), safety_warning (string, empty if none), "
            "follow_up_questions (array of 0-2 concise strings), recommend_formal_complaint (boolean)."
        ),
        prompt=(
            f"Intent detected: {intent}\n"
            f"Resolved appliance: {effective_appliance} | Brand: {effective_brand or 'Not specified'} | Error codes: {error_codes or 'None'}\n"
            f"Conversation history:\n{history_block}\n\n"
            f"Current user question: {clean_question}\n\n"
            f"Optional attached image check: {vision_context if vision_context else 'None'}\n"
            f"Customer's actual tickets (if ticket inquiry): {tickets_block}\n"
            f"Knowledge Base Excerpts:\n{docs_block}"
        ),
        fallback=fallback,
    )

    llm_ok = bool(llm_meta.get("gemini_available"))
    answer_text = str(llm_out.get("answer") or fallback["answer"]).strip()
    safety_warn = str(llm_out.get("safety_warning") or fallback["safety_warning"] or "").strip()
    if safety_critical and not safety_warn:
        safety_warn = fallback["safety_warning"]

    follow_ups = llm_out.get("follow_up_questions")
    if not isinstance(follow_ups, list):
        follow_ups = fallback["follow_up_questions"]
    follow_ups = [str(q).strip() for q in follow_ups if str(q).strip()][:2]

    recommend_complaint = bool(
        llm_out.get("recommend_formal_complaint")
        if "recommend_formal_complaint" in llm_out
        else fallback["recommend_formal_complaint"]
    )
    if safety_critical:
        recommend_complaint = True

    grounded_by = (
        "customer_tickets"
        if intent == "ticket_status"
        else "chromadb_and_gemini"
        if relevant_docs and llm_ok
        else "gemini_general_guidance"
        if llm_ok
        else "chromadb_fallback"
        if relevant_docs
        else "deterministic_safety_fallback"
    )

    rag_sources_out = [
        {
            "title": d.get("title"),
            "brand": d.get("brand"),
            "applianceType": d.get("applianceType"),
            "citationScope": d.get("citationScope"),
            "sourceAttribution": d.get("sourceAttribution"),
        }
        for d in relevant_docs
    ]

    try:
        interaction_saver(
            user_id=int(user_id),
            appliance_type=appliance_type_hint or effective_appliance,
            brand=effective_brand or brand_hint or "",
            question_text=clean_question,
            question_signature=_build_question_signature(
                clean_question, effective_appliance, effective_brand
            ),
            answer_text=answer_text,
            intent=intent,
            detected_appliance=effective_appliance,
            detected_brand=effective_brand or None,
            error_codes=error_codes,
            safety_warning=safety_warn,
            follow_up_questions=follow_ups,
            rag_sources=rag_sources_out,
            grounded_by=grounded_by,
            recommend_formal_complaint=recommend_complaint,
        )
    except Exception:
        logger.debug("Ask AI interaction persistence skipped/unavailable for user_id=%s", user_id)

    return {
        "answer": answer_text,
        "intent": intent,
        "detectedAppliance": effective_appliance,
        "detectedBrand": effective_brand or None,
        "errorCodes": error_codes,
        "safetyWarning": safety_warn,
        "followUpQuestions": follow_ups,
        "ragSources": rag_sources_out,
        "groundedBy": grounded_by,
        "recommendFormalComplaint": recommend_complaint,
        "geminiAvailable": llm_ok,
        "ragAvailable": not rag_unavailable,
        "previousAnswerReused": False,
        "reusedInteractionId": None,
        "previousQuestion": None,
    }
