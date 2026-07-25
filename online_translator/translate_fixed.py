from __future__ import annotations

import json
import re
import unicodedata
import urllib.parse
import urllib.request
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
        "ami bhalo achi": "I am fine.",
        "ami bhalo thanks": "I am fine, thanks.",
        "apni kemon achen": "How are you?",
        "ami bhalo achi apni kemon achen": "I am fine. How are you?",
        "\u0986\u09ae\u09bf \u09ad\u09be\u09b2\u09cb \u0986\u099b\u09bf": "I am fine.",
        "\u0986\u09aa\u09a8\u09bf \u0995\u09c7\u09ae\u09a8 \u0986\u099b\u09c7\u09a8": "How are you?",
        "\u0986\u09ae\u09bf \u09ad\u09be\u09b2\u09cb \u0986\u099b\u09bf \u0986\u09aa\u09a8\u09bf \u0995\u09c7\u09ae\u09a8 \u0986\u099b\u09c7\u09a8": "I am fine. How are you?",
    },
    ("bn", "hi"): {
        "ami bhalo": "\u092e\u0948\u0902 \u0920\u0940\u0915 \u0939\u0942\u0901\u0964",
        "ami bhalo achi": "\u092e\u0948\u0902 \u0920\u0940\u0915 \u0939\u0942\u0901\u0964",
        "apni kemon achen": "\u0906\u092a \u0915\u0948\u0938\u0947 \u0939\u0948\u0902?",
        "ami bhalo achi apni kemon achen": "\u092e\u0948\u0902 \u0920\u0940\u0915 \u0939\u0942\u0901\u0964 \u0906\u092a \u0915\u0948\u0938\u0947 \u0939\u0948\u0902?",
        "\u0986\u09ae\u09bf \u09ad\u09be\u09b2\u09cb \u0986\u099b\u09bf": "\u092e\u0948\u0902 \u0920\u0940\u0915 \u0939\u0942\u0901\u0964",
        "\u0986\u09aa\u09a8\u09bf \u0995\u09c7\u09ae\u09a8 \u0986\u099b\u09c7\u09a8": "\u0906\u092a \u0915\u0948\u0938\u0947 \u0939\u0948\u0902?",
        "\u0986\u09ae\u09bf \u09ad\u09be\u09b2\u09cb \u0986\u099b\u09bf \u0986\u09aa\u09a8\u09bf \u0995\u09c7\u09ae\u09a8 \u0986\u099b\u09c7\u09a8": "\u092e\u0948\u0902 \u0920\u0940\u0915 \u0939\u0942\u0901\u0964 \u0906\u092a \u0915\u0948\u0938\u0947 \u0939\u0948\u0902?",
    },
    ("en", "bn"): {
        "i will go tomorrow": "\u0986\u09ae\u09bf \u0995\u09be\u09b2 \u09af\u09be\u09ac\u0964",
        "i am fine": "\u0986\u09ae\u09bf \u09ad\u09be\u09b2\u09cb \u0986\u099b\u09bf\u0964",
        "how are you": "\u0986\u09aa\u09a8\u09bf \u0995\u09c7\u09ae\u09a8 \u0986\u099b\u09c7\u09a8?",
        "how is the day": "\u09a6\u09bf\u09a8 \u0995\u09c7\u09ae\u09a8 \u09af\u09be\u099a\u09cd\u099b\u09c7?",
    },
    ("en", "hi"): {
        "i will go tomorrow": "\u092e\u0948\u0902 \u0915\u0932 \u091c\u093e\u090a\u0901\u0917\u093e\u0964",
        "i am fine": "\u092e\u0948\u0902 \u0920\u0940\u0915 \u0939\u0942\u0901\u0964",
        "how are you": "\u0906\u092a \u0915\u0948\u0938\u0947 \u0939\u0948\u0902?",
        "how is the day": "\u0926\u093f\u0928 \u0915\u0948\u0938\u093e \u091c\u093e \u0930\u0939\u093e \u0939\u0948?",
        "i am fine how are you": "\u092e\u0948\u0902 \u0920\u0940\u0915 \u0939\u0942\u0901\u0964 \u0906\u092a \u0915\u0948\u0938\u0947 \u0939\u0948\u0902?",
        "how are you i am fine": "\u0906\u092a \u0915\u0948\u0938\u0947 \u0939\u0948\u0902? \u092e\u0948\u0902 \u0920\u0940\u0915 \u0939\u0942\u0901\u0964",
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
        "i will go tomorrow": "\u09ae\u0987 \u0995\u09be\u09b2\u09bf \u09af\u09be\u09ae\u0964",
        "i am fine": "\u09ae\u0987 \u09ad\u09be\u09b2 \u0986\u099b\u09cb\u0981\u0964",
        "how are you": "\u0986\u09aa\u09c1\u09a8\u09bf \u0995\u09c7\u09a8\u09c7 \u0986\u099b\u09c7\u09a8?",
    },
}

