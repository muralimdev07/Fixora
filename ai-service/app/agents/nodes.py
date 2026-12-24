from __future__ import annotations

from datetime import datetime, timezone
import logging
import re
from typing import Any

from .. import db
from ..rag import KnowledgeBaseRAG
from .llm import call_gemini_json, call_gemini_json_detailed
from .state import ResolveAIState

logger = logging.getLogger("resolveai.agents")
_DEFAULT_CALL_GEMINI_JSON = call_gemini_json

MODEL_NUMBER_REGEX = re.compile(
    r"\b([A-Z]{1,4}[- ]?\d{2,5}[A-Z0-9-]{0,4})\b",
    re.IGNORECASE,
)

STOP_TOKENS = {
    "that",
    "with",
    "this",
    "from",
    "have",
    "machine",
    "appliance",
    "problem",
    "issue",
    "please",
    "after",
    "during",
    "unit",
    "not",
    "the",
    "and",
    "for",
    "washing",
    "washer",
    "refrigerator",
    "fridge",
    "freezer",
    "air",
    "conditioner",
    "microwave",
    "dishwasher",
    "purifier",
    "television",
    "brand",
    "unknown",
    "incomplete",
    "complaint",
    "working",
}

UNSPECIFIED_PLACEHOLDERS = {
    "",
    "other",
    "unknown",
    "generic",
    "generic unknown",
    "unspecified",
    "none",
    "n/a",
    "na",
    "incomplete",
    "not sure",
    "brand",
    "model",
    "complaint",
}

FAULT_DOC_KEYWORDS: dict[str, set[str]] = {
    "power_failure": {
        "not turning on",
        "won't turn on",
        "no power",
        "power failure",
        "power supply",
        "wall outlet",
        "wall socket",
        "power cord",
        "standby",
        "circuit breaker",
        "surge protector",
        "not starting",
    },
    "cooling_or_frost_issue": {
        "cooling",
        "not cooling",
        "warm",
        "thermostat",
        "frost",
        "ice",
        "defrost",
        "evaporator",
        "condenser",
        "compressor",
        "refrigerant",
        "gasket",
        "air vents",
    },
    "water_leakage": {
        "leak",
        "leakage",
        "leaking",
        "drip",
        "dripping",
        "gasket",
        "door boot",
        "drain trough",
        "drip pan",
        "e15",
        "o-ring",
        "hose",
    },
    "drainage_issue": {
        "drain",
        "draining",
        "5c",
        "5e",
        "oe",
        "e18",
        "e24",
        "f21",
        "f02",
        "filter",
        "pump",
        "sump",
        "standpipe",
    },
    "water_supply_or_flow": {
        "inlet",
        "4c",
        "4e",
        "ie",
        "flow",
        "membrane",
        "tds",
        "pre-filter",
        "water pressure",
        "supply",
    },
    "heating_issue": {
        "heat",
        "heating",
        "magnetron",
        "cold",
        "waveguide",
    },
    "noise_or_vibration": {
        "noise",
        "noisy",
        "knocking",
        "rattling",
        "vibrat",
        "level",
        "unbalanced",
        "ue",
        "ub",
        "bearings",
        "transit bolts",
        "humming",
    },
    "spin_or_motor_issue": {
        "spin",
        "spinning",
        "le",
        "motor",
        "belt",
        "drum",
        "overload",
    },
}

HUMAN_CATEGORY_LABELS: dict[str, str] = {
    "noise_or_vibration": "Unusual Noise or Vibration",
    "power_failure": "Appliance Not Turning On",
    "power_or_control_error": "Appliance Not Turning On",
    "water_leakage": "Water Leakage",
    "cooling_or_frost_issue": "Cooling Problem",
    "safety_electrical_hazard": "Electrical or Safety Concern",
    "drainage_issue": "Drainage Issue",
    "water_supply_or_flow": "Water Supply or Flow Issue",
    "heating_issue": "Heating Problem",
    "spin_or_motor_issue": "Spin or Motor Issue",
    "incomplete_information": "More Details Needed",
    "general_troubleshooting": "General Appliance Check",
}


def _humanize_category(category: str | None) -> str:
    cleaned = str(category or "general_troubleshooting").strip().lower()
    if cleaned in HUMAN_CATEGORY_LABELS:
        return HUMAN_CATEGORY_LABELS[cleaned]
    return cleaned.replace("_", " ").strip().title() or "General Appliance Check"


class DatabaseOperationError(RuntimeError):
    """Raised when a critical database read or transactional write fails."""


