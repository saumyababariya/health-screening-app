"""
Storage Service Helper
Handles saving, opening, and deleting attachment files behind a clean interface.
Files are kept in an uploads/ directory with random server-generated filenames.
Includes file content validation via magic bytes and filename sanitization.
"""
import os
import re
import uuid
from contextlib import suppress
from pathlib import Path
from typing import BinaryIO

# Resolve uploads directory relative to backend/ (same anchor as DB)
BACKEND_DIR = Path(__file__).resolve().parents[2]
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", str(BACKEND_DIR / "uploads"))).resolve()

# MIME allowlist & Size limit
ALLOWED_MIME_TYPES = {
    "audio/webm",
    "audio/mp4",
    "audio/mpeg",
    "audio/wav",
    "audio/ogg",
    "image/jpeg",
    "image/png",
    "application/pdf",
}

AUDIO_MIME_TYPES = {
    "audio/webm",
    "audio/mp4",
    "audio/mpeg",
    "audio/wav",
    "audio/ogg",
}

MIME_EXTENSION_MAP = {
    "audio/webm": ".webm",
    "audio/mp4": ".mp4",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "audio/ogg": ".ogg",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "application/pdf": ".pdf",
}

MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB


def clean_mime_type(raw_mime: str) -> str:
    """Strips parameters from MIME type, e.g. 'audio/webm;codecs=opus' -> 'audio/webm'."""
    if not raw_mime:
        return ""
    return raw_mime.split(";")[0].strip().lower()


def sanitize_filename(filename: str) -> str:
    """Sanitizes filename for safe Content-Disposition headers."""
    base = Path(filename or "attachment").name
    clean = re.sub(r"[^a-zA-Z0-9_.-]", "_", base)
    return clean or "attachment.bin"


def validate_magic_bytes(content: bytes, mime_type: str) -> bool:
    """
    Validates file content by inspecting magic bytes against the claimed MIME type.
    Supports JPEG, PNG, PDF, and audio containers (WebM, Ogg, WAV, MP3, MP4/M4A).
    """
    if not content:
        return False

    clean_mime = clean_mime_type(mime_type)

    # 1. Images
    if clean_mime == "image/jpeg":
        return content.startswith(b"\xff\xd8\xff")
    elif clean_mime == "image/png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")

    # 2. Documents
    elif clean_mime == "application/pdf":
        return content.startswith(b"%PDF-")

    # 3. Audio Containers
    elif clean_mime == "audio/wav":
        # RIFF container with WAVE header
        return len(content) >= 12 and content.startswith(b"RIFF") and content[8:12] == b"WAVE"

    elif clean_mime == "audio/ogg":
        # Ogg container starts with 'OggS'
        return content.startswith(b"OggS")

    elif clean_mime == "audio/webm":
        # EBML container starts with 1A 45 DF A3
        return content.startswith(b"\x1a\x45\xdf\xa3")

    elif clean_mime == "audio/mpeg":
        # MP3 ID3v2 header or sync word FF FB / FF F3 / FF F2
        if content.startswith(b"ID3"):
            return True
        if len(content) >= 2 and content[0] == 0xFF and (content[1] & 0xE0) == 0xE0:
            return True
        return False

    elif clean_mime == "audio/mp4":
        # ISO BMFF container: offset 4 contains 'ftyp'
        if len(content) >= 8 and content[4:8] == b"ftyp":
            return True
        if content.startswith(b"ftyp"):
            return True
        return False

    return False


def _ensure_upload_dir() -> Path:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    return UPLOAD_DIR


def save_file(content: bytes, mime_type: str, original_filename: str = "") -> str:
    """
    Saves file content to the uploads/ directory using a random UUID filename.
    Never uses the client-supplied filename for the stored path.
    Returns the stored filename.
    """
    _ensure_upload_dir()
    clean_mime = clean_mime_type(mime_type)
    
    ext = MIME_EXTENSION_MAP.get(clean_mime)
    if not ext and original_filename:
        orig_ext = Path(original_filename).suffix.lower()
        if orig_ext in [".webm", ".mp4", ".mp3", ".wav", ".ogg", ".jpg", ".jpeg", ".png", ".pdf"]:
            ext = orig_ext
    if not ext:
        ext = ".bin"

    random_id = uuid.uuid4().hex
    stored_filename = f"{random_id}{ext}"
    target_path = UPLOAD_DIR / stored_filename

    storage_file = target_path.open("xb")
    try:
        with storage_file:
            storage_file.write(content)
    except OSError:
        with suppress(OSError):
            target_path.unlink(missing_ok=True)
        raise

    return stored_filename


def get_file_path(stored_filename: str) -> Path:
    """
    Returns the resolved path of a stored file, checking against directory traversal.
    Raises FileNotFoundError if file does not exist.
    """
    clean_name = Path(stored_filename).name
    target_path = (UPLOAD_DIR / clean_name).resolve()
    
    # Ensure the path is strictly inside UPLOAD_DIR
    if not str(target_path).startswith(str(UPLOAD_DIR.resolve())):
        raise PermissionError("Access outside upload directory is forbidden.")
        
    if not target_path.exists() or not target_path.is_file():
        raise FileNotFoundError(f"Stored file '{stored_filename}' not found.")
        
    return target_path


def open_file(stored_filename: str) -> BinaryIO:
    """Opens a stored file in read-binary mode."""
    path = get_file_path(stored_filename)
    return open(path, "rb")


def delete_file(stored_filename: str) -> bool:
    """
    Deletes the stored file from disk if it exists.
    Returns True if removed, False if file was not found.
    """
    try:
        path = get_file_path(stored_filename)
        path.unlink(missing_ok=True)
        return True
    except (FileNotFoundError, PermissionError):
        return False
