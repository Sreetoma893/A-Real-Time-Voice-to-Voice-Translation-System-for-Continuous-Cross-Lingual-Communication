from __future__ import annotations

import urllib.parse
import urllib.request
from dataclasses import dataclass
from urllib.error import HTTPError, URLError


@dataclass(frozen=True)
class TTSResult:
    audio_bytes: bytes
    mime_type: str
    backend_name: str
    resolved_language: str
    notes: str


class GoogleTranslateWebTTS:
    backend_name = "google-translate-tts"
    endpoint = "https://translate.google.com/translate_tts"

    # Google Translate TTS does not reliably support Assamese, so we fall back
    # to Bengali, which can still read Assamese script reasonably well.
    language_fallbacks = {
        "as": "bn",
    }

    def __init__(self, timeout_seconds: float):
        self.timeout_seconds = timeout_seconds

    def synthesize(self, text: str, target_lang: str) -> TTSResult:
        normalized_text = " ".join(text.strip().split())
        if not normalized_text:
            raise RuntimeError("No text was provided for speech synthesis.")

        resolved_language = self.language_fallbacks.get(target_lang, target_lang)
        audio_bytes = b"".join(
            self._fetch_tts_chunk(chunk, resolved_language)
            for chunk in self._chunk_text(normalized_text)
        )
        if not audio_bytes:
            raise RuntimeError("The speech service returned empty audio.")

        notes = "Generated online speech with the Google Translate TTS web endpoint."
        if resolved_language != target_lang:
            notes = (
                f"Generated speech with {resolved_language} voice fallback because "
                f"{target_lang} voice support is limited."
            )

        return TTSResult(
            audio_bytes=audio_bytes,
            mime_type="audio/mpeg",
            backend_name=self.backend_name,
            resolved_language=resolved_language,
            notes=notes,
        )

    def _chunk_text(self, text: str, chunk_size: int = 180) -> list[str]:
        words = text.split()
        if not words:
            return []

        chunks: list[str] = []
        current: list[str] = []
        current_length = 0
        for word in words:
            extra = len(word) + (1 if current else 0)
            if current and current_length + extra > chunk_size:
                chunks.append(" ".join(current))
                current = [word]
                current_length = len(word)
                continue

            current.append(word)
            current_length += extra

        if current:
            chunks.append(" ".join(current))
        return chunks

    def _fetch_tts_chunk(self, text: str, resolved_language: str) -> bytes:
        params = urllib.parse.urlencode(
            {
                "ie": "UTF-8",
                "client": "tw-ob",
                "q": text,
                "tl": resolved_language,
            }
        )
        request = urllib.request.Request(
            f"{self.endpoint}?{params}",
            headers={
                "User-Agent": "Mozilla/5.0",
                "Referer": "https://translate.google.com/",
            },
        )

        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                return response.read()
        except HTTPError as error:
            raise RuntimeError(
                f"The online speech service rejected the request with status {error.code}."
            ) from error
        except URLError as error:
            raise RuntimeError(
                "The online speech service could not be reached. Check your internet connection."
            ) from error
