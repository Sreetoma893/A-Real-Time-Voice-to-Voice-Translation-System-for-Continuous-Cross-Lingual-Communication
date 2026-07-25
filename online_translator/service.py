from __future__ import annotations

import time

from .config import DEFAULT_CONFIG
from .memory import TranslationMemory
from .translate_fixed import GoogleTranslateWebTranslator


_TRANSLATOR = GoogleTranslateWebTranslator(DEFAULT_CONFIG.request_timeout_seconds)
_MEMORY: TranslationMemory | None = None


def repair_mojibake_text(text: str) -> str:
    if not isinstance(text, str):
        return text
    if "\u00e0" not in text and "\u00c3" not in text:
        return text
    try:
        return text.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return text


def normalize_input_text(text: str) -> str:
    return " ".join(text.strip().split())


def get_memory() -> TranslationMemory:
    global _MEMORY
    if _MEMORY is None:
        _MEMORY = TranslationMemory(DEFAULT_CONFIG.translation_memory_path)
    return _MEMORY


def build_pair_key(source_lang: str, target_lang: str) -> str:
    return f"{source_lang}->{target_lang}"


def _candidate_keys(source_lang: str, target_lang: str) -> list[str]:
    if source_lang and source_lang != "auto":
        return [build_pair_key(source_lang, target_lang), build_pair_key("auto", target_lang)]
    return get_memory().pair_keys_for_target(target_lang)


import difflib
from functools import lru_cache

# Add LRU cache to speed up repeated translations
@lru_cache(maxsize=512)
def lookup_preferred_translation(
    text: str,
    normalized_text: str,
    source_lang: str,
    target_lang: str,
) -> str | None:
    memory = get_memory()
    candidates = [
        text.strip(),
        normalized_text.strip(),
        text.strip().lower(),
        normalized_text.strip().lower(),
    ]

    for pair_key in _candidate_keys(source_lang, target_lang):
        bucket = memory.data.get("preferred_translations", {}).get(pair_key, {})
        for candidate in candidates:
            if not candidate:
                continue
            # Exact match
            preferred = bucket.get(candidate)
            if preferred:
                return repair_mojibake_text(preferred)
            # Fuzzy match (if no exact match)
            close_matches = difflib.get_close_matches(candidate, bucket.keys(), n=1, cutoff=0.85)
            if close_matches:
                preferred = bucket[close_matches[0]]
                return repair_mojibake_text(preferred)
    return None


def translate_request(text: str, source_lang: str, target_lang: str) -> dict:
    started_at = time.perf_counter()
    normalized_text = normalize_input_text(text)
    source_lang = (source_lang or DEFAULT_CONFIG.default_source_lang).strip()
    target_lang = (target_lang or DEFAULT_CONFIG.default_target_lang).strip()

    if not normalized_text:
        return {
            "ok": False,
            "error": "Please enter some text before translating.",
            "input_text": text,
            "normalized_text": normalized_text,
            "source_language": source_lang,
            "target_language": target_lang,
            "translated_text": "",
            "backend_name": "validation",
            "notes": "Translation was skipped because the input text was empty.",
            "latency_ms": 0,
        }

    remembered_translation = lookup_preferred_translation(
        text,
        normalized_text,
        source_lang,
        target_lang,
    )
    if remembered_translation:
        return {
            "ok": True,
            "input_text": text,
            "normalized_text": normalized_text,
            "source_language": source_lang,
            "target_language": target_lang,
            "translated_text": remembered_translation,
            "backend_name": "online-memory",
            "notes": "Matched a saved correction from local translation memory.",
            "latency_ms": round((time.perf_counter() - started_at) * 1000),
        }

    result = _TRANSLATOR.translate(normalized_text, source_lang, target_lang)
    translated_text = repair_mojibake_text(result.text or "").strip() or normalized_text
    notes = result.notes
    if translated_text == normalized_text and source_lang != target_lang:
        notes = f"{notes} Reused the normalized transcript so the realtime session can continue without dropping this point.".strip()
    return {
        "ok": True,
        "input_text": text,
        "normalized_text": normalized_text,
        "source_language": result.detected_source_language,
        "target_language": target_lang,
        "translated_text": translated_text,
        "backend_name": result.backend_name,
        "notes": notes,
        "latency_ms": round((time.perf_counter() - started_at) * 1000),
    }