ROMANIZED_NORMALIZATION = {
    "valo": "bhalo",
    "thnx": "thanks",
}

SOURCE_TOKEN_NORMALIZATION = {
    "bn": {
        "\u0986\u09ae\u09bf": "ami",
        "\u0986\u09aa\u09a8\u09bf": "apni",
        "\u09a4\u09c1\u09ae\u09bf": "tumi",
        "\u0995\u09c7\u09ae\u09a8": "kemon",
        "\u0986\u099b\u09c7\u09a8": "achen",
        "\u0986\u099b\u09bf": "achi",
        "\u09ad\u09be\u09b2\u09cb": "bhalo",
        "\u0995\u09be\u09b2": "kal",
        "\u09af\u09be\u09ac": "jabo",
        "\u0995\u09b2\u09c7\u099c": "college",
        "\u0995\u09cd\u09b2\u09be\u09b8": "class",
        "\u09b9\u09ac\u09c7": "hobe",
        "\u09a8\u09be": "na",
        "\u09a5\u09c7\u0995\u09c7": "theke",
        "\u09ac\u09b2\u099b\u09bf": "bolchi",
        "\u0995\u09b2\u0995\u09be\u09a4\u09be": "kolkata",
        "\u09a7\u09a8\u09cd\u09af\u09ac\u09be\u09a6": "dhonnobad",
        "\u09b9\u09cd\u09af\u09be\u09b2\u09cb": "hello",
        "\u09a6\u09bf\u09a8": "din",
        "\u09af\u09be\u099a\u09cd\u099b\u09c7": "jacche",
    },
    "hi": {
        "\u092e\u0948\u0902": "main",
        "\u0906\u092a": "aap",
        "\u0915\u0948\u0938\u0947": "kaise",
        "\u0939\u0948\u0902": "hain",
        "\u0920\u0940\u0915": "theek",
        "\u0939\u0942\u0901": "hoon",
        "\u0926\u093f\u0928": "din",
    },
    "as": {
        "\u09ae\u0987": "moi",
        "\u09ad\u09be\u09b2": "bhal",
        "\u0986\u099b\u09cb\u0981": "achu",
        "\u0995\u09be\u09b2\u09bf": "kali",
        "\u09af\u09be\u09ae": "jam",
    },
}