def _invoke_llm_json(
    prompt: str,
    system_instruction: str,
    fallback: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    Uses call_gemini_json_detailed when unpatched so we track live Gemini availability,
    while honoring any test monkeypatch on nodes.call_gemini_json.
    """
    if call_gemini_json is not _DEFAULT_CALL_GEMINI_JSON:
        res = call_gemini_json(
            prompt=prompt,
            system_instruction=system_instruction,
            fallback=fallback,
        )
        used_fallback = res is fallback
        return (
            res if isinstance(res, dict) else fallback,
            {
                "gemini_available": not used_fallback,
                "model_used": None if used_fallback else "mocked_or_configured",
                "attempts": 1,
                "fallback_used": used_fallback,
                "failure_reason": "Gemini unavailable (fallback used)" if used_fallback else None,
            },
        )
    return call_gemini_json_detailed(
        prompt=prompt,
        system_instruction=system_instruction,
        fallback=fallback,
    )


def _extract_model_hint(raw_model: str, text: str, brand: str) -> str:
    cleaned = (raw_model or "").strip()
    if cleaned and cleaned.lower() not in UNSPECIFIED_PLACEHOLDERS and not cleaned.lower().startswith("generic "):
        return cleaned
    for match in MODEL_NUMBER_REGEX.findall(text or ""):
        candidate = match.strip()
        if candidate.lower() == (brand or "").lower() or candidate.lower() in UNSPECIFIED_PLACEHOLDERS:
            continue
        if len(candidate) >= 4 and any(ch.isdigit() for ch in candidate):
            return candidate.upper()
    return ""


def _extract_reported_symptoms(text: str, vision_context: dict[str, Any] | None) -> list[str]:
    parts = [
        seg.strip(" .;\n\t")
        for seg in re.split(r"(?:\band\b|[,.;\n])+", text or "", flags=re.I)
        if len(seg.strip()) >= 4
    ]
    if vision_context:
        for obs in vision_context.get("visible_observations") or []:
            obs_clean = str(obs).strip()
            if obs_clean and obs_clean not in parts:
                parts.append(f"Visual: {obs_clean}")
    deduped: list[str] = []
    for item in parts:
        if item and item not in deduped:
            deduped.append(item)
        if len(deduped) >= 5:
            break
    return deduped


def _brand_tokens(brand_value: str) -> set[str]:
    return {
        part.strip().lower()
        for part in re.split(r"\s*[/,&]\s*", brand_value or "")
        if part.strip()
    }


def _evaluate_doc_compatibility(
    doc: dict[str, Any],
    appliance_type: str,
    brand: str,
    model: str,
) -> dict[str, Any]:
    """Deterministic brand/model/appliance compatibility verification for RAG chunks."""
    req_brand = (brand or "").strip().lower()
    req_model = (model or "").strip().lower()
    model_tokens = [tok for tok in re.findall(r"[a-z0-9]{2,}", req_model)]

    doc_brand_raw = str(doc.get("brand") or "Generic").strip()
    doc_brands = _brand_tokens(doc_brand_raw)
    doc_model_raw = str(doc.get("model") or "").strip()
    doc_title = str(doc.get("title") or "").strip()
    doc_snippet = str(doc.get("snippet") or "").strip()
    doc_appliance = _normalize_appliance(str(doc.get("applianceType") or "other_appliance"), "")
    req_appliance = _normalize_appliance(appliance_type or "other_appliance", "")
    doc_category = str(doc.get("category") or "troubleshooting").strip().lower()

    brand_unspecified = not req_brand or req_brand in {
        "other",
        "generic",
        "unspecified",
        "unknown",
    }
    doc_is_generic = not doc_brands or doc_brands <= {"generic", "universal"}
    brand_exact = bool(not brand_unspecified and req_brand in doc_brands)
    model_exact = bool(
        model_tokens
        and any(
            tok in doc_model_raw.lower()
            or tok in doc_title.lower()
            or tok in doc_snippet.lower()
            for tok in model_tokens
        )
    )
    appliance_exact = bool(
        not req_appliance
        or req_appliance == "other_appliance"
        or doc_appliance == req_appliance
    )

    if not appliance_exact and doc_category != "warranty":
        compatibility = "appliance_mismatch"
        brand_compatible = False
    elif doc_category == "warranty" and not brand_exact:
        compatibility = "generic_policy"
        brand_compatible = False
    elif brand_exact and model_exact:
        compatibility = "exact_match"
        brand_compatible = True
    elif brand_exact:
        compatibility = "compatible_brand"
        brand_compatible = True
    elif doc_is_generic and brand_unspecified:
        compatibility = "generic_compatible"
        brand_compatible = True
    elif doc_is_generic:
        compatibility = "generic_compatible"
        brand_compatible = True
    else:
        compatibility = "brand_mismatch"
        brand_compatible = False

    return {
        **doc,
        "compatibility": compatibility,
        "brandCompatible": brand_compatible,
        "modelMatch": model_exact,
    }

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
        re.compile(
            r"\b(spark|sparks|sparking|smoke|smoking|burning\s+smell|burning\s+odor|burnt|"
            r"shock|electric\s+shock|fire|flame|melted|charred|exposed\s+wire|frayed\s+cord|"
            r"arcing|tripped\s+breaker|gas\s+leak|refrigerant\s+leak|freon|chemical\s+smell)\b",
            re.I,
        ),
        "critical",
    ),
    (
        "power_failure",
        re.compile(
            r"\b(not\s+turning\s+on|won'?t\s+turn\s+on|doesn'?t\s+turn\s+on|does\s+not\s+turn\s+on|"
            r"not\s+powering\s+on|won'?t\s+power\s+on|no\s+power|power\s+failure|power\s+issue|"
            r"not\s+coming\s+on|not\s+switching\s+on|won'?t\s+switch\s+on|dead|not\s+starting|"
            r"no\s+display|display\s+off|power\s+led\s+off|standby\s+led\s+off)\b",
            re.I,
        ),
        "high",
    ),
    (
        "water_leakage",
        re.compile(r"\b(water\s+leak(?:age|ing)?|leak(?:ing|s)?|drip(?:ping)?|puddle|flood(?:ing)?|e15|door\s+seal\s+leak|gasket\s+leak)\b", re.I),
        "high",
    ),
    (
        "drainage_issue",
        re.compile(r"\b(not\s+draining|drain(?:age|ing)?|5c|5e|oe\b|e18|e24|f21|f02|clogged\s+filter)\b", re.I),
        "medium",
    ),
    (
        "water_supply_or_flow",
        re.compile(r"\b(4c|4e|ie\b|not\s+filling|low\s+flow|slow\s+flow|tank\s+not\s+filling|tds)\b", re.I),
        "medium",
    ),
    (
        "cooling_or_frost_issue",
        re.compile(r"\b(not\s+cooling|no\s+cooling|cooling\s+failure|poor\s+cooling|less\s+cooling|warm\s+compartment|feels?\s+warm|frost|excessive\s+ice|ice\s+buildup|icing|ch05)\b", re.I),
        "high",
    ),
    (
        "heating_issue",
        re.compile(r"\b(not\s+heating|cold\s+food|won'?t\s+heat|magnetron|heating)\b", re.I),
        "high",
    ),
    (
        "noise_or_vibration",
        re.compile(r"\b(unusual\s+noise|noisy|loud|noise|rattle|rattling|knocking|banging|vibrat(?:ing|ion)|humming|buzzing|grinding|screech|ue\b|ub\b)\b", re.I),
        "medium",
    ),
    (
        "spin_or_motor_issue",
        re.compile(r"\b(not\s+spinning|won'?t\s+spin|doesn'?t\s+spin|spin\s+properly|drum\s+not\s+spinning|motor\s+locked|le\b)\b", re.I),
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
    if candidate and candidate not in UNSPECIFIED_PLACEHOLDERS:
        return candidate
    return "other_appliance"


def _detect_brand(raw_brand: str, text: str) -> str:
    cleaned = (raw_brand or "").strip()
    if (
        cleaned
        and cleaned.lower() not in UNSPECIFIED_PLACEHOLDERS
        and not cleaned.lower().startswith("generic ")
    ):
        return cleaned
    for brand in KNOWN_BRANDS:
        if re.search(rf"\b{re.escape(brand)}\b", text or "", re.IGNORECASE):
            return brand
    return "Generic"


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
    tokens_a = {
        tok
        for tok in re.findall(r"[a-z0-9]{3,}", (a or "").lower())
        if tok not in STOP_TOKENS
    }
    tokens_b = {
        tok
        for tok in re.findall(r"[a-z0-9]{3,}", (b or "").lower())
        if tok not in STOP_TOKENS
    }
    if not tokens_a or not tokens_b:
        return 0.0
    return len(tokens_a & tokens_b) / len(tokens_a | tokens_b)


def agent1_customer_understanding(state: ResolveAIState) -> dict[str, Any]:
    """Agent 1: Customer Understanding Agent."""
    text = (state.get("complaint_text") or "").strip()
    vision_context = state.get("vision_context") or None

    vision_unrelated = bool(
        vision_context and str(vision_context.get("condition_classification") or "").lower() == "unrelated_image"
    )
    effective_vision = None if vision_unrelated else vision_context

    enriched_text = text
    if effective_vision:
        vis_obs = effective_vision.get("visible_observations") or []
        vis_faults = effective_vision.get("possible_faults") or []
        if vis_obs or vis_faults:
            enriched_text = (
                f"{text}\nVisual findings (secondary check): "
                f"{'; '.join(str(x) for x in (vis_obs + vis_faults)[:5])}"
            ).strip()

    raw_appliance = state.get("appliance_type") or ""
    if not raw_appliance and effective_vision:
        raw_appliance = str(effective_vision.get("appliance_type") or "")

    appliance_type = _normalize_appliance(raw_appliance, enriched_text)
    brand = _detect_brand(state.get("brand") or "", enriched_text)
    model = _extract_model_hint(state.get("model") or "", text, brand)
    error_codes = _extract_error_codes(text, effective_vision)
    reported_symptoms = _extract_reported_symptoms(text, effective_vision)

    # Deterministic safety & category baselines (extract ALL matched fault categories)
    matched_categories: list[str] = []
    default_urgency = "medium"
    for cat_name, regex, cat_urgency in CATEGORY_RULES:
        if regex.search(enriched_text):
            if cat_name not in matched_categories:
                matched_categories.append(cat_name)
            if len(matched_categories) == 1:
                default_urgency = cat_urgency
    default_category = (
        matched_categories[0]
        if matched_categories
        else "incomplete_information"
        if (brand in {"Generic", "Unspecified", ""} and len(re.findall(r"[a-z0-9]{3,}", text.lower())) < 6)
        else "general_troubleshooting"
    )

    safety_warnings: list[str] = []
    safety_risk = "low"
    severity = "low"
    safety_emergency = False

    vision_safety_raw = effective_vision.get("safety_risk") if effective_vision else None
    vision_safety_level = (
        str(vision_safety_raw.get("level") or "").lower()
        if isinstance(vision_safety_raw, dict)
        else str(vision_safety_raw or "").lower()
    )

    if SAFETY_CRITICAL_REGEX.search(enriched_text) or vision_safety_level in {"high", "critical"}:
        safety_risk = "critical"
        severity = "critical"
        safety_emergency = True
        default_urgency = "critical"
        safety_warnings.append(
            "Potential electrical, fire, microwave high-voltage, or refrigerant hazard detected. Disconnect power/gas safely at the wall switch or breaker and wait for a certified technician."
        )
    elif SAFETY_MODERATE_REGEX.search(enriched_text) or vision_safety_level == "moderate":
        safety_risk = "moderate"
        severity = "high"
        safety_warnings.append(
            "Turn off power and water supply valves before performing any external inspection near moisture or broken glass."
        )
    elif default_urgency == "high":
        severity = "high"
    elif len(reported_symptoms) > 0:
        severity = "moderate"

    fallback_nlu = {
        "appliance_type": appliance_type,
        "brand": brand,
        "model": model,
        "complaint_category": default_category,
        "urgency": default_urgency,
        "severity": severity,
        "issue_summary": (text[:180] or f"{brand} {appliance_type.replace('_', ' ')} support request"),
    }

    nlu_result, llm_meta = _invoke_llm_json(
        system_instruction=(
            "You are TechCare AI Agent 1 (Customer Understanding Agent) for the home appliances industry. "
            "Extract structured complaint metadata strictly from the user's input and optional visual summary. "
            "Return JSON with keys: appliance_type (one of washing_machine, refrigerator, air_conditioner, microwave, dishwasher, water_purifier, television, other_appliance), "
            "brand, model, complaint_category (concise snake_case), urgency (low|medium|high|critical), "
            "severity (low|moderate|high|critical), issue_summary (max 140 chars)."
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

    # Preserve explicit structured form inputs unconditionally; never downgrade to Generic/unknown
    explicit_form_app = (state.get("appliance_type") or "").strip().lower()
    if explicit_form_app and explicit_form_app not in UNSPECIFIED_PLACEHOLDERS and explicit_form_app != "other_appliance":
        final_appliance = _normalize_appliance(explicit_form_app, enriched_text)
    else:
        final_appliance = _normalize_appliance(
            str(nlu_result.get("appliance_type") or appliance_type), enriched_text
        )

    explicit_form_brand = (state.get("brand") or "").strip()
    if (
        explicit_form_brand
        and explicit_form_brand.lower() not in UNSPECIFIED_PLACEHOLDERS
        and not explicit_form_brand.lower().startswith("generic ")
    ):
        final_brand = explicit_form_brand
    else:
        raw_nlu_brand = str(nlu_result.get("brand") or "").strip()
        verified_nlu_brand = (
            raw_nlu_brand
            if raw_nlu_brand
            and raw_nlu_brand.lower() not in UNSPECIFIED_PLACEHOLDERS
            and not raw_nlu_brand.lower().startswith("generic ")
            and re.search(rf"\b{re.escape(raw_nlu_brand)}\b", text, re.I)
            else ""
        )
        final_brand = _detect_brand(verified_nlu_brand or brand, text)

    explicit_form_model = (state.get("model") or "").strip()
    if explicit_form_model and explicit_form_model.lower() not in UNSPECIFIED_PLACEHOLDERS:
        final_model = explicit_form_model
    else:
        raw_nlu_model = str(nlu_result.get("model") or "").strip()
        verified_nlu_model = (
            raw_nlu_model
            if raw_nlu_model
            and raw_nlu_model.lower() not in UNSPECIFIED_PLACEHOLDERS
            and raw_nlu_model.lower() in text.lower()
            else ""
        )
        final_model = _extract_model_hint(verified_nlu_model or model, text, final_brand)

    raw_nlu_category = str(nlu_result.get("complaint_category") or "").strip().lower()
    # Lock deterministic fault category when concrete fault phrases or missing-symptom flags exist; never let NLU guess an unreported fault
    if matched_categories:
        final_category = default_category
    elif default_category == "incomplete_information":
        final_category = "incomplete_information"
    else:
        final_category = raw_nlu_category or default_category
    final_urgency = str(nlu_result.get("urgency") or default_urgency).strip().lower()
    if final_urgency not in {"low", "medium", "high", "critical"}:
        final_urgency = default_urgency
    final_severity = str(nlu_result.get("severity") or severity).strip().lower()
    if final_severity not in {"low", "moderate", "high", "critical"}:
        final_severity = severity
    if safety_emergency:
        final_urgency = "critical"
        final_severity = "critical"

    issue_summary = str(nlu_result.get("issue_summary") or fallback_nlu["issue_summary"]).strip()[:240]
    issue_signature = _build_issue_signature(final_category, error_codes, text)

    missing_information: list[str] = []
    clarification_questions: list[str] = []
    if final_appliance == "other_appliance" and not re.search(
        r"\b(washer|washing|fridge|refrigerator|ac|air\s*cond|microwave|dishwasher|purifier|tv|television)\b",
        text,
        re.I,
    ):
        missing_information.append("Appliance type not clearly specified")
        clarification_questions.append(
            "Which home appliance is having the issue (e.g., washing machine, refrigerator, AC, microwave)?"
        )
    if final_brand in {"Generic", "Unspecified", ""}:
        missing_information.append("Appliance brand not specified")
        clarification_questions.append(
            "Which brand/manufacturer is your appliance (e.g., LG, Samsung, Whirlpool, Bosch)?"
        )
    if not final_model:
        missing_information.append("Exact appliance model number not provided")
        clarification_questions.append(
            "What is the exact model number printed on the inner door frame or rear sticker?"
        )
    if not matched_categories and not error_codes:
        missing_information.append("Specific fault symptom or behavior missing")
        clarification_questions.append(
            "What specific problem do you observe (e.g., won't turn on, not cooling, water leaking, unusual noise, burning smell, or an error code)?"
        )
    elif not error_codes and len(re.findall(r"[a-z0-9]{3,}", text.lower())) < 6:
        missing_information.append("Detailed symptom timeline or panel error code missing")
    if not vision_context:
        missing_information.append("No appliance photo attached")
    elif vision_unrelated:
        detected_vis = str(vision_context.get("appliance_type") or "unrelated object").replace("_", " ")
        missing_information.append(
            f"Attached photo did not match the selected appliance (detected: {detected_vis}); upload a clear photo of the actual appliance"
        )

    meaningful_fault_tokens = [
        tok for tok in re.findall(r"[a-z0-9]{3,}", text.lower()) if tok not in STOP_TOKENS
    ]
    is_incomplete_input = bool(
        not matched_categories
        and not error_codes
        and not effective_vision
        and len(meaningful_fault_tokens) < 4
    )
    extracted_facts = {
        "appliance_category": final_appliance,
        "brand": final_brand,
        "exact_model": final_model,
        "reported_symptoms": reported_symptoms,
        "reported_fault_categories": matched_categories,
        "clarification_questions": clarification_questions,
        "is_incomplete_input": is_incomplete_input,
        "error_codes": error_codes,
        "has_visual_attachment": bool(vision_context),
        "visual_mismatch": vision_unrelated,
    }
    ai_assumptions = {
        "fault_classification": final_category,
        "urgency": final_urgency,
        "severity": final_severity,
        "llm_nlu_used": bool(llm_meta.get("gemini_available")),
        "assumption_note": (
            "Fault classification and urgency are preliminary NLU inferences awaiting RAG/physical verification."
        ),
    }

    if (
        (not matched_categories and not error_codes and not effective_vision)
        or (
            not matched_categories
            and not error_codes
            and final_brand in {"Generic", ""}
            and len(meaningful_fault_tokens) < 3
        )
    ):
        understanding_confidence = "low"
    elif final_brand in {"Generic", ""} and not error_codes and len(meaningful_fault_tokens) < 3:
        understanding_confidence = "low"
    elif not final_model:
        understanding_confidence = "medium"
    else:
        understanding_confidence = "high"

    model_label = final_model or "model unspecified"
    human_category = _humanize_category(final_category)
    human_faults = ", ".join(_humanize_category(c) for c in (matched_categories or [final_category]))
    app_display = final_appliance.replace("_", " ").title()
    brand_display = "" if final_brand in {"Generic", "Unspecified", ""} else f"{final_brand} "

    step = {
        "agent": "Agent 1: Customer Understanding",
        "responsibility": "Extract verified facts separately from AI fault assumptions, urgency, severity, and missing details.",
        "status": "safety_flagged" if safety_emergency else ("completed" if llm_meta.get("gemini_available") else "fallback_mode"),
        "operation": (
            "Ran Gemini NLU + deterministic safety/error-code extraction"
            if llm_meta.get("gemini_available")
            else "Gemini unavailable; ran deterministic safety, brand/model, and symptom extraction"
        ),
        "evidence": (
            f"Brand={final_brand}, Model={model_label}, Category={final_appliance}, "
            f"Symptoms={reported_symptoms or 'none'}, FaultCategories={matched_categories or [final_category]}, "
            f"ErrorCodes={error_codes or 'none'}, Missing={len(missing_information)}"
        ),
        "decision": (
            f"fault={final_category} | all_faults={','.join(matched_categories) if matched_categories else final_category} "
            f"| urgency={final_urgency} | severity={final_severity} | confidence={understanding_confidence}"
        ),
        "explanation": (
            f"Identified {brand_display}{app_display} issue categorized as {human_category}."
        ),
        "output_to_next_agent": (
            f"Passed normalized entity ({final_brand} {final_appliance} {model_label}), "
            f"symptoms={len(reported_symptoms)}, faults={matched_categories or [final_category]}, "
            f"clarifications={len(clarification_questions)}, signature={issue_signature}, safety_emergency={safety_emergency} to Agent 2."
        ),
        "summary": (
            f"Identified {brand_display}{app_display} — {issue_summary}"
        ),
        "result": (
            f"{human_faults} • {final_urgency.title()} Priority"
        ),
    }

    return {
        "normalized_appliance_type": final_appliance,
        "normalized_brand": final_brand,
        "normalized_model": final_model,
        "complaint_category": final_category,
        "fault_classification": final_category,
        "urgency": final_urgency,
        "severity": final_severity,
        "safety_risk": safety_risk,
        "safety_warnings": safety_warnings,
        "safety_emergency": safety_emergency,
        "issue_summary": issue_summary,
        "issue_signature": issue_signature,
        "extracted_error_codes": error_codes,
        "reported_symptoms": reported_symptoms,
        "reported_fault_categories": matched_categories,
        "clarification_questions": clarification_questions,
        "extracted_facts": extracted_facts,
        "ai_assumptions": ai_assumptions,
        "missing_information": missing_information,
        "understanding_confidence": understanding_confidence,
        "agent1_llm_available": bool(llm_meta.get("gemini_available")),
        "agent_trace": [step],
    }


RECURRENCE_CUE_REGEX = re.compile(
    r"\b(again|still|persists?|returned|came\s+back|same\s+(?:issue|problem|fault)|recurr?ing|instead\s+of|now\s+show(?:s|ing)|after\s+fix|not\s+fixed|didn't\s+work|did\s+not\s+work)\b",
    re.I,
)


def agent2_previous_complaint_recognition(
    state: ResolveAIState,
    complaints_fetcher=db.fetch_customer_open_complaints,
) -> dict[str, Any]:
    """Agent 2: Previous Complaint Recognition Agent (brand/model/category/status/similarity/solution/remarks check)."""
    user_id = int(state["user_id"])
    requested_ticket_id = state.get("ticket_id")
    appliance_type = state.get("normalized_appliance_type", "other_appliance")
    brand = (state.get("normalized_brand") or "").strip().lower()
    model = (state.get("normalized_model") or "").strip().lower()
    issue_signature = (state.get("issue_signature") or "").lower()
    category = (state.get("complaint_category") or "").lower()
    reported_fault_categories = [
        str(c).lower()
        for c in (
            state.get("reported_fault_categories")
            or (state.get("extracted_facts") or {}).get("reported_fault_categories")
            or []
        )
    ]
    complaint_text = state.get("complaint_text", "")
    error_codes = {c.lower() for c in (state.get("extracted_error_codes") or [])}
    reported_symptoms = [
        str(s).lower()
        for s in (
            state.get("reported_symptoms")
            or (state.get("extracted_facts") or {}).get("reported_symptoms")
            or []
        )
        if str(s).strip()
    ]
    confirm_recurrence = bool(state.get("confirm_recurrence"))
    query_tokens = re.findall(r"[a-z0-9]{3,}", complaint_text.lower())
    meaningful_query_tokens = [tok for tok in query_tokens if tok not in STOP_TOKENS]
    has_recurrence_cue = bool(RECURRENCE_CUE_REGEX.search(complaint_text))
    brand_unspecified = not brand or brand in {"generic", "unspecified", "unknown", "other"}

    try:
        previous = complaints_fetcher(user_id)
    except Exception as exc:
        logger.exception(
            "Agent 2 failed to fetch complaint history from MySQL for user_id=%s",
            user_id,
        )
        raise DatabaseOperationError(
            "Unable to verify previous complaints from the database."
        ) from exc

    same_appliance_rows = [
        r for r in previous if str(r.get("appliance_type", "")).lower() == appliance_type
    ]
    distinct_prior_models = {
        str(r.get("model") or "").strip().lower()
        for r in same_appliance_rows
        if str(r.get("model") or "").strip()
    }
    distinct_prior_brands = {
        str(r.get("brand") or "").strip().lower()
        for r in same_appliance_rows
        if str(r.get("brand") or "").strip()
        and str(r.get("brand") or "").strip().lower() not in {"generic", "unspecified", "unknown", "other"}
    }

    matched_ticket: dict[str, Any] | None = None
    uncertain_candidate: dict[str, Any] | None = None
    history_relationship = "no_previous_complaint"
    best_similarity = 0.0
    comparison_notes: list[str] = []
    history_missing_details: list[str] = []

    if previous:
        history_relationship = "unrelated_history"

    # 1. Explicit follow-up inside an active ticket
    if requested_ticket_id:
        for row in previous:
            if int(row["id"]) == int(requested_ticket_id) and row.get("status") not in {"Resolved", "Closed"}:
                matched_ticket = row
                history_relationship = "exact_duplicate"
                best_similarity = 1.0
                comparison_notes.append(f"Explicit follow-up on open ticket {row.get('ticket_code')}")
                break

    # 2. Automatic duplicate / similar / repeated-after-resolution / uncertain comparison across MySQL history
    if matched_ticket is None:
        best_score = -1.0
        best_uncertain_score = -1.0

        for row in same_appliance_rows:
            row_brand = str(row.get("brand") or "").strip().lower()
            row_model = str(row.get("model") or "").strip().lower()
            row_sig = str(row.get("issue_signature") or "").lower()
            row_cat = str(row.get("complaint_category") or "").lower()
            row_status = str(row.get("status") or "Open")
            row_text = f"{row.get('issue_summary', '')} {row.get('description', '')}"
            row_codes = {c.lower() for c in _extract_error_codes(row_text, None)}

            brand_exact = bool(not brand_unspecified and row_brand and row_brand == brand)
            brand_compatible = (
                brand_exact
                or brand_unspecified
                or not row_brand
                or row_brand in {"generic", "unspecified", "unknown", "other"}
            )
            if not brand_compatible:
                continue

            model_same = bool(model and row_model and model == row_model)
            model_conflict = bool(model and row_model and model != row_model)
            if model_conflict:
                continue

            exact_sig = bool(issue_signature and row_sig == issue_signature)
            code_match = bool(error_codes and row_codes and (error_codes & row_codes))
            text_sim = _text_token_similarity(complaint_text, row_text)
            symptom_overlap = bool(
                reported_symptoms
                and any(
                    any(tok in row_text.lower() for tok in re.findall(r"[a-z0-9]{3,}", sym) if tok not in STOP_TOKENS)
                    for sym in reported_symptoms
                )
            )
            same_cat = bool(category and (row_cat == category or (row_cat and row_cat in reported_fault_categories)))
            both_concrete_diff_cat = bool(
                category
                and row_cat
                and category not in {"general_troubleshooting", "incomplete_information"}
                and row_cat not in {"general_troubleshooting", "incomplete_information"}
                and row_cat != category
                and row_cat not in reported_fault_categories
            )

            # Never confuse two distinct reported fault categories on the same appliance (e.g. cooling vs power failure)
            if both_concrete_diff_cat and not code_match and not exact_sig and not has_recurrence_cue:
                continue

            # Check whether identity/symptom evidence is ambiguous (Case D).
            # Do not treat a short repeated complaint as ambiguous when brand, category, or signature clearly match.
            identity_ambiguous = bool(
                (brand_unspecified and len(distinct_prior_brands) >= 1 and not code_match)
                or (not model and len(distinct_prior_models) >= 2 and not code_match)
                or (
                    brand_unspecified
                    and len(meaningful_query_tokens) < 3
                    and not error_codes
                    and not has_recurrence_cue
                    and not both_concrete_diff_cat
                )
            )
            plausible_overlap = bool(
                exact_sig or code_match or same_cat or symptom_overlap or has_recurrence_cue or text_sim >= 0.35
            )
            if identity_ambiguous and plausible_overlap:
                u_score = text_sim + (0.2 if same_cat else 0.0)
                if u_score > best_uncertain_score:
                    best_uncertain_score = u_score
                    uncertain_candidate = row
                continue

            confident_match = bool(
                exact_sig
                or code_match
                or (same_cat and (text_sim >= 0.20 or symptom_overlap))
                or (has_recurrence_cue and (same_cat or (brand_exact and model_same)))
                or text_sim >= 0.55
            )
            if not confident_match:
                continue

            score = (
                text_sim
                + (0.45 if exact_sig else 0.0)
                + (0.35 if code_match else 0.0)
                + (0.18 if model_same else 0.0)
                + (0.15 if has_recurrence_cue else 0.0)
                + (0.10 if brand_exact else 0.0)
            )
            if score > best_score:
                best_score = score
                best_similarity = round(
                    min(1.0, text_sim + (0.35 if exact_sig or code_match else (0.20 if has_recurrence_cue and same_cat else 0.0))),
                    2,
                )
                matched_ticket = row
                matched_reasons: list[str] = [
                    f"appliance={appliance_type}",
                    f"brand={row.get('brand') or brand}",
                ]
                if model_same:
                    matched_reasons.append(f"model={row.get('model')}")
                if code_match:
                    matched_reasons.append(f"codes={sorted(error_codes & row_codes)}")
                elif error_codes and row_codes and error_codes != row_codes:
                    matched_reasons.append(
                        f"error_code_changed={sorted(row_codes)}->{sorted(error_codes)}"
                    )
                elif exact_sig:
                    matched_reasons.append(f"signature={row_sig}")
                if row.get("technician_remarks"):
                    matched_reasons.append("has_technician_remarks=True")
                matched_reasons.append(f"text_similarity={text_sim:.2f}")
                matched_reasons.append(f"prior_status={row_status}")
                comparison_notes = matched_reasons

                if row_status in {"Resolved", "Closed"}:
                    history_relationship = "repeated_after_resolution"
                elif exact_sig or text_sim >= 0.65 or (code_match and text_sim >= 0.35):
                    history_relationship = "exact_duplicate"
                else:
                    history_relationship = "similar_previous_complaint"

    def _extract_prior_context(row: dict[str, Any] | None) -> tuple[str | None, str | None, str | None, str | None]:
        if not row:
            return None, None, None, None
        prev_diag = str(row.get("issue_summary") or "").strip() or None
        raw_sol = str(row.get("ai_solution_summary") or row.get("latest_ai_message") or "").strip()
        prev_sol = raw_sol if raw_sol else None
        raw_remarks = str(row.get("technician_remarks") or "").strip()
        prev_remarks = raw_remarks if raw_remarks else None
        resolved_val = row.get("resolved_at")
        prev_resolved = (
            resolved_val.isoformat()
            if hasattr(resolved_val, "isoformat")
            else (str(resolved_val) if resolved_val else None)
        )
        return prev_diag, prev_sol, prev_remarks, prev_resolved

    target_for_evidence = matched_ticket or (uncertain_candidate if matched_ticket is None else None)
    prev_diag, prev_sol, prev_remarks, prev_resolved = _extract_prior_context(target_for_evidence)

    if matched_ticket is None and uncertain_candidate is not None:
        history_relationship = "uncertain_relationship"
        cand_code = str(uncertain_candidate.get("ticket_code") or "")
        cand_status = str(uncertain_candidate.get("status") or "Open")
        if brand_unspecified and distinct_prior_brands:
            history_missing_details.append(
                f"Specify appliance brand to confirm whether this matches prior {cand_code}."
            )
        if not model and len(distinct_prior_models) >= 1:
            history_missing_details.append(
                f"Provide model number (prior models on record: {', '.join(sorted(distinct_prior_models))})."
            )
        if len(query_tokens) < 4:
            history_missing_details.append(
                f"Clarify symptoms/error code or state if this continues ticket {cand_code}."
            )
        comparison_notes = [
            f"candidate={cand_code} ({cand_status})",
            f"appliance={appliance_type}",
            "reason=missing_brand_model_or_symptom_specificity",
        ]

    history_evidence = {
        "history_records_checked": len(previous),
        "relationship": history_relationship,
        "matched_ticket_code": target_for_evidence.get("ticket_code") if target_for_evidence else None,
        "matched_ticket_status": target_for_evidence.get("status") if target_for_evidence else None,
        "previous_diagnosis": prev_diag,
        "has_recorded_previous_solution": bool(prev_sol),
        "has_technician_remarks": bool(prev_remarks),
        "similarity_score": best_similarity,
        "comparison_factors": comparison_notes,
        "missing_details": history_missing_details,
    }

    if matched_ticket and history_relationship in {"exact_duplicate", "similar_previous_complaint"}:
        repeat_count = int(matched_ticket.get("repeat_count") or 1) + 1
        matched_code = str(matched_ticket["ticket_code"])
        matched_status = str(matched_ticket.get("status") or "Open")
        step = {
            "agent": "Agent 2: Previous Complaint Recognition",
            "responsibility": "Compare against MySQL complaint history by customer, appliance, brand, model, category, symptoms, error codes, diagnosis, solution, remarks, and status.",
            "status": "matched_repeat",
            "operation": f"Compared against {len(previous)} customer record(s) in MySQL",
            "evidence": f"Matched active ticket {matched_code} ({matched_status}): {', '.join(comparison_notes)}",
            "decision": f"{history_relationship} -> update_existing_ticket (repeat #{repeat_count})",
            "explanation": (
                f"Identified {history_relationship.replace('_', ' ')} against existing active ticket {matched_code} ({matched_status}); "
                "this issue is already being handled and linked instead of creating a duplicate ticket."
            ),
            "output_to_next_agent": (
                f"Passed is_repeat_complaint=True, relationship={history_relationship}, "
                f"matched_ticket={matched_code}, has_prior_solution={bool(prev_sol)}, repeat_count={repeat_count} to Agent 3."
            ),
            "summary": f"Already being handled under {matched_code} ({matched_status}); avoided duplicate ticket.",
            "result": f"{matched_code} matched ({matched_status}) | Occurrence #{repeat_count}",
        }
        return {
            "previous_complaints": previous,
            "history_relationship": history_relationship,
            "is_repeat_complaint": True,
            "matched_ticket_id": int(matched_ticket["id"]),
            "matched_ticket_code": matched_code,
            "matched_ticket_status": matched_status,
            "matched_previous_diagnosis": prev_diag,
            "matched_previous_solution": prev_sol,
            "matched_technician_remarks": prev_remarks,
            "matched_resolved_at": prev_resolved,
            "history_missing_details": [],
            "parent_ticket_id": None,
            "matched_repeat_count": repeat_count,
            "similarity_score": best_similarity,
            "history_evidence": history_evidence,
            "recurrence_confirmation_needed": False,
            "ticket_action": "update_existing_ticket",
            "agent_trace": [step],
        }

    if matched_ticket and history_relationship == "repeated_after_resolution":
        repeat_count = int(matched_ticket.get("repeat_count") or 1) + 1
        prior_code = str(matched_ticket["ticket_code"])
        prior_status = str(matched_ticket.get("status") or "Resolved")

        if not confirm_recurrence:
            step = {
                "agent": "Agent 2: Previous Complaint Recognition",
                "responsibility": "Compare against MySQL complaint history by customer, appliance, brand, model, category, symptoms, error codes, diagnosis, solution, remarks, and status.",
                "status": "recurrence_confirmation_required",
                "operation": f"Compared against {len(previous)} customer record(s) in MySQL",
                "evidence": f"Matched prior resolved ticket {prior_code} ({prior_status}): {', '.join(comparison_notes)}",
                "decision": f"repeated_after_resolution -> ask_recurrence_confirmation (parent {prior_code}; no ticket created yet)",
                "explanation": (
                    f"Found previously {prior_status.lower()} ticket {prior_code} with a matching fault. "
                    "Asking customer whether the same problem has returned before creating a linked follow-up ticket."
                ),
                "output_to_next_agent": (
                    f"Passed recurrence_confirmation_needed=True, relationship=repeated_after_resolution, "
                    f"parent_ticket={prior_code}, has_prior_solution={bool(prev_sol)} to Agent 3."
                ),
                "summary": f"Matched prior {prior_status.lower()} ticket {prior_code}; asking customer to confirm recurrence.",
                "result": f"Prior {prior_status} ({prior_code}) • Confirm Recurrence",
            }
            return {
                "previous_complaints": previous,
                "history_relationship": history_relationship,
                "is_repeat_complaint": True,
                "matched_ticket_id": int(matched_ticket["id"]),
                "matched_ticket_code": prior_code,
                "matched_ticket_status": prior_status,
                "matched_previous_diagnosis": prev_diag,
                "matched_previous_solution": prev_sol,
                "matched_technician_remarks": prev_remarks,
                "matched_resolved_at": prev_resolved,
                "history_missing_details": [],
                "parent_ticket_id": int(matched_ticket["id"]),
                "matched_repeat_count": repeat_count,
                "similarity_score": best_similarity,
                "history_evidence": history_evidence,
                "recurrence_confirmation_needed": True,
                "ticket_action": "ask_recurrence_confirmation",
                "agent_trace": [step],
            }

        step = {
            "agent": "Agent 2: Previous Complaint Recognition",
            "responsibility": "Compare against MySQL complaint history by customer, appliance, brand, model, category, symptoms, error codes, diagnosis, solution, remarks, and status.",
            "status": "matched_after_resolution",
            "operation": f"Compared against {len(previous)} customer record(s) in MySQL",
            "evidence": f"Customer confirmed recurrence against prior resolved ticket {prior_code} ({prior_status}): {', '.join(comparison_notes)}",
            "decision": f"repeated_after_resolution -> create_new_ticket (linked parent {prior_code}, recurrence #{repeat_count})",
            "explanation": (
                f"Customer confirmed the same fault returned after prior ticket {prior_code} was marked {prior_status}; "
                "creating a new linked ticket referencing parent history and prior solution."
            ),
            "output_to_next_agent": (
                f"Passed is_repeat_complaint=True, relationship=repeated_after_resolution, "
                f"parent_ticket={prior_code}, has_prior_solution={bool(prev_sol)}, repeat_count={repeat_count} to Agent 3."
            ),
            "summary": f"Customer confirmed fault recurred after {prior_status.lower()} ticket {prior_code}; creating linked follow-up ticket.",
            "result": f"Recurred after {prior_code} | Occurrence #{repeat_count}",
        }
        return {
            "previous_complaints": previous,
            "history_relationship": history_relationship,
            "is_repeat_complaint": True,
            "matched_ticket_id": None,
            "matched_ticket_code": prior_code,
            "matched_ticket_status": prior_status,
            "matched_previous_diagnosis": prev_diag,
            "matched_previous_solution": prev_sol,
            "matched_technician_remarks": prev_remarks,
            "matched_resolved_at": prev_resolved,
            "history_missing_details": [],
            "parent_ticket_id": int(matched_ticket["id"]),
            "matched_repeat_count": repeat_count,
            "similarity_score": best_similarity,
            "history_evidence": history_evidence,
            "recurrence_confirmation_needed": False,
            "ticket_action": "create_new_ticket",
            "agent_trace": [step],
        }

    if history_relationship == "uncertain_relationship" and uncertain_candidate is not None:
        cand_code = str(uncertain_candidate.get("ticket_code") or "")
        cand_status = str(uncertain_candidate.get("status") or "Open")
        step = {
            "agent": "Agent 2: Previous Complaint Recognition",
            "responsibility": "Compare against MySQL complaint history by customer, appliance, brand, model, category, symptoms, error codes, diagnosis, solution, remarks, and status.",
            "status": "completed",
            "operation": f"Compared against {len(previous)} customer record(s) in MySQL",
            "evidence": f"Uncertain overlap with {cand_code} ({cand_status}): {', '.join(comparison_notes)}",
            "decision": "uncertain_relationship -> create_new_ticket (not merged; clarification requested)",
            "explanation": (
                f"Detected possible similarity with prior ticket {cand_code}, but missing brand, model, or symptom specificity "
                "prevents confirming a duplicate; creating a separate ticket and requesting clarification."
            ),
            "output_to_next_agent": (
                f"Passed is_repeat_complaint=False, relationship=uncertain_relationship, "
                f"candidate={cand_code}, missing={history_missing_details} to Agent 3."
            ),
            "summary": f"Uncertain overlap with {cand_code}; avoided unsafe merge and requested details.",
            "result": f"Uncertain match ({cand_code}) | Missing details flagged",
        }
        return {
            "previous_complaints": previous,
            "history_relationship": "uncertain_relationship",
            "is_repeat_complaint": False,
            "matched_ticket_id": None,
            "matched_ticket_code": cand_code,
            "matched_ticket_status": cand_status,
            "matched_previous_diagnosis": prev_diag,
            "matched_previous_solution": prev_sol,
            "matched_technician_remarks": prev_remarks,
            "matched_resolved_at": prev_resolved,
            "history_missing_details": history_missing_details,
            "parent_ticket_id": None,
            "matched_repeat_count": 1,
            "similarity_score": best_similarity,
            "history_evidence": history_evidence,
            "ticket_action": "create_new_ticket",
            "agent_trace": [step],
        }

    app_human = appliance_type.replace("_", " ").title()
    evidence_text = (
        f"Inspected {len(previous)} prior ticket(s) across brand/model/category/description; 0 matched current {appliance_type} fault."
        if previous
        else "Customer has 0 prior complaints in MySQL."
    )
    customer_summary_text = (
        f"Checked {len(previous)} previous ticket(s); no active match for this {app_human} issue."
        if previous
        else "No previous complaints found on your account."
    )
    step = {
        "agent": "Agent 2: Previous Complaint Recognition",
        "responsibility": "Compare against MySQL complaint history by customer, appliance, brand, model, category, symptoms, error codes, diagnosis, solution, remarks, and status.",
        "status": "completed",
        "operation": f"Queried customer #{user_id} MySQL complaint history ({len(previous)} row(s))",
        "evidence": evidence_text,
        "decision": f"{history_relationship} -> create_new_ticket",
        "explanation": (
            "Existing historical tickets concern different appliances or unrelated faults; safe to create a new ticket."
            if previous
            else "First complaint on record for this customer; creating a new ticket."
        ),
        "output_to_next_agent": f"Passed is_repeat_complaint=False, relationship={history_relationship} to Agent 3.",
        "summary": customer_summary_text,
        "result": f"{len(previous)} Prior Checked • {'New Issue' if not previous else history_relationship.replace('_', ' ').title()}",
    }
    return {
        "previous_complaints": previous,
        "history_relationship": history_relationship,
        "is_repeat_complaint": False,
        "matched_ticket_id": None,
        "matched_ticket_code": None,
        "matched_ticket_status": None,
        "matched_previous_diagnosis": None,
        "matched_previous_solution": None,
        "matched_technician_remarks": None,
        "matched_resolved_at": None,
        "history_missing_details": [],
        "parent_ticket_id": None,
        "matched_repeat_count": 1,
        "similarity_score": 0.0,
        "history_evidence": history_evidence,
        "ticket_action": "create_new_ticket",
        "agent_trace": [step],
    }


def _build_duplicate_notice(state: ResolveAIState) -> str:
    matched_code = str(state.get("matched_ticket_code") or "").strip()
    if not matched_code:
        return ""
    matched_status = str(state.get("matched_ticket_status") or "Open").strip()
    issue_desc = str(
        state.get("matched_previous_diagnosis")
        or state.get("issue_summary")
        or "this issue"
    ).strip().rstrip(".")
    brand_clean = str(state.get("normalized_brand") or "").strip()
    app_clean = str(state.get("normalized_appliance_type") or "other_appliance").replace("_", " ")
    brand_app = (
        f"{brand_clean} {app_clean}".strip()
        if brand_clean and brand_clean.lower() not in UNSPECIFIED_PLACEHOLDERS
        else app_clean
    )
    prev_update_raw = str(
        state.get("matched_previous_solution")
        or state.get("matched_technician_remarks")
        or f"Ticket is currently {matched_status} and under specialist review"
    ).strip()
    prev_update = prev_update_raw[:280].rstrip(".")
    return (
        f"We found that you previously reported {issue_desc} in your {brand_app}. "
        f"Your complaint is already registered under ticket {matched_code} (Status: {matched_status}). "
        f"Here is the previous update: {prev_update}. No new ticket has been created."
    )


def agent3_knowledge_retrieval_and_solution(
    state: ResolveAIState,
    rag_store: KnowledgeBaseRAG | None = None,
) -> dict[str, Any]:
    """Agent 3: Knowledge Retrieval & Solution Agent (strict brand/model/fault relevance + grounded Gemini)."""
    appliance_type = state.get("normalized_appliance_type", "other_appliance")
    brand = state.get("normalized_brand", "Generic")
    model = state.get("normalized_model", "")
    complaint_text = state.get("complaint_text", "")
    safety_emergency = bool(state.get("safety_emergency"))
    safety_warnings = list(state.get("safety_warnings") or [])
    error_codes = state.get("extracted_error_codes") or []
    vision_context = state.get("vision_context") or None
    understanding_confidence = state.get("understanding_confidence", "medium")
    agent1_llm_ok = bool(state.get("agent1_llm_available", True))
    complaint_category = (state.get("complaint_category") or "").strip().lower()
    extracted_facts = state.get("extracted_facts") or {}
    reported_symptoms = list(
        state.get("reported_symptoms")
        or extracted_facts.get("reported_symptoms")
        or []
    )
    matched_categories = list(
        state.get("reported_fault_categories")
        or extracted_facts.get("reported_fault_categories")
        or []
    )
    clarification_questions = list(
        state.get("clarification_questions")
        or extracted_facts.get("clarification_questions")
        or []
    )

    if state.get("ticket_action") == "ask_recurrence_confirmation":
        prior_code = str(state.get("matched_ticket_code") or "your previous ticket")
        prior_diag = str(state.get("matched_previous_diagnosis") or state.get("issue_summary") or "this issue")
        prior_sol = str(state.get("matched_previous_solution") or "").strip()
        prior_remarks = str(state.get("matched_technician_remarks") or "").strip()
        prior_summary = prior_sol or prior_remarks or "Marked resolved previously."
        app_human = appliance_type.replace("_", " ")
        brand_prefix = f"{brand} " if brand and brand.lower() not in UNSPECIFIED_PLACEHOLDERS else ""
        safety_prefix = (
            "SAFETY ALERT: Safety concern noticed—disconnect power safely before anything else. "
            if safety_emergency
            else ""
        )
        solution_text = (
            f"{safety_prefix}We found a previously resolved ticket ({prior_code}) for your {brand_prefix}{app_human} "
            f'("{prior_diag}"). Previous resolution: {prior_summary[:260]}. '
            "Has the same problem returned? Confirm recurrence to open a linked follow-up ticket, "
            "or clarify if you are reporting a different issue."
        )
        step = {
            "agent": "Agent 3: Knowledge Retrieval & Solution",
            "responsibility": "Verify exact appliance, brand, model, and fault documentation before suggesting repair steps.",
            "status": "awaiting_recurrence_confirmation",
            "operation": f"Preserved prior resolution from {prior_code} while asking customer to confirm recurrence",
            "evidence": f"Prior resolved ticket {prior_code}; confirm_recurrence=False",
            "decision": "ask_recurrence_confirmation -> pause_before_new_ticket",
            "explanation": f"Waiting for customer confirmation on whether the resolved issue from {prior_code} has returned.",
            "output_to_next_agent": f"Passed recurrence confirmation prompt referencing parent ticket {prior_code} to Agent 4.",
            "summary": f"Showed previous resolution from {prior_code} and asked if the issue returned.",
            "result": f"Confirm Recurrence ({prior_code})",
        }
        return {
            "rag_sources": [],
            "rejected_mismatched_sources": [],
            "rag_confident": False,
            "compatibility_summary": f"Prior resolved ticket {prior_code} matched; awaiting customer recurrence confirmation",
            "relevant_fault_evidence": [],
            "diagnosis_confidence": "medium",
            "withheld_reason": None,
            "llm_available": agent1_llm_ok,
            "solution_text": solution_text,
            "troubleshooting_steps": [
                f"Confirm whether the same issue from resolved ticket {prior_code} has returned.",
                "If yes, confirm recurrence to create a linked follow-up ticket.",
            ],
            "ask_customer_confirmation": False,
            "unsupported_or_unsafe": False,
            "clarification_needed": False,
            "safety_warnings": safety_warnings,
            "agent_trace": [step],
        }

    duplicate_notice = (
        _build_duplicate_notice(state)
        if state.get("ticket_action") == "update_existing_ticket"
        else ""
    )

    if safety_emergency:
        withheld_reason = (
            "Safety hazard detected (electrical, fire, high-voltage, or refrigerant risk); "
            "DIY troubleshooting withheld to prevent injury."
        )
        solution_text = (
            "SAFETY PRIORITY — STOP USE IMMEDIATELY: Based on the reported safety indicators "
            "(such as electrical sparking, smoke, burning odor, gas/refrigerant leak, or high-voltage exposure), "
            "do not attempt DIY repair or restart the appliance. Switch off the appliance at the wall socket or MCB breaker "
            "only if safe to reach, keep clear of standing water, and allow a certified TechCare AI technician to inspect it."
        )
        if duplicate_notice:
            solution_text = f"{solution_text}\n\n{duplicate_notice}"
        step = {
            "agent": "Agent 3: Knowledge Retrieval & Solution",
            "responsibility": "Retrieve brand/model-verified repair knowledge from ChromaDB and generate safe grounded guidance.",
            "status": "safety_escalated",
            "operation": "Enforced mandatory safety containment before suggesting any repair steps",
            "evidence": f"Safety risk={state.get('safety_risk')}; Brand={brand}, Appliance={appliance_type}",
            "decision": "withhold_diy_safety_escalation",
            "explanation": withheld_reason,
            "output_to_next_agent": "Passed unsupported_or_unsafe=True, clarification_needed=False, diagnosis_confidence=high (safety trigger), ask_customer_confirmation=False to Agent 4.",
            "summary": "Withheld DIY steps due to high/critical safety hazard and directed power isolation.",
            "result": "Safety hazard -> DIY withheld | Escalate immediately",
        }
        return {
            "rag_sources": [],
            "rejected_mismatched_sources": [],
            "rag_confident": False,
            "compatibility_summary": "Safety containment active — DIY repair guidance withheld",
            "relevant_fault_evidence": [],
            "diagnosis_confidence": "high",
            "withheld_reason": withheld_reason,
            "llm_available": agent1_llm_ok,
            "solution_text": solution_text,
            "troubleshooting_steps": [
                "Safely disconnect power at the wall switch or circuit breaker.",
                "Do not open internal panels, electrical boards, or pressurized lines.",
                "Wait for certified technician inspection.",
            ],
            "ask_customer_confirmation": False,
            "unsupported_or_unsafe": True,
            "clarification_needed": False,
            "safety_warnings": safety_warnings,
            "agent_trace": [step],
        }

    # Gate incomplete / low-understanding complaints BEFORE guessing or unnecessarily escalating
    is_incomplete_input = bool(extracted_facts.get("is_incomplete_input"))
    if is_incomplete_input or (understanding_confidence == "low" and not matched_categories and not error_codes and len(complaint_text.split()) <= 5):
        questions_out = clarification_questions or [
            "Which appliance brand and model number are you reporting?",
            "What exact symptom or error code is happening (e.g., not turning on, not cooling, leaking, unusual noise)?",
        ]
        withheld_reason = (
            "Complaint details are incomplete (missing specific symptom, brand, or model); "
            "awaiting customer clarification rather than guessing or escalating."
        )
        solution_text = (
            "Clarification needed before diagnosing: Please reply to the questions below with your "
            "appliance details and exact symptom (or attach a photo) so TechCare AI can check the right guide."
        )
        step = {
            "agent": "Agent 3: Knowledge Retrieval & Solution",
            "responsibility": "Retrieve brand/model-verified repair knowledge from ChromaDB and generate safe grounded guidance.",
            "status": "clarification_requested",
            "operation": "Skipped manual guessing because complaint lacked specific fault symptoms or appliance identity",
            "evidence": f"understanding_confidence=low; missing={len(state.get('missing_information') or [])}",
            "decision": "request_clarification_without_escalating",
            "explanation": withheld_reason,
            "output_to_next_agent": "Passed rag_confident=False, diagnosis_confidence=low, clarification_needed=True, unsupported_or_unsafe=False to Agent 4.",
            "summary": "Requested clarification questions for missing appliance/symptom details without escalating.",
            "result": f"Clarification needed ({len(questions_out)} question(s)) | Confidence: low",
        }
        return {
            "rag_sources": [],
            "rejected_mismatched_sources": [],
            "rag_confident": False,
            "compatibility_summary": "Clarification required — insufficient symptom details",
            "relevant_fault_evidence": [],
            "diagnosis_confidence": "low",
            "withheld_reason": withheld_reason,
            "llm_available": agent1_llm_ok,
            "solution_text": solution_text,
            "troubleshooting_steps": questions_out[:4],
            "ask_customer_confirmation": False,
            "unsupported_or_unsafe": False,
            "clarification_needed": True,
            "safety_warnings": safety_warnings,
            "agent_trace": [step],
        }

    query = (
        f"{brand} {appliance_type.replace('_', ' ')} {model} "
        f"{' '.join(error_codes)} {complaint_text}"
    ).strip()

    rag_unavailable = False
    rag_error_detail = ""
    retrieved_raw: list[dict[str, Any]] = []
    try:
        rag = rag_store or KnowledgeBaseRAG()
        retrieved_raw = rag.retrieve(
            query=query,
            appliance_type=appliance_type,
            brand=brand,
            model=model,
            top_k=5,
        )
    except Exception as rag_exc:
        rag_unavailable = True
        rag_error_detail = str(rag_exc)
        logger.exception("Agent 3 failed querying ChromaDB knowledge base: %s", rag_exc)

    evaluated = [
        _evaluate_doc_compatibility(doc, appliance_type=appliance_type, brand=brand, model=model)
        for doc in retrieved_raw
    ]

    rejected_mismatched: list[dict[str, Any]] = []
    compatible_candidates: list[dict[str, Any]] = []
    for doc in evaluated:
        comp = doc.get("compatibility", "brand_mismatch")
        score = float(doc.get("relevanceScore") or 0.0)
        if not doc.get("brandCompatible") or comp in {"brand_mismatch", "appliance_mismatch", "generic_policy"}:
            rejected_mismatched.append({**doc, "rejectionReason": comp})
            continue
        min_score = 0.25 if comp in {"exact_match", "compatible_brand"} else 0.36
        if score >= min_score:
            compatible_candidates.append(doc)

    # Validate strict fault/symptom relevance BEFORE accepting retrieved documents
    query_keywords = {
        tok
        for tok in re.findall(r"[a-z0-9]{3,}", f"{' '.join(error_codes)} {complaint_text}".lower())
        if tok not in STOP_TOKENS and tok != brand.lower()
    }
    relevant_docs: list[dict[str, Any]] = []
    relevant_fault_evidence: list[str] = []
    for doc in compatible_candidates:
        doc_title_lower = str(doc.get("title") or "").lower()
        doc_body = f"{doc_title_lower} {str(doc.get('snippet') or '').lower()}"
        code_hits = [
            code for code in error_codes
            if re.search(rf"\b{re.escape(code.lower())}\b", doc_body)
        ]

        # Dedicated fault-category relevance gate (prevents e.g. cooling guide matching power_failure)
        fault_topic_matched = False
        matched_terms: list[str] = list(code_hits)
        categories_to_check = matched_categories or ([complaint_category] if complaint_category in FAULT_DOC_KEYWORDS else [])
        if categories_to_check:
            for cat in categories_to_check:
                cat_terms = FAULT_DOC_KEYWORDS.get(cat, set())
                hits = sorted(term for term in cat_terms if term in doc_body)
                if cat == "power_failure":
                    # Strictly reject cooling/frost/drainage-only docs that do not explicitly address power/no-power failure
                    has_explicit_power_diag = any(
                        p in doc_body
                        for p in (
                            "not turning on",
                            "won't turn on",
                            "no power",
                            "power failure",
                            "standby led",
                            "power indicator",
                            "detachable ac power cord",
                            "known working wall outlet",
                        )
                    )
                    if has_explicit_power_diag:
                        fault_topic_matched = True
                        matched_terms.extend(hits)
                elif hits:
                    fault_topic_matched = True
                    matched_terms.extend(hits)
        elif code_hits:
            fault_topic_matched = True
        else:
            overlap_terms = sorted(tok for tok in query_keywords if tok in doc_body)
            if overlap_terms:
                fault_topic_matched = True
                matched_terms.extend(overlap_terms)

        if not fault_topic_matched:
            rejected_mismatched.append({**doc, "rejectionReason": f"fault_mismatch:{complaint_category}"})
            continue

        deduped_terms = list(dict.fromkeys(matched_terms))[:6]
        doc["matchedFaultTerms"] = deduped_terms
        relevant_docs.append(doc)
        relevant_fault_evidence.append(
            f"{doc['title']} ({doc['compatibility']}, score={doc['relevanceScore']}, terms={deduped_terms[:4]})"
        )

    relevant_docs = relevant_docs[:4]
    rag_confident = len(relevant_docs) > 0

    if relevant_docs:
        top_comp = relevant_docs[0].get("compatibility", "compatible_brand")
        if top_comp == "exact_match":
            compatibility_summary = f"Exact brand & model match ({relevant_docs[0]['brand']} {relevant_docs[0].get('model') or model})"
        elif top_comp == "compatible_brand":
            compatibility_summary = f"Compatible brand guide ({relevant_docs[0]['brand']} {appliance_type.replace('_', ' ')})"
        else:
            compatibility_summary = "Generic non-brand-specific guidance"
    elif rejected_mismatched:
        mismatch_titles = ", ".join(
            f"{d.get('brand')} ({d.get('title')})" for d in rejected_mismatched[:2]
        )
        compatibility_summary = (
            f"Rejected incompatible/fault-mismatched retrieval ({mismatch_titles}) for {brand} {model or appliance_type} ({complaint_category})"
        )
    elif rag_unavailable:
        compatibility_summary = "ChromaDB knowledge retrieval unavailable"
    else:
        compatibility_summary = f"No matching documentation for {brand} {appliance_type.replace('_', ' ')} ({complaint_category})"

    if not rag_confident:
        human_fault_label = _humanize_category(complaint_category)
        app_readable = appliance_type.replace("_", " ").title()
        brand_prefix = "" if brand in {"Generic", "Unspecified", ""} else f"{brand} "
        if rag_unavailable:
            withheld_reason = (
                "ChromaDB product knowledge store is temporarily unavailable; unable to retrieve verified repair manuals. "
                "Complaint has been routed for specialist review."
            )
            step_op = "Checked available product documentation (knowledge store temporarily offline)"
            customer_solution = (
                "Our product documentation library is temporarily unavailable, and we could not verify repair steps "
                "for this appliance and issue. Your complaint has been forwarded to a specialist for inspection."
            )
            customer_summary = "Product documentation service temporarily offline; forwarded for specialist inspection."
            customer_result = "Specialist Inspection Needed"
        elif rejected_mismatched and all(
            str(d.get("rejectionReason") or "").startswith("fault_mismatch")
            for d in rejected_mismatched
        ):
            top_bad = rejected_mismatched[0]
            withheld_reason = (
                f"Verified documentation for {brand} {model or app_readable} "
                f"regarding {human_fault_label} is unavailable "
                f"(excluded unrelated '{top_bad.get('title')}')."
            )
            step_op = f"AI checked available product documentation ({len(evaluated)} candidate(s)) and excluded unrelated topic guides"
            customer_solution = (
                "We could not find verified troubleshooting documentation for this appliance and issue. "
                "Your complaint has been forwarded to a specialist for inspection."
            )
            customer_summary = (
                f"Checked available product documentation; no verified guide matched {brand_prefix}{app_readable} ({human_fault_label})."
            )
            customer_result = "Specialist Inspection Needed"
        elif rejected_mismatched:
            top_bad = rejected_mismatched[0]
            withheld_reason = (
                f"AI checked available product documentation and found '{top_bad.get('title')}' ({top_bad.get('brand')}), "
                f"which does not match {brand} {model or app_readable}. Unrelated instructions withheld to prevent wrong repairs."
            )
            step_op = f"AI checked available product documentation ({len(evaluated)} candidate(s)) and rejected appliance/brand-mismatched guides"
            customer_solution = (
                "We could not find verified troubleshooting documentation for this appliance and issue. "
                "Your complaint has been forwarded to a specialist for inspection."
            )
            customer_summary = (
                f"Checked available product documentation; no verified manual matched {brand_prefix}{app_readable}."
            )
            customer_result = "Specialist Inspection Needed"
        else:
            withheld_reason = (
                f"No verified troubleshooting documentation matched {brand} "
                f"{model or app_readable} for {human_fault_label}."
            )
            step_op = f"AI checked available product documentation ({len(evaluated)} candidate(s))"
            customer_solution = (
                "We could not find verified troubleshooting documentation for this appliance and issue. "
                "Your complaint has been forwarded to a specialist for inspection."
            )
            customer_summary = (
                f"Checked available product documentation; no verified manual matched {brand_prefix}{app_readable}."
            )
            customer_result = "Specialist Inspection Needed"

        step = {
            "agent": "Agent 3: Knowledge Retrieval & Solution",
            "responsibility": "Verify exact appliance, brand, model, and fault documentation before suggesting repair steps.",
            "status": "insufficient_knowledge",
            "operation": step_op,
            "evidence": compatibility_summary,
            "decision": "knowledge_store_unavailable_escalate" if rag_unavailable else "no_verified_manual_forward_to_specialist",
            "explanation": customer_summary,
            "output_to_next_agent": "Passed rag_confident=False, diagnosis_confidence=low, unsupported_or_unsafe=True to Agent 4.",
            "summary": customer_summary,
            "result": customer_result,
        }
        return {
            "rag_sources": [],
            "rejected_mismatched_sources": sorted(
                rejected_mismatched,
                key=lambda d: 0
                if str(d.get("rejectionReason") or "").startswith("fault_mismatch")
                else (1 if d.get("rejectionReason") == "brand_mismatch" else 2),
            )[:4],
            "rag_confident": False,
            "compatibility_summary": compatibility_summary,
            "relevant_fault_evidence": [],
            "diagnosis_confidence": "low",
            "withheld_reason": withheld_reason,
            "llm_available": agent1_llm_ok,
            "solution_text": (
                f"{duplicate_notice}\n\n{customer_solution}"
                if duplicate_notice
                else customer_solution
            ),
            "troubleshooting_steps": (
                clarification_questions[:2]
                + [
                    "Check that the appliance model label is visible for the assigned specialist.",
                    "Wait for specialist review; do not use troubleshooting steps meant for a different appliance.",
                ]
            )[:4],
            "ask_customer_confirmation": False,
            "unsupported_or_unsafe": True,
            "clarification_needed": False,
            "safety_warnings": safety_warnings,
            "agent_trace": [step],
        }

    context_blocks = "\n\n".join(
        f"[Source {idx+1}: {doc['title']} | Brand={doc['brand']} | Model={doc.get('model') or 'Series'} | Compatibility={doc['compatibility']} | Category={doc['category']}]\n{doc['snippet']}"
        for idx, doc in enumerate(relevant_docs)
    )

    fallback_steps = [
        line.strip("-• ").strip()
        for line in relevant_docs[0]["snippet"].splitlines()
        if len(line.strip()) > 18
    ][:4]
    if not fallback_steps:
        fallback_steps = [relevant_docs[0]["snippet"][:220]]

    history_relationship = state.get("history_relationship", "no_previous_complaint")
    matched_code = state.get("matched_ticket_code")
    prev_diag = state.get("matched_previous_diagnosis")
    prev_sol = state.get("matched_previous_solution")
    prev_remarks = state.get("matched_technician_remarks")
    history_missing = list(state.get("history_missing_details") or [])

    history_context_note = ""
    if history_relationship == "repeated_after_resolution" and matched_code:
        sol_note = prev_sol[:260] if prev_sol else "No prior AI solution recorded."
        rem_note = f" Technician remarks: {prev_remarks}." if prev_remarks else ""
        history_context_note = (
            f"Prior resolved ticket {matched_code} ({prev_diag or 'previous issue'}): {sol_note}{rem_note}"
        )
    elif history_relationship in {"exact_duplicate", "similar_previous_complaint"} and matched_code:
        sol_note = prev_sol[:220] if prev_sol else "No prior AI solution recorded."
        rem_note = f" Technician remarks: {prev_remarks}." if prev_remarks else ""
        history_context_note = (
            f"Active ticket {matched_code} is already handling this issue. Prior guidance: {sol_note}{rem_note}"
        )
    elif history_relationship == "uncertain_relationship" and matched_code:
        history_context_note = (
            f"Uncertain relation to {matched_code}. Missing clarifications: {'; '.join(history_missing)}"
        )

    fallback_solution = {
        "solution_text": (
            f"Gemini synthesis unavailable; displaying verified excerpt checks from {relevant_docs[0]['title']} "
            f"({compatibility_summary})."
            + (f" {history_context_note}" if history_context_note else " Confirm after checking if the issue persists.")
        ),
        "troubleshooting_steps": fallback_steps,
        "extra_safety_warning": "",
        "requires_technician_escalation": bool(state.get("is_repeat_complaint")),
    }

    gemini_out, llm_meta = _invoke_llm_json(
        system_instruction=(
            "You are TechCare AI Agent 3 (Knowledge Retrieval & Solution Agent). "
            "Use ONLY the provided verified appliance documentation excerpts, complaint history context, and reported symptoms/vision cues. "
            "NEVER invent error codes, specs, or DIY electrical/sealed-system disassembly instructions. "
            "NEVER claim instructions from another brand apply unless the source explicitly targets this brand. "
            "NEVER claim hidden internal hardware failure is confirmed from an image alone. "
            "Return JSON with keys: solution_text (1–2 crisp sentences explaining the identified issue and possible manual-backed cause without repeating numbered steps or confirming hidden faults), "
            "troubleshooting_steps (array of 3-4 concise, safe actionable customer checks grounded in the manual), "
            "extra_safety_warning (string or empty), requires_technician_escalation (boolean)."
        ),
        prompt=(
            f"Appliance: {brand} {appliance_type} {model}\n"
            f"Compatibility: {compatibility_summary}\n"
            f"Complaint: {complaint_text}\n"
            f"Reported symptoms: {reported_symptoms or 'None'}\n"
            f"Reported fault categories: {matched_categories or [complaint_category]}\n"
            f"Error codes: {error_codes}\n"
            f"History relationship: {history_relationship} | Previous context: {history_context_note or 'None'}\n"
            f"Secondary image observations: {vision_context if vision_context else 'None'}\n\n"
            f"Verified Knowledge Base Context:\n{context_blocks}"
        ),
        fallback=fallback_solution,
    )

    llm_ok = bool(llm_meta.get("gemini_available"))
    extra_warn = str(gemini_out.get("extra_safety_warning") or "").strip()
    if extra_warn and extra_warn not in safety_warnings:
        safety_warnings.append(extra_warn)

    steps = gemini_out.get("troubleshooting_steps")
    if not isinstance(steps, list) or not steps:
        steps = fallback_steps
    steps = [str(s).strip() for s in steps if str(s).strip()][:5]

    solution_text = str(gemini_out.get("solution_text") or fallback_solution["solution_text"]).strip()
    if duplicate_notice:
        solution_text = f"{duplicate_notice} {solution_text}"
    if vision_context and str(vision_context.get("condition_classification") or "").lower() == "unrelated_image":
        detected_vis = str(vision_context.get("appliance_type") or "unrelated object").replace("_", " ")
        solution_text = (
            f"Photo Check Notice: Your attached photo appeared to show \"{detected_vis}\" rather than the selected appliance, "
            f"so visual inspection was excluded. {solution_text}"
        )
    requires_escalation = bool(gemini_out.get("requires_technician_escalation"))

    top_compatibility = relevant_docs[0].get("compatibility", "compatible_brand")
    if understanding_confidence == "low" or (top_compatibility == "generic_compatible" and brand not in {"Generic", "Unspecified", ""}):
        diagnosis_confidence = "low"
        requires_escalation = True
    elif top_compatibility == "exact_match" and llm_ok and float(relevant_docs[0].get("relevanceScore") or 0) >= 0.50:
        diagnosis_confidence = "high"
    elif top_compatibility in {"exact_match", "compatible_brand"}:
        diagnosis_confidence = "medium"
    else:
        diagnosis_confidence = "low"
        requires_escalation = True

    withheld_reason = (
        "Diagnosis confidence is low for generic/incomplete symptom details; specialist escalation flagged."
        if diagnosis_confidence == "low"
        else None
    )

    step = {
        "agent": "Agent 3: Knowledge Retrieval & Solution",
        "responsibility": "Verify exact appliance, brand, model, and fault documentation before suggesting repair steps.",
        "status": "completed" if llm_ok else "fallback_mode",
        "operation": (
            f"Checked product documentation ({len(evaluated)} candidate(s)), validated {len(relevant_docs)} compatible chunk(s), synthesized via Gemini"
            if llm_ok
            else f"Validated {len(relevant_docs)} verified chunk(s); Gemini offline so used exact manual excerpt fallback"
        ),
        "evidence": "; ".join(relevant_fault_evidence[:2]),
        "decision": f"rag_grounded ({top_compatibility}) | confidence={diagnosis_confidence} | llm={'up' if llm_ok else 'fallback'}",
        "explanation": (
            f"Matched {relevant_docs[0]['title']} ({len(relevant_docs)} verified section(s))"
            + ("; AI synthesis temporarily unavailable, showing verified manual steps." if not llm_ok else ".")
        ),
        "output_to_next_agent": (
            f"Passed {len(relevant_docs)} verified source(s), confidence={diagnosis_confidence}, "
            f"requires_escalation={requires_escalation} to Agent 4."
        ),
        "summary": f"Generated {len(steps)} verified check(s) from {relevant_docs[0]['title']}.",
        "result": f"{len(relevant_docs)} Verified Guide(s) • {diagnosis_confidence.title()} Confidence",
    }

    return {
        "rag_sources": relevant_docs,
        "rejected_mismatched_sources": rejected_mismatched[:3],
        "rag_confident": True,
        "compatibility_summary": compatibility_summary,
        "relevant_fault_evidence": relevant_fault_evidence,
        "diagnosis_confidence": diagnosis_confidence,
        "withheld_reason": withheld_reason,
        "llm_available": llm_ok,
        "solution_text": solution_text,
        "troubleshooting_steps": steps,
        "ask_customer_confirmation": not requires_escalation,
        "unsupported_or_unsafe": requires_escalation,
        "clarification_needed": False,
        "safety_warnings": safety_warnings,
        "agent_trace": [step],
    }


def agent4_resolution_and_ticket_management(state: ResolveAIState) -> dict[str, Any]:
    """Agent 4: Resolution & Ticket Management Agent (atomic MySQL CRUD + consistent lifecycle states)."""
    prior_trace = list(state.get("agent_trace") or [])
    ticket_action = state.get("ticket_action", "create_new_ticket")
    matched_ticket_id = state.get("matched_ticket_id")
    parent_ticket_id = state.get("parent_ticket_id")
    history_relationship = state.get("history_relationship", "no_previous_complaint")
    repeat_count = int(state.get("matched_repeat_count") or 1)
    diagnosis_confidence = state.get("diagnosis_confidence", "medium")
    clarification_needed = bool(state.get("clarification_needed"))

    if ticket_action == "ask_recurrence_confirmation":
        prior_ticket_snapshot = next(
            (
                dict(r)
                for r in (state.get("previous_complaints") or [])
                if int(r.get("id") or 0) == int(parent_ticket_id or matched_ticket_id or 0)
            ),
            {
                "id": int(parent_ticket_id or matched_ticket_id or 0),
                "ticket_code": state.get("matched_ticket_code") or "",
                "status": state.get("matched_ticket_status") or "Resolved",
            },
        )
        prior_code = str(state.get("matched_ticket_code") or prior_ticket_snapshot.get("ticket_code") or "")
        prior_status = str(state.get("matched_ticket_status") or prior_ticket_snapshot.get("status") or "Resolved")
        step = {
            "agent": "Agent 4: Resolution & Ticket Manager",
            "responsibility": "Consolidate Agents 1–3 outputs and persist atomic, non-contradictory ticket states in MySQL.",
            "status": "awaiting_recurrence_confirmation",
            "operation": f"Paused ticket creation pending confirmation against resolved ticket {prior_code}",
            "evidence": f"history_relationship=repeated_after_resolution, confirm_recurrence=False, parent={prior_code}",
            "decision": "ask_recurrence_confirmation | skipped_ticket_insert",
            "explanation": (
                f"Did not insert a new complaint row because prior ticket {prior_code} is {prior_status}; "
                "waiting for customer confirmation that the same issue returned."
            ),
            "output_to_next_agent": f"Passed ticket_action=ask_recurrence_confirmation, parent={prior_code} to Agent 5 without mutating MySQL.",
            "summary": f"Paused ticket creation; waiting for confirmation on resolved ticket {prior_code}.",
            "result": f"Confirm Recurrence • No New Ticket Yet",
        }
        return {
            "ticket": prior_ticket_snapshot,
            "ticket_code": prior_code,
            "ticket_status": prior_status,
            "escalation_status": "none",
            "customer_confirmation_status": "pending",
            "agent_trace": [step],
        }
    reported_symptoms = list(
        state.get("reported_symptoms")
        or (state.get("extracted_facts") or {}).get("reported_symptoms")
        or []
    )
    reported_fault_categories = list(
        state.get("reported_fault_categories")
        or (state.get("extracted_facts") or {}).get("reported_fault_categories")
        or []
    )
    clarification_questions = list(
        state.get("clarification_questions")
        or (state.get("extracted_facts") or {}).get("clarification_questions")
        or []
    )

    must_escalate = bool(
        state.get("safety_emergency")
        or state.get("safety_risk") in {"high", "critical"}
        or history_relationship in {"exact_duplicate", "similar_previous_complaint", "repeated_after_resolution"}
        or (
            not clarification_needed
            and (
                state.get("unsupported_or_unsafe")
                or not state.get("rag_confident")
                or diagnosis_confidence == "low"
            )
        )
    )

    if must_escalate:
        initial_status = "Escalated"
        escalation_status = "escalated"
        customer_confirmation_status = "not_requested"
        needs_confirmation = False
        assigned_queue = (
            "Safety Emergency Desk"
            if state.get("safety_emergency")
            else "Specialist Technical Queue"
            if not state.get("rag_confident") or diagnosis_confidence == "low"
            else "Admin Escalation Queue"
        )
    elif clarification_needed:
        initial_status = "Open"
        escalation_status = "none"
        customer_confirmation_status = "not_requested"
        needs_confirmation = False
        assigned_queue = "Customer Clarification"
    else:
        initial_status = "Awaiting Customer Confirmation"
        escalation_status = "none"
        customer_confirmation_status = "pending"
        needs_confirmation = True
        assigned_queue = "Customer Self-Resolution"

    solution_text = state.get("solution_text") or ""
    steps = state.get("troubleshooting_steps") or []
    formatted_solution = solution_text
    if steps:
        heading = "Clarification Questions:" if clarification_needed else "Recommended Steps:"
        formatted_solution = (
            f"{solution_text}\n\n{heading}\n"
            + "\n".join(f"{idx + 1}. {step}" for idx, step in enumerate(steps))
        )

    escalation_reason_preview = (
        "Safety concern flagged during triage; immediate specialist inspection recommended."
        if state.get("safety_emergency") or state.get("safety_risk") in {"high", "critical"}
        else "We could not find verified troubleshooting documentation for this appliance and issue. Your complaint has been forwarded to a specialist for inspection."
        if not state.get("rag_confident") and not clarification_needed
        else "Repeated or unresolved issue forwarded for specialist review."
        if repeat_count >= 2
        else None
    )

    step = {
        "agent": "Agent 4: Resolution & Ticket Manager",
        "responsibility": "Consolidate Agents 1–3 outputs and persist atomic, non-contradictory ticket states in MySQL.",
        "status": "completed",
        "operation": f"Persisting ticket ({ticket_action}) + conversation logs inside single MySQL transaction",
        "evidence": (
            f"History={history_relationship}, Faults={reported_fault_categories or [state.get('complaint_category')]}, "
            f"RAG={state.get('rag_confident')}, Confidence={diagnosis_confidence}, Clarification={clarification_needed}, "
            f"SafetyEmergency={bool(state.get('safety_emergency'))}"
        ),
        "decision": f"{ticket_action} | status={initial_status} | escalation={escalation_status} | confirm={customer_confirmation_status}",
        "explanation": (
            f"Saved complaint ticket with status '{initial_status}'."
        ),
        "output_to_next_agent": (
            f"Passed persisted ticket (status={initial_status}, queue={assigned_queue}, "
            f"clarification_needed={clarification_needed}, faults={reported_fault_categories}, repeat_count={repeat_count}) to Agent 5."
        ),
        "summary": (
            f"Updated existing ticket {state.get('matched_ticket_code')} to {initial_status}."
            if ticket_action == "update_existing_ticket"
            else f"Created support ticket with status: {initial_status}."
        ),
        "result": f"{initial_status}",
    }
    full_trace_for_db = [*prior_trace, step]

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
        "escalation_status": escalation_status,
        "customer_confirmation_status": customer_confirmation_status,
        "assigned_queue": assigned_queue,
        "technician_assignment_status": "unassigned",
        "customer_notification_status": "in_app_message_recorded",
        "diagnosis_confidence": diagnosis_confidence,
        "repeat_count": repeat_count,
        "parent_ticket_id": parent_ticket_id,
        "ai_solution_summary": formatted_solution,
        "rag_sources": state.get("rag_sources", []),
        "vision_analysis": state.get("vision_context"),
        "safety_warnings": state.get("safety_warnings", []),
        "agent_trace": full_trace_for_db,
        "needs_customer_confirmation": needs_confirmation,
        "escalated_reason": escalation_reason_preview[:255] if (must_escalate and escalation_reason_preview) else None,
        "escalated_at": (
            datetime.now(timezone.utc).replace(tzinfo=None)
            if must_escalate
            else None
        ),
    }

    messages_to_persist = [
        {
            "sender_type": "customer",
            "agent_name": None,
            "message_text": state.get("complaint_text", ""),
            "metadata": {
                "appliance_type": payload["appliance_type"],
                "brand": payload["brand"],
                "model": payload["model"],
                "reported_symptoms": reported_symptoms,
                "reported_fault_categories": reported_fault_categories,
                "has_vision_context": bool(state.get("vision_context")),
            },
        },
        {
            "sender_type": "ai_agent",
            "agent_name": "Agent 3 & 4 - Solution & Ticket Manager",
            "message_text": formatted_solution,
            "metadata": {
                "rag_sources": state.get("rag_sources", []),
                "compatibility_summary": state.get("compatibility_summary"),
                "diagnosis_confidence": diagnosis_confidence,
                "clarification_needed": clarification_needed,
                "clarification_questions": clarification_questions,
                "extracted_facts": state.get("extracted_facts") or {},
                "ai_assumptions": state.get("ai_assumptions") or {},
                "needs_customer_confirmation": needs_confirmation,
                "safety_warnings": state.get("safety_warnings", []),
            },
        },
    ]

    try:
        ticket = db.save_complaint_and_messages(
            ticket_action=ticket_action,
            matched_ticket_id=int(matched_ticket_id) if matched_ticket_id else None,
            payload=payload,
            messages=messages_to_persist,
        )
    except Exception as exc:
        logger.exception(
            "Agent 4 transactional ticket/message persistence failed (user_id=%s, action=%s)",
            state.get("user_id"),
            ticket_action,
        )
        raise DatabaseOperationError(
            "Failed to save complaint ticket and audit messages atomically."
        ) from exc

    return {
        "ticket": ticket,
        "ticket_code": str(ticket.get("ticket_code") or ""),
        "ticket_status": str(ticket.get("status") or initial_status),
        "escalation_status": escalation_status,
        "customer_confirmation_status": customer_confirmation_status,
        "agent_trace": [step],
    }


def agent5_follow_up_and_escalation(state: ResolveAIState) -> dict[str, Any]:
    """Agent 5: Follow-up & Escalation Agent (real technician availability + honest operational state)."""
    ticket = dict(state.get("ticket") or {})
    complaint_id = int(ticket.get("id") or 0)
    prior_trace = list(state.get("agent_trace") or [])

    if state.get("ticket_action") == "ask_recurrence_confirmation":
        prior_code = str(state.get("matched_ticket_code") or ticket.get("ticket_code") or "")
        next_action = (
            f"Confirm whether the previously resolved issue from {prior_code} has returned so TechCare AI can create a linked follow-up ticket."
        )
        step = {
            "agent": "Agent 5: Follow-up & Escalation",
            "responsibility": "Evaluate safety, knowledge sufficiency, confidence, repeat history, and real technician availability.",
            "status": "awaiting_recurrence_confirmation",
            "operation": f"Skipped new ticket escalation until customer confirms recurrence for {prior_code}",
            "evidence": f"ticket_action=ask_recurrence_confirmation, parent={prior_code}",
            "decision": "await_recurrence_confirmation | no_escalation_yet",
            "explanation": next_action,
            "output_to_next_agent": f"Returned recurrence confirmation prompt referencing {prior_code}.",
            "summary": f"Awaiting customer confirmation on resolved ticket {prior_code}.",
            "result": f"Confirm Recurrence ({prior_code})",
        }
        return {
            "ticket": ticket,
            "ticket_status": str(state.get("matched_ticket_status") or ticket.get("status") or "Resolved"),
            "escalation_status": "none",
            "customer_confirmation_status": "pending",
            "escalated": False,
            "escalation_reason": None,
            "escalation_evidence": [],
            "assigned_queue": "Recurrence Confirmation",
            "technician_assignment_status": "unassigned",
            "required_next_action": next_action,
            "customer_notification_status": "awaiting_recurrence_confirmation",
            "available_technicians_count": 0,
            "booking_status": None,
            "follow_up_status": "awaiting_recurrence_confirmation",
            "agent_trace": [step],
        }

    safety_risk = state.get("safety_risk", "low")
    repeat_count = int(state.get("matched_repeat_count") or ticket.get("repeat_count") or 1)
    history_relationship = state.get("history_relationship", "no_previous_complaint")
    unsupported = bool(state.get("unsupported_or_unsafe"))
    rag_confident = bool(state.get("rag_confident", True))
    diagnosis_confidence = state.get("diagnosis_confidence", "medium")
    priority = state.get("urgency", "medium")
    appliance_type = state.get("normalized_appliance_type", "other_appliance")
    brand = state.get("normalized_brand", "Generic")

    booking = None
    if complaint_id > 0:
        try:
            booking = db.fetch_latest_booking_for_complaint(complaint_id)
        except Exception as exc:
            logger.exception(
                "Agent 5 failed to read latest technician booking for complaint_id=%s",
                complaint_id,
            )
            raise DatabaseOperationError(
                "Unable to verify technician booking state from the database."
            ) from exc

    try:
        available_techs = db.find_available_technicians(appliance_type=appliance_type, brand=brand)
    except Exception as exc:
        logger.exception(
            "Agent 5 failed checking available technicians for appliance=%s",
            appliance_type,
        )
        raise DatabaseOperationError(
            "Unable to verify technician availability from the database."
        ) from exc

    booking_status = str(booking.get("status")) if booking else None

    escalation_evidence: list[str] = []
    customer_escalation_reasons: list[str] = []
    clarification_needed = bool(state.get("clarification_needed"))
    if safety_risk in {"high", "critical"} or state.get("safety_emergency"):
        escalation_evidence.append(f"Unsafe electrical/mechanical/chemical hazard (safety_risk={safety_risk})")
        customer_escalation_reasons.append(
            "Potential electrical or safety hazard requires certified specialist inspection."
        )
    if not clarification_needed:
        if not rag_confident:
            escalation_evidence.append(
                state.get("withheld_reason") or "Insufficient verified knowledge-base evidence"
            )
            customer_escalation_reasons.append(
                "We could not find verified troubleshooting documentation for this appliance and issue. "
                "Your complaint has been forwarded to a specialist for inspection."
            )
        elif unsupported:
            escalation_evidence.append("Agent 3 flagged technician intervention required")
            customer_escalation_reasons.append(
                "Specialist technician inspection is recommended for this issue."
            )
        if diagnosis_confidence == "low" and rag_confident:
            escalation_evidence.append("Low diagnosis confidence requires specialist validation")
            customer_escalation_reasons.append(
                "Available details were insufficient for a high-confidence diagnosis; forwarded for specialist review."
            )
    if history_relationship == "repeated_after_resolution":
        escalation_evidence.append(
            f"Previous resolution failed; fault recurred after {state.get('matched_ticket_code')} (occurrence #{repeat_count})"
        )
        customer_escalation_reasons.append(
            f"This issue recurred after prior ticket {state.get('matched_ticket_code')} and was forwarded for specialist review."
        )
    elif repeat_count >= 2:
        escalation_evidence.append(f"Repeated unresolved complaint (occurrence #{repeat_count})")
        customer_escalation_reasons.append(
            f"Repeated unresolved complaint (#{repeat_count}) forwarded for priority specialist review."
        )
    if booking_status == "Rejected":
        escalation_evidence.append("Assigned technician rejected booking; requires re-routing")
        customer_escalation_reasons.append("Booking reassignment requested for specialist dispatch.")

    overdue_after = ticket.get("overdue_after")
    if isinstance(overdue_after, datetime):
        now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
        if overdue_after < now_naive and ticket.get("status") not in {"Resolved", "Closed"}:
            escalation_evidence.append("Complaint SLA deadline exceeded")
            customer_escalation_reasons.append("Ticket exceeded target response window and was prioritized for review.")

    escalated = len(escalation_evidence) > 0
    escalation_reason = "; ".join(customer_escalation_reasons) if escalated else None

    if booking and booking_status in {"Accepted", "In Service", "Completed"}:
        technician_assignment_status = f"assigned ({booking.get('booking_code')})"
    elif booking and booking_status == "Pending":
        technician_assignment_status = f"pending_acceptance ({booking.get('booking_code')})"
    elif len(available_techs) > 0:
        technician_assignment_status = f"unassigned_({len(available_techs)}_available)"
    else:
        technician_assignment_status = "unassigned_no_technician_available"

    if escalated:
        follow_up_status = "escalated_to_admin_dashboard"
        if state.get("safety_emergency") or safety_risk in {"high", "critical"}:
            assigned_queue = "Safety Emergency Desk"
        elif not rag_confident or diagnosis_confidence == "low" or len(available_techs) == 0:
            assigned_queue = "Specialist Technical Queue"
        else:
            assigned_queue = "Admin Escalation Queue"

        if len(available_techs) == 0 and booking is None:
            required_next_action = (
                "No matching specialist is currently online; our support team will coordinate assignment."
            )
        elif state.get("safety_emergency") or safety_risk in {"high", "critical"}:
            required_next_action = "Please keep power disconnected safely and wait for a certified technician."
        else:
            required_next_action = "A specialist will review your complaint details or you can request a technician visit below."

        customer_notification_status = "in_app_escalation_notice_recorded"
        tech_count_label = (
            f"{len(available_techs)} Specialist(s) Available"
            if len(available_techs) > 0
            else "Manual Dispatch"
        )
        step = {
            "agent": "Agent 5: Follow-up & Escalation",
            "responsibility": "Evaluate safety, documentation availability, confidence, repeat history, and specialist availability.",
            "status": "escalated",
            "operation": f"Evaluated escalation triggers & queried {len(available_techs)} available technician(s) in MySQL",
            "evidence": "; ".join(escalation_evidence),
            "decision": f"escalate -> {assigned_queue} | tech_status={technician_assignment_status}",
            "explanation": escalation_reason or f"Forwarded to {assigned_queue}.",
            "output_to_next_agent": f"Finalized ticket status=Escalated, queue={assigned_queue}, next_action={required_next_action}",
            "summary": f"Forwarded to {assigned_queue} ({tech_count_label.lower()}).",
            "result": f"{assigned_queue} • {tech_count_label}",
        }
        full_trace_for_db = [*prior_trace, step]
        if complaint_id > 0:
            try:
                ticket = db.escalate_ticket_and_log(
                    complaint_id=complaint_id,
                    reason=escalation_reason or "Escalated",
                    agent_trace=full_trace_for_db,
                    message_text=(
                        f"Ticket escalated to {assigned_queue}. Reason: {escalation_reason}. "
                        f"Next action: {required_next_action}"
                    ),
                    metadata={
                        "escalation_evidence": escalation_evidence,
                        "assigned_queue": assigned_queue,
                        "technician_assignment_status": technician_assignment_status,
                        "customer_notification_status": customer_notification_status,
                        "booking_status": booking_status,
                    },
                    assigned_queue=assigned_queue,
                    technician_assignment_status=technician_assignment_status,
                    customer_notification_status=customer_notification_status,
                )
            except Exception as exc:
                logger.exception(
                    "Agent 5 atomic escalation persistence failed for complaint_id=%s",
                    complaint_id,
                )
                raise DatabaseOperationError(
                    "Failed to persist ticket escalation atomically."
                ) from exc
        final_escalation_status = "escalated"
        final_confirmation_status = "not_requested"
    elif clarification_needed:
        follow_up_status = "awaiting_customer_clarification"
        assigned_queue = "Customer Clarification"
        required_next_action = (
            "Await customer reply with appliance details, brand/model, and exact symptom before diagnosing or escalating."
        )
        customer_notification_status = "in_app_clarification_requested"
        step = {
            "agent": "Agent 5: Follow-up & Escalation",
            "responsibility": "Evaluate safety, knowledge sufficiency, confidence, repeat history, and real technician availability.",
            "status": "completed",
            "operation": f"Confirmed no safety/repeat escalation trigger; checked {len(available_techs)} available technician(s) without premature escalation",
            "evidence": (
                f"clarification_needed=True, confidence={diagnosis_confidence}, safety={safety_risk}, "
                f"repeat={repeat_count}, missing={len(state.get('missing_information') or [])}"
            ),
            "decision": f"await_customer_clarification | queue={assigned_queue}",
            "explanation": "Information is incomplete and no safety or repeat hazard exists; ticket kept Open awaiting customer clarification rather than escalating.",
            "output_to_next_agent": f"Finalized status=Open, clarification_needed=True, tech_backup={technician_assignment_status}.",
            "summary": "Kept ticket Open awaiting customer clarification details without unnecessary escalation.",
            "result": "Awaiting Clarification | Not Escalated",
        }
        full_trace_for_db = [*prior_trace, step]
        if complaint_id > 0:
            try:
                ticket = db.update_complaint_agent_trace(
                    complaint_id,
                    full_trace_for_db,
                    assigned_queue=assigned_queue,
                    technician_assignment_status=technician_assignment_status,
                    customer_notification_status=customer_notification_status,
                )
            except Exception as exc:
                logger.exception(
                    "Agent 5 failed updating clarification trace for complaint_id=%s",
                    complaint_id,
                )
                raise DatabaseOperationError(
                    "Failed to save final agent trace to the database."
                ) from exc
        final_escalation_status = "none"
        final_confirmation_status = "not_requested"
    else:
        follow_up_status = "awaiting_customer_confirmation"
        assigned_queue = "Customer Self-Resolution"
        required_next_action = (
            "Customer should run the verified troubleshooting steps and click Yes, Resolved or Escalate Issue."
        )
        customer_notification_status = "in_app_guidance_recorded"
        tech_backup_label = (
            f"{len(available_techs)} Specialist(s) Available"
            if len(available_techs) > 0
            else "No Specialist Currently Online"
        )
        step = {
            "agent": "Agent 5: Follow-up & Escalation",
            "responsibility": "Evaluate safety, knowledge sufficiency, confidence, repeat history, and real technician availability.",
            "status": "completed",
            "operation": f"Verified 0 escalation triggers & checked {len(available_techs)} available technician(s) as backup",
            "evidence": (
                f"confidence={diagnosis_confidence}, safety={safety_risk}, repeat={repeat_count}, "
                f"booking={booking_status or 'none'}, available_techs={len(available_techs)}"
            ),
            "decision": f"await_customer_confirmation | queue={assigned_queue}",
            "explanation": "All safety, verification, and confidence checks passed; awaiting customer confirmation.",
            "output_to_next_agent": f"Finalized status=Awaiting Customer Confirmation, tech_backup={technician_assignment_status}.",
            "summary": f"Awaiting customer confirmation ({priority} priority; {tech_backup_label.lower()}).",
            "result": f"Awaiting Confirmation • {tech_backup_label}",
        }
        full_trace_for_db = [*prior_trace, step]
        if complaint_id > 0:
            try:
                ticket = db.update_complaint_agent_trace(
                    complaint_id,
                    full_trace_for_db,
                    assigned_queue=assigned_queue,
                    technician_assignment_status=technician_assignment_status,
                    customer_notification_status=customer_notification_status,
                )
            except Exception as exc:
                logger.exception(
                    "Agent 5 failed updating full 5-agent trace for complaint_id=%s",
                    complaint_id,
                )
                raise DatabaseOperationError(
                    "Failed to save final agent trace to the database."
                ) from exc
        final_escalation_status = "none"
        final_confirmation_status = "pending"

    return {
        "ticket": ticket,
        "ticket_status": str(ticket.get("status") or state.get("ticket_status") or "Awaiting Customer Confirmation"),
        "escalation_status": final_escalation_status,
        "customer_confirmation_status": final_confirmation_status,
        "escalated": escalated,
        "escalation_reason": escalation_reason,
        "escalation_evidence": escalation_evidence,
        "assigned_queue": assigned_queue,
        "technician_assignment_status": technician_assignment_status,
        "required_next_action": required_next_action,
        "customer_notification_status": customer_notification_status,
        "available_technicians_count": len(available_techs),
        "booking_status": booking_status,
        "follow_up_status": follow_up_status,
        "agent_trace": [step],
    }
