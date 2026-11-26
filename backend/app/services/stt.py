"""Transcribe a validated voice recording without sending patient metadata."""

import os

import httpx

from app.services.groq_api import AudioPipelineError, request_groq_json
from app.services.storage import MIME_EXTENSION_MAP

GROQ_AUDIO_MAX_BYTES = 25_000_000
STT_FAILED = "Voice transcription failed. Please enter screening values manually."


async def transcribe_audio(
    client: httpx.AsyncClient, content: bytes, mime_type: str, language: str | None = None
) -> str:
    if len(content) > GROQ_AUDIO_MAX_BYTES:
        raise AudioPipelineError("file_too_large", "Audio exceeds the transcription service's 25 MB limit.")

    data = {
        "model": os.getenv("GROQ_STT_MODEL", "").strip() or "whisper-large-v3",
        "response_format": "json",
    }
    if language:
        data["language"] = language
    payload = await request_groq_json(
        client,
        "audio/transcriptions",
        "stt_failed",
        STT_FAILED,
        files={"file": (f"recording{MIME_EXTENSION_MAP[mime_type]}", content, mime_type)},
        data=data,
    )
    transcript = payload.get("text")
    if not isinstance(transcript, str) or not transcript.strip():
        raise AudioPipelineError("stt_failed", STT_FAILED)
    return transcript.strip()