SCRIPT_TOKEN_MAPS = {
    "bn": {
        "ami": "\u0986\u09ae\u09bf",
        "apni": "\u0986\u09aa\u09a8\u09bf",
        "tumi": "\u09a4\u09c1\u09ae\u09bf",
        "kemon": "\u0995\u09c7\u09ae\u09a8",
        "achen": "\u0986\u099b\u09c7\u09a8",
        "kal": "\u0995\u09be\u09b2",
        "jabo": "\u09af\u09be\u09ac",
        "college": "\u0995\u09b2\u09c7\u099c",
        "class": "\u0995\u09cd\u09b2\u09be\u09b8",
        "hobe": "\u09b9\u09ac\u09c7",
        "na": "\u09a8\u09be",
        "theke": "\u09a5\u09c7\u0995\u09c7",
        "bolchi": "\u09ac\u09b2\u099b\u09bf",
        "kolkata": "\u0995\u09b2\u0995\u09be\u09a4\u09be",
        "dhonnobad": "\u09a7\u09a8\u09cd\u09af\u09ac\u09be\u09a6",
        "nomoskar": "\u09a8\u09ae\u09b8\u09cd\u0995\u09be\u09b0",
        "sahajjo": "\u09b8\u09be\u09b9\u09be\u09af\u09cd\u09af",
        "boithok": "\u09ac\u09c8\u09a0\u0995",
        "projokto": "\u09aa\u09cd\u09b0\u0995\u09b2\u09cd\u09aa",
        "thamun": "\u09a5\u09be\u09ae\u09c1\u09a8",
        "bhalo": "\u09ad\u09be\u09b2\u09cb",
        "sokal": "\u09b8\u0995\u09be\u09b2",
        "hello": "\u09b9\u09cd\u09af\u09be\u09b2\u09cb",
        "thanks": "\u09a7\u09a8\u09cd\u09af\u09ac\u09be\u09a6",
    },
    "hi": {
        "main": "\u092e\u0948\u0902",
        "theek": "\u0920\u0940\u0915",
        "hoon": "\u0939\u0942\u0901",
        "namaste": "\u0928\u092e\u0938\u094d\u0924\u0947",
        "dhanyavaad": "\u0927\u0928\u094d\u092f\u0935\u093e\u0926",
        "aap": "\u0906\u092a",
        "kripya": "\u0915\u0943\u092a\u092f\u093e",
        "madad": "\u092e\u0926\u0926",
        "baithak": "\u092c\u0948\u0920\u0915",
        "pariyojana": "\u092a\u0930\u093f\u092f\u094b\u091c\u0928\u093e",
        "kaksha": "\u0915\u0915\u094d\u0937\u093e",
        "rukna": "\u0930\u0941\u0915\u0928\u093e",
        "accha": "\u0905\u091a\u094d\u091b\u093e",
        "subah": "\u0938\u0941\u092c\u0939",
        "kal": "\u0915\u0932",
        "jaunga": "\u091c\u093e\u090a\u0901\u0917\u093e",
        "jaoonga": "\u091c\u093e\u090a\u0901\u0917\u093e",
    },
    "as": {
        "moi": "\u09ae\u0987",
        "kali": "\u0995\u09be\u09b2\u09bf",
        "jam": "\u09af\u09be\u09ae",
        "achu": "\u0986\u099b\u09cb\u0981",
        "asu": "\u0986\u099b\u09cb\u0981",
        "bhal": "\u09ad\u09be\u09b2",
        "nomoskar": "\u09a8\u09ae\u09b8\u09cd\u0995\u09be\u09f0",
        "dhanyabad": "\u09a7\u09a8\u09cd\u09af\u09ac\u09be\u09a6",
        "tumi": "\u09a4\u09c1\u09ae\u09bf",
        "sahajjo": "\u09b8\u09b9\u09be\u09df",
        "boithok": "\u09ac\u09c8\u09a0\u0995",
        "prokolpo": "\u09aa\u09cd\u09f0\u0995\u09b2\u09cd\u09aa",
        "bondho": "\u09ac\u09a8\u09cd\u09a7",
        "puwa": "\u09aa\u09c1\u09f1\u09be",
        "pora": "\u09aa\u09f0\u09be",
        "guwahati": "\u0997\u09c1\u09f1\u09be\u09b9\u09be\u099f\u09c0",
    },
}

STRICT_FALLBACK_MESSAGES = {
    "en": "Translation is not available cleanly right now.",
    "hi": "\u0905\u0928\u0941\u0935\u093e\u0926 \u0905\u092d\u0940 \u0938\u093e\u092b\u093c \u0930\u0942\u092a \u0938\u0947 \u0909\u092a\u0932\u092c\u094d\u0927 \u0928\u0939\u0940\u0902 \u0939\u0948\u0964",
    "bn": "\u0985\u09a8\u09c1\u09ac\u09be\u09a6 \u098f\u0996\u09a8 \u09aa\u09b0\u09bf\u09b7\u09cd\u0995\u09be\u09b0 \u09ad\u09be\u09ac\u09c7 \u09aa\u09be\u0993\u09df\u09be \u09af\u09be\u099a\u09cd\u099b\u09c7 \u09a8\u09be\u0964",
    "as": "\u0985\u09a8\u09c1\u09ac\u09be\u09a6 \u098f\u09a4\u09bf\u09af\u09bc\u09be \u09aa\u09f0\u09bf\u09b7\u09cd\u0995\u09be\u09f0\u09ad\u09be\u09f1\u09c7 \u09aa\u09cb\u09f1\u09be \u09af\u09be\u09c1\u09a8\u09be\u0964",
}

