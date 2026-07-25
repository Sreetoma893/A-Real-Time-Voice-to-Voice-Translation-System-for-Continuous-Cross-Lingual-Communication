from __future__ import annotations

import json
from pathlib import Path


DEFAULT_MEMORY = {
    "preferred_translations": {},
}


def _repair_mojibake_text(text: str):
    if not isinstance(text, str):
        return text
    if "à" not in text and "Ã" not in text:
        return text
    try:
        return text.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return text


def _repair_loaded_payload(value):
    if isinstance(value, dict):
        return {
            _repair_mojibake_text(key): _repair_loaded_payload(item)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_repair_loaded_payload(item) for item in value]
    return _repair_mojibake_text(value)


class TranslationMemory:
    def __init__(self, path: str):
        self.path = Path(path)
        self.data = self._load()

    def _load(self) -> dict:
        if not self.path.exists():
            return DEFAULT_MEMORY.copy()

        try:
            with self.path.open("r", encoding="utf-8") as file:
                loaded = json.load(file)
        except json.JSONDecodeError:
            backup_path = self.path.with_suffix(f"{self.path.suffix}.broken")
            try:
                self.path.replace(backup_path)
            except OSError:
                pass
            return DEFAULT_MEMORY.copy()

        merged = DEFAULT_MEMORY.copy()
        merged.update(_repair_loaded_payload(loaded))
        return merged

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("w", encoding="utf-8") as file:
            json.dump(self.data, file, indent=2, ensure_ascii=False)

    def remember_translation(self, pair_key: str, source_text: str, translated_text: str) -> None:
        pair_key = pair_key.strip()
        source_text = source_text.strip()
        translated_text = translated_text.strip()
        if not pair_key or not source_text or not translated_text:
            return

        preferred = self.data.setdefault("preferred_translations", {})
        bucket = preferred.setdefault(pair_key, {})
        bucket[source_text] = translated_text

    def preferred_translation(self, pair_key: str, source_text: str) -> str | None:
        bucket = self.data.get("preferred_translations", {}).get(pair_key, {})
        if not bucket:
            return None
        return bucket.get(source_text.strip())

    def pair_keys_for_target(self, target_lang: str) -> list[str]:
        suffix = f"->{target_lang.strip()}"
        return [
            pair_key
            for pair_key in self.data.get("preferred_translations", {})
            if pair_key.endswith(suffix)
        ]