def remember_translation_request(
    source_text: str,
    corrected_translation: str,
    source_lang: str,
    target_lang: str,
) -> dict:
    source_lang = (source_lang or DEFAULT_CONFIG.default_source_lang).strip()
    target_lang = (target_lang or DEFAULT_CONFIG.default_target_lang).strip()
    normalized_source = normalize_input_text(source_text)
    normalized_translation = corrected_translation.strip()

    if not normalized_source or not normalized_translation:
        return {
            "saved": False,
            "notes": "Both the source text and corrected translation are required.",
        }

    pair_key = build_pair_key(source_lang, target_lang)
    memory = get_memory()
    for candidate in {
        source_text.strip(),
        normalized_source,
        source_text.strip().lower(),
        normalized_source.lower(),
    }:
        if candidate:
            memory.remember_translation(pair_key, candidate, normalized_translation)

    memory.save()
    return {
        "saved": True,
        "pair_key": pair_key,
        "source_language": source_lang,
        "target_language": target_lang,
        "normalized_text": normalized_source,
        "translated_text": normalized_translation,
        "notes": "Saved to local online translation memory.",
    }


def transcribe_translate_request(audio_bytes: bytes, source_lang: str, target_lang: str) -> dict:
    started_at = time.perf_counter()

    try:
        from novel_translator.service import get_asr_backend, decode_wav_audio
    except Exception as exc:
        return {
            "ok": False,
            "error": (
                "Recorded-audio realtime transcription is not available in this environment. "
                f"Dependency load failed: {type(exc).__name__}."
            ),
            "transcript_text": "",
            "transcript_confidence": 0.0,
            "backend_name": "mobile-asr-unavailable",
            "latency_ms": round((time.perf_counter() - started_at) * 1000),
        }

    try:
        audio_array, sample_rate = decode_wav_audio(audio_bytes)
        backend = get_asr_backend(source_lang if source_lang != "auto" else "auto")
        transcript_text, transcript_confidence = backend.transcribe(audio_array, sample_rate)
    except Exception as exc:
        return {
            "ok": False,
            "error": (
                "Recorded-audio realtime transcription could not process this segment. "
                f"Backend error: {type(exc).__name__}: {exc}."
            ),
            "transcript_text": "",
            "transcript_confidence": 0.0,
            "backend_name": "mobile-asr-error",
            "latency_ms": round((time.perf_counter() - started_at) * 1000),
        }

    transcript_text = normalize_input_text(repair_mojibake_text(str(transcript_text or "")))

    if not transcript_text:
        return {
            "ok": True,
            "error": "",
            "transcript_text": "",
            "transcript_confidence": float(transcript_confidence or 0.0),
            "translated_text": "",
            "source_language": source_lang,
            "target_language": target_lang,
            "backend_name": "mobile-asr-soft-skip",
            "notes": "The last audio chunk was too unclear, so it was skipped without stopping the live session.",
            "latency_ms": round((time.perf_counter() - started_at) * 1000),
        }

    translation_payload = translate_request(transcript_text, source_lang, target_lang)
    translation_payload["transcript_text"] = transcript_text
    translation_payload["transcript_confidence"] = float(transcript_confidence or 0.0)
    translation_payload["latency_ms"] = round((time.perf_counter() - started_at) * 1000)
    translation_payload["notes"] = (
        f"{translation_payload.get('notes', '')} "
        "Transcript was captured from recorded audio for mobile realtime mode."
    ).strip()
    return translation_payload


def transcribe_request(audio_bytes: bytes, source_lang: str) -> dict:
    started_at = time.perf_counter()

    try:
        from novel_translator.service import get_asr_backend, decode_wav_audio
    except Exception as exc:
        return {
            "ok": False,
            "error": (
                "Recorded-audio transcription is not available in this environment. "
                f"Dependency load failed: {type(exc).__name__}."
            ),
            "transcript_text": "",
            "transcript_confidence": 0.0,
            "backend_name": "transcribe-unavailable",
            "latency_ms": round((time.perf_counter() - started_at) * 1000),
        }

    try:
        audio_array, sample_rate = decode_wav_audio(audio_bytes)
        backend = get_asr_backend(source_lang if source_lang != "auto" else "auto")
        transcript_text, transcript_confidence = backend.transcribe(audio_array, sample_rate)
    except Exception as exc:
        return {
            "ok": False,
            "error": f"Transcription backend error: {type(exc).__name__}: {exc}.",
            "transcript_text": "",
            "transcript_confidence": 0.0,
            "backend_name": "transcribe-error",
            "latency_ms": round((time.perf_counter() - started_at) * 1000),
        }

    transcript_text = normalize_input_text(repair_mojibake_text(str(transcript_text or "")))
    if not transcript_text:
        return {
            "ok": True,
            "error": "",
            "transcript_text": "",
            "transcript_confidence": float(transcript_confidence or 0.0),
            "backend_name": "transcribe-soft-skip",
            "notes": "The last audio chunk was too unclear, so it was skipped without stopping the session.",
            "latency_ms": round((time.perf_counter() - started_at) * 1000),
        }

    return {
        "ok": True,
        "transcript_text": transcript_text,
        "transcript_confidence": float(transcript_confidence or 0.0),
        "backend_name": "recorded-audio-asr",
        "latency_ms": round((time.perf_counter() - started_at) * 1000),
    }