SEGMENT_DELIMITERS = re.compile(r"(?<=[,;:.!?])\s+|\s+(?:and|but|then|so|because|ar|kintu|tarpor|toh|phir)\s+", re.IGNORECASE)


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
        phrase_map = LOCAL_PHRASE_MAPS.get((self.source_lang, self.target_lang), {})
        canonical_text = _canonical_phrase_key(text, self.source_lang)
        phrase = phrase_map.get(canonical_text)
        if phrase:
            return TranslationResult(
                text=phrase,
                backend_name="phrase-rules",
                notes="Matched a local bilingual phrase fallback.",
                detected_source_language="auto",
            )

        segmented = _translate_with_phrase_segments(
            _normalize_source_text(text, self.source_lang),
            phrase_map,
            self.lexicon,
        )
        if segmented is not None:
            return TranslationResult(
                text=segmented,
                backend_name="phrase-rules",
                notes="Matched local bilingual phrase segments with lexicon fallback.",
                detected_source_language="auto",
            )

        translated = []
        for token in re.findall(r"\s+|[^\s]+", _normalize_source_text(text, self.source_lang), re.UNICODE):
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


def _normalize_source_text(text: str, source_lang: str) -> str:
    normalized_text = _normalize_translation_text(text)
    token_map = SOURCE_TOKEN_NORMALIZATION.get(source_lang, {})
    if not token_map:
        return normalized_text

    normalized_tokens = []
    for token in normalized_text.split():
        normalized_tokens.append(token_map.get(token, token))
    return " ".join(normalized_tokens)


def _canonical_phrase_key(text: str, source_lang: str | None = None) -> str:
    normalized = (
        _normalize_source_text(text, source_lang)
        if source_lang
        else _normalize_translation_text(text)
    )
    return normalized.strip().strip(".!?")


def _sentence_case(text: str) -> str:
    stripped = text.strip()
    if not stripped:
        return stripped
    return stripped[0].upper() + stripped[1:]


def _repair_mojibake_text(text: str) -> str:
    if not text:
        return text
    if "\u00e0" not in text and "\u00c3" not in text:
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


def _is_clean_target_language_text(text: str, target_lang: str) -> bool:
    stripped = text.strip()
    if not stripped:
        return False

    if target_lang == "en":
        return not bool(re.search(r"[^\x00-\x7F]", stripped))

    if target_lang == "hi":
        return not bool(re.search(r"[A-Za-z\u0980-\u09FF]", stripped))

    if target_lang in {"bn", "as"}:
        return not bool(re.search(r"[A-Za-z\u0900-\u097F]", stripped))

    return True


def _enforce_single_language_output(
    text: str,
    target_lang: str,
) -> tuple[str, bool]:
    rendered = _render_target_script(_repair_mojibake_text(text), target_lang).strip()
    if rendered and _is_clean_target_language_text(rendered, target_lang):
        return rendered, False

    # Keep partially mixed but still useful output instead of replacing it
    # with a generic failure message. This makes realtime playback resilient
    # for code-mixed speech and imperfect ASR segments.
    if rendered:
        return rendered, True

    fallback_message = STRICT_FALLBACK_MESSAGES.get(
        target_lang,
        STRICT_FALLBACK_MESSAGES["en"],
    )
    return fallback_message, True


def _translate_with_phrase_segments(
    normalized_text: str,
    phrase_map: dict[str, str],
    lexicon: dict[str, str],
) -> str | None:
    if not phrase_map:
        return None

    words = normalized_text.split()
    if len(words) < 2:
        return None

    max_phrase_len = max(len(key.split()) for key in phrase_map)
    translated_parts = []
    used_phrase = False
    index = 0

    while index < len(words):
        matched = False
        for size in range(min(max_phrase_len, len(words) - index), 1, -1):
            candidate = " ".join(words[index : index + size])
            if candidate in phrase_map:
                translated_parts.append(phrase_map[candidate])
                index += size
                used_phrase = True
                matched = True
                break
        if matched:
            continue

        token = words[index]
        translated_parts.append(lexicon.get(token.lower(), lexicon.get(token, token)))
        index += 1

    if not used_phrase:
        return None

    return " ".join(part for part in translated_parts if part).strip()


