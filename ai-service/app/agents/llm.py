from __future__ import annotations

import json
import logging
import re
import time
from typing import Any

from google import genai
from google.genai import types as genai_types

from ..config import settings

logger = logging.getLogger("resolveai.llm")
MAX_RETRIES_PER_MODEL = 2


def get_gemini_client() -> genai.Client | None:
    if not settings.gemini_api_key:
        return None
    return genai.Client(
        api_key=settings.gemini_api_key,
        http_options=genai_types.HttpOptions(timeout=15000),
    )


def _strip_json_fences(raw_text: str) -> str:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def call_gemini_json_detailed(
    prompt: str,
    system_instruction: str,
    fallback: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    Uses Gemini strictly for NLU/reasoning/response generation with bounded retries.
    Returns (payload, meta) where meta exposes whether Gemini was actually available.
    """
    client = get_gemini_client()
    if client is None:
        return fallback, {
            "gemini_available": False,
            "model_used": None,
            "attempts": 0,
            "fallback_used": True,
            "failure_reason": "GEMINI_API_KEY not configured",
        }

    models_to_try = [m for m in (settings.gemini_model, settings.gemini_fallback_model) if m]
    attempts = 0
    last_error = "Gemini returned empty or invalid response"

    for model_name in models_to_try:
        for retry_idx in range(MAX_RETRIES_PER_MODEL):
            attempts += 1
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
                    last_error = f"{model_name} returned empty response"
                    continue
                parsed = json.loads(text)
                if isinstance(parsed, dict):
                    return parsed, {
                        "gemini_available": True,
                        "model_used": model_name,
                        "attempts": attempts,
                        "fallback_used": False,
                        "failure_reason": None,
                    }
                last_error = f"{model_name} returned non-object JSON"
            except Exception as exc:
                err_name = type(exc).__name__
                last_error = f"{model_name}: {err_name}"
                logger.warning(
                    "Gemini call attempt %d failed on model=%s (%s)",
                    attempts,
                    model_name,
                    err_name,
                )
                if err_name in {"ConnectError", "ConnectTimeout", "NetworkError", "OSError", "TimeoutError", "ReadTimeout", "APITimeoutError"}:
                    return fallback, {
                        "gemini_available": False,
                        "model_used": None,
                        "attempts": attempts,
                        "fallback_used": True,
                        "failure_reason": last_error,
                    }
                if retry_idx + 1 < MAX_RETRIES_PER_MODEL:
                    time.sleep(0.25)

    return fallback, {
        "gemini_available": False,
        "model_used": None,
        "attempts": attempts,
        "fallback_used": True,
        "failure_reason": last_error,
    }


def call_gemini_json(
    prompt: str,
    system_instruction: str,
    fallback: dict[str, Any],
) -> dict[str, Any]:
    """Backward-compatible wrapper returning parsed dict only."""
    payload, _meta = call_gemini_json_detailed(
        prompt=prompt,
        system_instruction=system_instruction,
        fallback=fallback,
    )
    return payload
