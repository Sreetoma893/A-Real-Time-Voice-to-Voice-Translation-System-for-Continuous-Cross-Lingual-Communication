from __future__ import annotations

import argparse
import sys

from .config import DEFAULT_CONFIG
from .service import remember_translation_request, translate_request


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Online translator CLI with internet-backed translation.",
    )
    parser.add_argument("--text", help="Translate one line of text and exit.")
    parser.add_argument(
        "--source-lang",
        default=DEFAULT_CONFIG.default_source_lang,
        help="Source language code, or auto.",
    )
    parser.add_argument(
        "--target-lang",
        default=DEFAULT_CONFIG.default_target_lang,
        help="Target language code.",
    )
    parser.add_argument(
        "--remember-source",
        help="Save a corrected translation for this source text.",
    )
    parser.add_argument(
        "--remember-translation",
        help="Correct translation to save in local memory.",
    )
    return parser.parse_args()


def safe_console_text(text: str) -> str:
    return text


def configure_console() -> None:
    for stream_name in ("stdout", "stderr"):
        stream = getattr(sys, stream_name, None)
        if stream is not None and hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")


def render_translation(payload: dict) -> None:
    print("Input:", safe_console_text(payload.get("normalized_text", "")))
    print("Source language:", payload.get("source_language", "auto"))
    print("Target language:", payload.get("target_language", "en"))
    print("Translation:", safe_console_text(payload.get("translated_text", "")))
    print("Backend:", payload.get("backend_name", "unknown"))
    print("Notes:", payload.get("notes", ""))
    print(f"Latency: {payload.get('latency_ms', 0)} ms")


def run_interactive(source_lang: str, target_lang: str) -> None:
    print("\nNeuralBridge Online Translator Started")
    print("Internet-backed translation is enabled.")
    print("Type a sentence to translate, or type 'stop' to exit.\n")

    while True:
        text = input("You: ").strip()
        if not text:
            continue
        if text.lower() in DEFAULT_CONFIG.supported_commands:
            print("Program stopped")
            break

        payload = translate_request(text, source_lang, target_lang)
        if not payload.get("ok", False):
            print(payload.get("error", "Translation failed."))
            continue
        render_translation(payload)
        print()


def run() -> None:
    configure_console()
    args = parse_args()

    if args.remember_source or args.remember_translation:
        response = remember_translation_request(
            args.remember_source or "",
            args.remember_translation or "",
            args.source_lang,
            args.target_lang,
        )
        print(response["notes"])
        return

    if args.text:
        payload = translate_request(args.text, args.source_lang, args.target_lang)
        if not payload.get("ok", False):
            raise RuntimeError(payload.get("error", "Translation failed."))
        render_translation(payload)
        return

    run_interactive(args.source_lang, args.target_lang)