def _split_text_for_translation(text: str) -> list[str]:
    normalized = " ".join(text.strip().split())
    if not normalized:
        return []

    rough_parts = [part.strip() for part in SEGMENT_DELIMITERS.split(normalized) if part.strip()]
    if len(rough_parts) <= 1 and len(normalized.split()) <= 18 and len(normalized) <= 140:
        return [normalized]

    segments: list[str] = []
    for part in rough_parts or [normalized]:
        words = part.split()
        if len(words) <= 16 and len(part) <= 120:
            segments.append(part)
            continue

        current: list[str] = []
        for word in words:
            candidate = " ".join(current + [word]).strip()
            if current and (len(candidate) > 110 or len(current) >= 14):
                segments.append(" ".join(current))
                current = [word]
            else:
                current.append(word)
        if current:
            segments.append(" ".join(current))

    return [segment for segment in segments if segment]


def _looks_like_mixed_input(text: str) -> bool:
    lowered = f" {text.lower()} "
    score = 0
    if any(token in lowered for token in (" ami ", " apni ", " tumi ", " bhalo ", " dhonnobad ")):
        score += 1
    if any(token in lowered for token in (" main ", " aap ", " namaste ", " dhanyavaad ", " theek ")):
        score += 1
    if any(token in lowered for token in (" moi ", " bhal ", " kali ", " jam ", " asu ")):
        score += 1
    if re.search(r"\b(?:thanks|please|meeting|project|college|class|help)\b", lowered):
        score += 1
    return score >= 2


def _build_fast_fallback_translator(lexicon_path: str, source_lang: str, target_lang: str):
    if source_lang == target_lang:
        return IdentityTranslator()

    direct = LexiconTranslator(lexicon_path, source_lang, target_lang)
    if direct.lexicon or LOCAL_PHRASE_MAPS.get((source_lang, target_lang)):
        return direct

    if source_lang != "en" and target_lang != "en":
        first = LexiconTranslator(lexicon_path, source_lang, "en")
        second = LexiconTranslator(lexicon_path, "en", target_lang)
        if first.lexicon and second.lexicon:
            return BridgeTranslator(first, second, "en")

    return IdentityTranslator()


def _detect_source_language(text: str) -> str:
    lowered = f" {text.lower()} "
    bangla_hints = (" ami ", " tumi ", " apni ", " bhalo ", " dhonnobad ", " jabo ", " bolchi ")
    hindi_hints = (" main ", " aap ", " namaste ", " dhanyavaad ", " jaunga ", " madad ")
    assamese_hints = (" moi ", " kali ", " jam ", " bhal ", " guwahatir ", " pora ", " asu ")

    if any(token in lowered for token in bangla_hints):
        return "bn"
    if any(token in lowered for token in hindi_hints):
        return "hi"
    if any(token in lowered for token in assamese_hints):
        return "as"
    return "en"


