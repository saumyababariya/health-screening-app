"""Shared Groq transport for voice extraction."""

import os
from typing import Any

import httpx


class AudioPipelineError(Exception):
    def __init__(self, code: str, message: str, *, retry_after: str | None = None):
        super().__init__(message)
        self.code = code
        self.retry_after = retry_after


def create_groq_client() -> httpx.AsyncClient:
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        raise AudioPipelineError("stt_failed", "Voice transcription is unavailable. Please enter screening values manually.")
    return httpx.AsyncClient(
        base_url="https://api.groq.com/openai/v1",
        headers={"Authorization": f"Bearer {api_key}"},
        timeout=httpx.Timeout(30.0, connect=5.0),
    )


async def request_groq_json(
    client: httpx.AsyncClient, path: str, failure_code: str, failure_message: str, **kwargs: Any
) -> dict[str, Any]:
    try:
        response = await client.post(path, **kwargs)
        if response.status_code == 429:
            delay = response.headers.get("retry-after", "").strip()
            raise AudioPipelineError(
                "rate_limited",
                "Voice extraction is busy. Try again later or enter screening values manually.",
                retry_after=delay if delay.isascii() and delay.isdecimal() else None,
            )
        response.raise_for_status()
        payload = response.json()
    except (httpx.HTTPError, ValueError):
        raise AudioPipelineError(failure_code, failure_message) from None
    if not isinstance(payload, dict):
        raise AudioPipelineError(failure_code, failure_message)
    return payload
