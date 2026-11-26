"""Run the voice pipeline on fictional recordings and compare with a labeled CSV."""

import argparse
import asyncio
import csv
from pathlib import Path

from app.core.config import load_backend_env
from app.schemas.cbac import CBACExtractedFields, validate_cbac_fields
from app.services.audio_pipeline import run_audio_pipeline, validate_audio_input
from app.services.groq_api import AudioPipelineError
from app.services.storage import AUDIO_MIME_TYPES, MAX_FILE_SIZE_BYTES, MIME_EXTENSION_MAP

FIELD_NAMES = tuple(CBACExtractedFields.model_fields)
AUDIO_MIME_BY_EXTENSION = {
    extension: mime for mime, extension in MIME_EXTENSION_MAP.items() if mime in AUDIO_MIME_TYPES
}
AUDIO_MIME_BY_EXTENSION[".m4a"] = "audio/mp4"


def read_labels(csv_path: Path) -> list[tuple[str, str | None, dict]]:
    labels = []
    with csv_path.open(encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        required = {"filename", *FIELD_NAMES}
        missing = required.difference(reader.fieldnames or ())
        if missing:
            raise ValueError(f"Missing CSV columns: {', '.join(sorted(missing))}")
        for line_number, row in enumerate(reader, start=2):
            if None in row or any(value is None for value in row.values()):
                raise ValueError(f"CSV line {line_number} must have the same number of cells as the header.")
            filename = row["filename"].strip()
            if not filename or filename in {".", ".."} or "/" in filename or "\\" in filename:
                raise ValueError(f"CSV line {line_number} needs a filename inside the recordings folder.")
            fields, warnings = validate_cbac_fields({name: row[name].strip() or None for name in FIELD_NAMES})
            if warnings:
                raise ValueError(f"Invalid ground truth on CSV line {line_number}. {' '.join(warnings)}")
            labels.append((filename, row.get("language", "").strip() or None, fields.model_dump()))
    if not labels:
        raise ValueError("The ground-truth CSV has no labeled recordings.")
    return labels


async def evaluate(folder: Path, labels: list[tuple[str, str | None, dict]], delay: int) -> int:
    matches = dict.fromkeys(FIELD_NAMES, 0)
    stated = dict.fromkeys(FIELD_NAMES, 0)
    stated_matches = dict.fromkeys(FIELD_NAMES, 0)
    false_fills = dict.fromkeys(FIELD_NAMES, 0)
    differences = []
    failures = []
    for index, (filename, hint, expected) in enumerate(labels):
        if index and delay:
            await asyncio.sleep(delay)
        path = folder / filename
        try:
            with path.open("rb") as source:
                content = source.read(MAX_FILE_SIZE_BYTES + 1)
            mime_type, language = validate_audio_input(content, AUDIO_MIME_BY_EXTENSION.get(path.suffix.lower()), hint)
            result = await run_audio_pipeline(content, mime_type, language)
        except OSError:
            failures.append(f"{filename}: could not read audio file")
            continue
        except AudioPipelineError as error:
            failures.append(f"{filename}: {error.code} ({error})")
            continue

        for field, actual in result.fields.model_dump().items():
            truth = expected[field]
            matches[field] += actual == truth
            if truth is not None:
                stated[field] += 1
                stated_matches[field] += actual == truth
            elif actual is not None:
                false_fills[field] += 1
            if actual != truth:
                differences.append(f"{filename} | {field} | expected {truth!r} | extracted {actual!r}")

    successful = len(labels) - len(failures)
    print(f"Processed {successful}/{len(labels)} recordings successfully.")
    print(f"{'Field':<30} {'Accuracy':>10} {'Exact':>10} {'Stated exact':>14} {'False fills':>12}")
    for field in FIELD_NAMES:
        accuracy = f"{matches[field] / successful:.1%}" if successful else "n/a"
        exact = f"{matches[field]}/{successful}"
        stated_exact = f"{stated_matches[field]}/{stated[field]}"
        print(f"{field:<30} {accuracy:>10} {exact:>10} {stated_exact:>14} {false_fills[field]:>12}")
    print("\nWrong extractions")
    print("\n".join(differences) if differences else "None among successfully processed recordings.")
    if failures:
        print("\nProcessing failures")
        print("\n".join(failures))
    return int(bool(failures))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="Folder containing fictional audio and ground_truth.csv")
    parser.add_argument("--delay", type=int, default=0, help="Seconds between recordings to pace provider requests")
    args = parser.parse_args()
    if args.delay < 0:
        parser.error("--delay must be nonnegative")
    try:
        labels = read_labels(args.folder / "ground_truth.csv")
    except (ValueError, OSError, csv.Error) as error:
        parser.error(str(error))
    load_backend_env()
    return asyncio.run(evaluate(args.folder, labels, args.delay))


if __name__ == "__main__":
    raise SystemExit(main())