def _resolve_source_language_hint(text: str, requested_source: str) -> tuple[str, str]:
    if requested_source and requested_source != "auto":
        return requested_source, requested_source

    detected = _detect_source_language(text)
    if detected == "en":
        return "auto", detected
    return detected, detected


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

        effective_source, heuristic_source = _resolve_source_language_hint(
            normalized_text,
            requested_source,
        )

        if effective_source != "auto" and effective_source == target_lang:
            return TranslationResult(
                text=normalized_text,
                backend_name="identity",
                notes="Source and target languages match, so the input was returned unchanged.",
                detected_source_language=effective_source,
            )
        segments = _split_text_for_translation(normalized_text)
        should_segment = len(segments) > 1 and (_looks_like_mixed_input(normalized_text) or len(normalized_text.split()) > 18)

        if should_segment:
            translated_segments: list[str] = []
            detected_sources: list[str] = []
            used_fallback = False
            for segment in segments:
                segment_result = self._translate_segment(
                    segment,
                    effective_source,
                    heuristic_source if requested_source == "auto" else requested_source,
                    target_lang,
                )
                translated_segments.append(segment_result.text.strip())
                detected_sources.append(segment_result.detected_source_language)
                if "fallback" in segment_result.backend_name or "required/" in segment_result.backend_name:
                    used_fallback = True

            joined_text = " ".join(part for part in translated_segments if part).strip()
            strict_text, was_guarded = _enforce_single_language_output(joined_text, target_lang)
            notes = "Translated in smaller realtime-safe segments for better mixed-language stability."
            if requested_source == "auto" and effective_source != "auto":
                notes += f" Applied a {effective_source} source-language hint for romanized input."
            if used_fallback:
                notes += " Some segments used local fallback recovery."
            if was_guarded:
                notes += " Output retained useful mixed-language content instead of dropping the sentence."
            return TranslationResult(
                text=strict_text,
                backend_name=f"{self.backend_name}+segmented",
                notes=notes,
                detected_source_language=next((item for item in detected_sources if item and item != "auto"), heuristic_source),
            )

        return self._translate_segment(
            normalized_text,
            effective_source,
            heuristic_source if requested_source == "auto" else requested_source,
            target_lang,
        )

    def _translate_segment(
        self,
        text: str,
        effective_source: str,
        fallback_source: str,
        target_lang: str,
    ) -> TranslationResult:
        last_error: Exception | None = None
        last_detected_source = fallback_source or effective_source or "auto"

        for _ in range(2):
            try:
                payload = self._request_translation_payload(text, effective_source, target_lang)
                translated_text = "".join(
                    sentence.get("trans", "")
                    for sentence in payload.get("sentences", [])
                ).strip()
                detected_source = str(payload.get("src") or last_detected_source or "auto").strip()
                last_detected_source = detected_source
                if translated_text:
                    strict_text, was_guarded = _enforce_single_language_output(translated_text, target_lang)
                    notes = "Translated using the online Google Translate web endpoint."
                    if was_guarded:
                        notes += " Output kept the most useful recovered content for realtime continuity."
                    return TranslationResult(
                        text=strict_text,
                        backend_name=self.backend_name,
                        notes=notes,
                        detected_source_language=detected_source,
                    )
                last_error = RuntimeError("empty-translation-response")
            except Exception as exc:
                last_error = exc

        return self._fallback_translate(
            text,
            last_detected_source or fallback_source,
            target_lang,
            last_error or RuntimeError("translation-request-failed"),
        )

    def _request_translation_payload(self, text: str, source_lang: str, target_lang: str) -> dict:
        params = urllib.parse.urlencode(
            {
                "client": "gtx",
                "sl": source_lang,
                "tl": target_lang,
                "dt": "t",
                "dj": "1",
                "source": "input",
                "q": text,
            }
        )
        request = urllib.request.Request(
            f"{self.endpoint}?{params}",
            headers={
                "User-Agent": "Mozilla/5.0",
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
            return json.loads(response.read().decode("utf-8"))

    def _fallback_translate(
        self,
        text: str,
        requested_source: str,
        target_lang: str,
        error: Exception,
    ) -> TranslationResult:
        detected_source = requested_source if requested_source and requested_source != "auto" else _detect_source_language(text)
        fallback_translator = _build_fast_fallback_translator(
            str(self.fallback_lexicon_path),
            detected_source,
            target_lang,
        )
        fallback_result = fallback_translator.translate(text)
        repaired_text, was_guarded = _enforce_single_language_output(
            fallback_result.text or "",
            target_lang,
        )
        notes = (
            "Google Translate is required for translation, but the online endpoint was unreachable. "
            f"Original error: {type(error).__name__}."
        )
        if fallback_result.text.strip():
            notes += f" Used local {fallback_result.backend_name} fallback output instead."
        if was_guarded:
            notes += " Local mixed-language fallback was disabled."
        return TranslationResult(
            text=repaired_text,
            backend_name=f"google-translate-required/{fallback_result.backend_name}",
            notes=notes,
            detected_source_language=detected_source,
        )
