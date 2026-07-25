from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
WEBAPP_ROOT = PROJECT_ROOT / "online_translator" / "webapp"


@dataclass(frozen=True)
class AppConfig:
    host: str = os.getenv("ONLINE_TRANSLATOR_HOST", "0.0.0.0")
    port: int = int(os.getenv("ONLINE_TRANSLATOR_PORT", "8010"))
    certfile: str = os.getenv("ONLINE_TRANSLATOR_CERTFILE", "")
    keyfile: str = os.getenv("ONLINE_TRANSLATOR_KEYFILE", "")
    request_timeout_seconds: float = 12.0
    translation_memory_path: str = str(PROJECT_ROOT / "translation_memory_online.json")
    default_source_lang: str = "auto"
    default_target_lang: str = "hi"
    supported_commands: tuple[str, ...] = ("stop", "exit")


DEFAULT_CONFIG = AppConfig()
