from __future__ import annotations

import json
import re
from typing import Any

from google import genai
from google.genai import types as genai_types

from ..config import settings


def get_gemini_client() -> genai.Client | None:
    if not settings.gemini_api_key:
        return None
    return genai.Client(
        api_key=settings.gemini_api_key,
        http_options=genai_types.HttpOptions(timeout=12000),
    )


def _strip_json_fences(raw_text: str) -> str:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def call_gemini_json(
    prompt: str,
    system_instruction: str,
    fallback: dict[str, Any],
) -> dict[str, Any]:
    """
    Uses Gemini strictly for NLU/reasoning/response generation.
    Falls back cleanly if the API is unreachable or misconfigured without fabricating facts.
    """
    client = get_gemini_client()
    if client is None:
        return fallback

    models_to_try = [settings.gemini_model, settings.gemini_fallback_model]
    for model_name in models_to_try:
        if not model_name:
            continue
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=genai_types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    temperature=0.2,
                    response_mime_type="application/json",
                ),
            )
            text = _strip_json_fences(response.text or "")
            if not text:
                continue
            parsed = json.loads(text)
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            continue

    return fallback
