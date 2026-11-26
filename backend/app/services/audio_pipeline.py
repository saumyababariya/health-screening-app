"""Audio input validation and the shared API/evaluation pipeline."""

from app.schemas.cbac import AudioExtractionResponse, get_missing_cbac_fields
from app.services.extraction import extract_cbac_fields
from app.services.groq_api import AudioPipelineError, create_groq_client
from app.services.storage import AUDIO_MIME_TYPES, MAX_FILE_SIZE_BYTES, clean_mime_type, validate_magic_bytes
from app.services.stt import transcribe_audio


def validate_audio_input(content: bytes, raw_mime: str | None, language: str | None) -> tuple[str, str]:
    lang = (language or "en").strip().lower()
    if lang not in {"en", "hi", "gu"}:
        raise AudioPipelineError("invalid_language", "Supported language codes are en, hi, and gu.")

    mime_type = clean_mime_type(raw_mime)
    if mime_type not in AUDIO_MIME_TYPES:
        raise AudioPipelineError("invalid_audio_mime", "Upload a supported audio format (WebM, MP4, MP3, WAV, or Ogg).")
    if not content:
        raise AudioPipelineError("empty_file", "Audio file is empty.")
    if len(content) > MAX_FILE_SIZE_BYTES:
        raise AudioPipelineError("file_too_large", f"Audio exceeds the 10 MB limit ({MAX_FILE_SIZE_BYTES} bytes).")
    if not validate_magic_bytes(content, mime_type):
        raise AudioPipelineError("unsupported_mime_type", "File content does not match the claimed audio format.")
    return mime_type, lang


async def run_audio_pipeline(content: bytes, mime_type: str, language: str) -> AudioExtractionResponse:
    """Process audio after validate_audio_input has checked the upload."""
    async with create_groq_client() as client:
        transcript = await transcribe_audio(client, content, mime_type, language)
        fields, warnings = await extract_cbac_fields(client, transcript)
    return AudioExtractionResponse(
        transcript_or_text=transcript,
        fields=fields,
        missing_fields=get_missing_cbac_fields(fields),
        warnings=warnings,
    )
