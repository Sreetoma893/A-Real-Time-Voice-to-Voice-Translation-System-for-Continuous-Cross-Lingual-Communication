from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
import unicodedata
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class TranslationResult:
    text: str
    backend_name: str
    notes: str
    detected_source_language: str


LOCAL_PHRASE_MAPS = {
    ("bn", "en"): {
        "ami kal jabo": "I will go tomorrow.",
        "ami kal college jabo": "I will go to college tomorrow.",
        "ami kal college jabo but class hobe na": "I will go to college tomorrow, but there will be no class.",
        "hello ami kolkata theke bolchi": "Hello, I am speaking from Kolkata.",
        "ami bhalo": "I am fine.",
        "ami bhalo thanks": "I am fine, thanks.",
        "apni kemon achen": "How are you?",
    },
    ("en", "bn"): {
        "i will go tomorrow": "আমি কাল যাব।",
        "i am fine": "আমি ভালো আছি।",
        "how are you": "আপনি কেমন আছেন?",
    },
    ("en", "hi"): {
        "i will go tomorrow": "मैं कल जाऊँगा।",
        "i am fine": "मैं ठीक हूँ।",
    },
    ("hi", "en"): {
        "main kal jaunga": "I will go tomorrow.",
        "main theek hoon": "I am fine.",
    },
    ("as", "en"): {
        "moi kali jam": "I will go tomorrow.",
        "moi bhal achu": "I am fine.",
        "moi bhal asu": "I am fine.",
    },
    ("en", "as"): {
        "i will go tomorrow": "মই কালি যাম।",
        "i am fine": "মই ভাল আছোঁ।",
    },
}

ROMANIZED_NORMALIZATION = {
    "valo": "bhalo",
    "thnx": "thanks",
}

SCRIPT_TOKEN_MAPS = {
    "bn": {
        "ami": "আমি",
        "apni": "আপনি",
        "tumi": "তুমি",
        "kemon": "কেমন",
        "achen": "আছেন",
        "kal": "কাল",
        "jabo": "যাব",
        "college": "কলেজ",
        "class": "ক্লাস",
        "hobe": "হবে",
        "na": "না",
        "theke": "থেকে",
        "bolchi": "বলছি",
        "kolkata": "কলকাতা",
        "dhonnobad": "ধন্যবাদ",
        "nomoskar": "নমস্কার",
        "sahajjo": "সাহায্য",
        "boithok": "বৈঠক",
        "projokto": "প্রকল্প",
        "thamun": "থামুন",
        "bhalo": "ভালো",
        "sokal": "সকাল",
        "hello": "হ্যালো",
        "thanks": "ধন্যবাদ",
    },
    "hi": {
        "main": "मैं",
        "theek": "ठीक",
        "hoon": "हूँ",
        "namaste": "नमस्ते",
        "dhanyavaad": "धन्यवाद",
        "aap": "आप",
        "kripya": "कृपया",
        "madad": "मदद",
        "baithak": "बैठक",
        "pariyojana": "परियोजना",
        "kaksha": "कक्षा",
        "rukna": "रुकना",
        "accha": "अच्छा",
        "subah": "सुबह",
        "kal": "कल",
        "jaunga": "जाऊंगा",
        "jaoonga": "जाऊंगा",
    },
    "as": {
        "moi": "মই",
        "kali": "কালি",
        "jam": "যাম",
        "achu": "আছোঁ",
        "asu": "আছোঁ",
        "bhal": "ভাল",
        "nomoskar": "নমস্কাৰ",
        "dhanyabad": "ধন্যবাদ",
        "tumi": "তুমি",
        "sahajjo": "সহায়",
        "boithok": "বৈঠক",
        "prokolpo": "প্ৰকল্প",
        "bondho": "বন্ধ",
        "puwa": "পুৱা",
        "pora": "পৰা",
        "guwahati": "গুৱাহাটী",
    },
}


class IdentityTranslator:
    backend_name = "identity"

    def translate(self, text: str) -> TranslationResult:
        return TranslationResult(
            text=text,
            backend_name=self.backend_name,
            notes="Translation fallback returned the normalized source text.",
            detected_source_language="auto",
        )


class BridgeTranslator:
    backend_name = "bridge-rules"

    def __init__(self, first, second, pivot_language: str):
        self.first = first
        self.second = second
        self.pivot_language = pivot_language

    def translate(self, text: str) -> TranslationResult:
        first_result = self.first.translate(text)
        second_result = self.second.translate(first_result.text)
        return TranslationResult(
            text=second_result.text,
            backend_name=self.backend_name,
            notes=f"Translated through {self.pivot_language} bridge using local fallback rules.",
            detected_source_language="auto",
        )


class LexiconTranslator:
    backend_name = "lexicon"

    def __init__(self, lexicon_path: str, source_lang: str, target_lang: str):
        self.source_lang = source_lang
        self.target_lang = target_lang
        self.lexicon = self._load_lexicon(lexicon_path)

    def _load_lexicon(self, lexicon_path: str) -> dict[str, str]:
        path = Path(lexicon_path)
        if not path.exists():
            return {}

        with path.open("r", encoding="utf-8") as file:
            payload = json.load(file)

        key = f"{self.source_lang}->{self.target_lang}"
        bucket = payload.get(key, {})
        return {
            _repair_mojibake_text(str(source)): _repair_mojibake_text(str(target))
            for source, target in bucket.items()
        }

    def translate(self, text: str) -> TranslationResult:
        phrase = LOCAL_PHRASE_MAPS.get((self.source_lang, self.target_lang), {}).get(
            _canonical_phrase_key(text)
        )
        if phrase:
            return TranslationResult(
                text=phrase,
                backend_name="phrase-rules",
                notes="Matched a local bilingual phrase fallback.",
                detected_source_language="auto",
            )

        translated = []
        for token in re.findall(r"\s+|[^\s]+", _normalize_translation_text(text), re.UNICODE):
            if token.isspace():
                translated.append(token)
                continue

            prefix, core, suffix = _split_affixes(token)
            if not core:
                translated.append(token)
                continue

            translated_core = self.lexicon.get(core.lower(), self.lexicon.get(core, core))
            translated.append(f"{prefix}{translated_core}{suffix}")

        joined = "".join(translated).strip()
        if not joined:
            joined = text.strip()

        return TranslationResult(
            text=_sentence_case(joined),
            backend_name=self.backend_name,
            notes="Phrase-aware lexicon fallback used for translation.",
            detected_source_language="auto",
        )


def _normalize_translation_text(text: str) -> str:
    tokens = []
    for token in text.strip().split():
        lowered = token.lower()
        tokens.append(ROMANIZED_NORMALIZATION.get(lowered, lowered))
    return " ".join(tokens)


def _canonical_phrase_key(text: str) -> str:
    return _normalize_translation_text(text).strip().strip(".!?")


def _sentence_case(text: str) -> str:
    stripped = text.strip()
    if not stripped:
        return stripped
    return stripped[0].upper() + stripped[1:]


def _repair_mojibake_text(text: str) -> str:
    if not text:
        return text
    if "à" not in text and "Ã" not in text:
        return text
    try:
        return text.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return text


def _is_punctuation(char: str) -> bool:
    return unicodedata.category(char).startswith("P")


def _split_affixes(token: str) -> tuple[str, str, str]:
    start = 0
    end = len(token)

    while start < end and _is_punctuation(token[start]):
        start += 1
    while end > start and _is_punctuation(token[end - 1]):
        end -= 1

    return token[:start], token[start:end], token[end:]


def _render_target_script(text: str, target_lang: str) -> str:
    token_map = SCRIPT_TOKEN_MAPS.get(target_lang)
    if not token_map:
        return text

    converted = []
    for token in re.findall(r"\s+|[^\s]+", text, re.UNICODE):
        if token.isspace():
            converted.append(token)
            continue

        prefix, core, suffix = _split_affixes(token)
        if not core:
            converted.append(token)
            continue

        repaired_core = _repair_mojibake_text(core)
        converted_core = token_map.get(
            repaired_core.casefold(),
            token_map.get(repaired_core, repaired_core),
        )
        converted.append(f"{prefix}{converted_core}{suffix}")

    return "".join(converted)


class GoogleTranslateWebTranslator:
    backend_name = "google-translate-web"
    endpoint = "https://translate.googleapis.com/translate_a/single"
    fallback_lexicon_path = Path(__file__).resolve().parents[2] / "translation_lexicon.json"

    def __init__(self, timeout_seconds: float):
        self.timeout_seconds = timeout_seconds

    def translate(self, text: str, source_lang: str, target_lang: str) -> TranslationResult:
        normalized_text = text.strip()
        requested_source = source_lang or "auto"

        if not normalized_text:
            return TranslationResult(
                text="",
                backend_name="empty-input",
                notes="No text was provided for translation.",
                detected_source_language=requested_source,
            )

        if requested_source != "auto" and requested_source == target_lang:
            return TranslationResult(
                text=normalized_text,
                backend_name="identity",
                notes="Source and target languages match, so the input was returned unchanged.",
                detected_source_language=requested_source,
            )

        params = urllib.parse.urlencode(
            {
                "client": "gtx",
                "sl": requested_source,
                "tl": target_lang,
                "dt": "t",
                "dj": "1",
                "source": "input",
                "q": normalized_text,
            }
        )
        request = urllib.request.Request(
            f"{self.endpoint}?{params}",
            headers={
                "User-Agent": "Mozilla/5.0",
                "Accept": "application/json",
            },
        )

        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except Exception as exc:
            return self._fallback_translate(
                normalized_text,
                requested_source,
                target_lang,
                exc,
            )

        translated_text = "".join(
            sentence.get("trans", "")
            for sentence in payload.get("sentences", [])
        ).strip()
        detected_source = str(payload.get("src") or requested_source or "auto").strip()

        return "bn"
    if any(token in lowered for token in hindi_hints):
        return "hi"
    if any(token in lowered for token in assamese_hints):
        return "as"
    return "en"
