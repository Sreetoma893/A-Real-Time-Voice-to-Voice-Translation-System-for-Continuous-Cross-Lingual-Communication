from __future__ import annotations

import json
import socket
import ssl
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

from .config import DEFAULT_CONFIG, WEBAPP_ROOT
from .service import (
    remember_translation_request,
    transcribe_request,
    transcribe_translate_request,
    translate_request,
)
from .tts import GoogleTranslateWebTTS


_TTS = GoogleTranslateWebTTS(DEFAULT_CONFIG.request_timeout_seconds)


class WebAppHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, directory: str, **kwargs):
        super().__init__(*args, directory=directory, **kwargs)

    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type, X-Source-Lang, X-Target-Lang",
        )
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.end_headers()

    def do_POST(self) -> None:
        try:
            if self.path == "/api/translate":
                content_length = int(self.headers.get("Content-Length", "0"))
                payload = json.loads(self.rfile.read(content_length) or b"{}")
                text = str(payload.get("text", "")).strip()
                source_lang = str(payload.get("source_lang", "auto")).strip() or "auto"
                target_lang = str(payload.get("target_lang", "en")).strip() or "en"
                response = translate_request(text, source_lang, target_lang)
                self._send_json(response, 200 if response.get("ok", False) else 400)
                return

            if self.path == "/api/remember-translation":
                content_length = int(self.headers.get("Content-Length", "0"))
                payload = json.loads(self.rfile.read(content_length) or b"{}")
                source_text = str(payload.get("source_text", "")).strip()
                corrected_translation = str(payload.get("corrected_translation", "")).strip()
                source_lang = str(payload.get("source_lang", "auto")).strip() or "auto"
                target_lang = str(payload.get("target_lang", "en")).strip() or "en"
                response = remember_translation_request(
                    source_text,
                    corrected_translation,
                    source_lang,
                    target_lang,
                )
                self._send_json(response, 200)
                return

            if self.path == "/api/transcribe-translate":
                content_length = int(self.headers.get("Content-Length", "0"))
                audio_bytes = self.rfile.read(content_length)
                source_lang = str(self.headers.get("X-Source-Lang", "auto")).strip() or "auto"
                target_lang = str(self.headers.get("X-Target-Lang", "en")).strip() or "en"
                response = transcribe_translate_request(audio_bytes, source_lang, target_lang)
                self._send_json(response, 200 if response.get("ok", False) else 400)
                return

            if self.path == "/api/transcribe":
                content_length = int(self.headers.get("Content-Length", "0"))
                audio_bytes = self.rfile.read(content_length)
                source_lang = str(self.headers.get("X-Source-Lang", "auto")).strip() or "auto"
                response = transcribe_request(audio_bytes, source_lang)
                self._send_json(response, 200 if response.get("ok", False) else 400)
                return

            if self.path == "/api/tts":
                content_length = int(self.headers.get("Content-Length", "0"))
                payload = json.loads(self.rfile.read(content_length) or b"{}")
                text = str(payload.get("text", "")).strip()
                target_lang = str(payload.get("target_lang", "en")).strip() or "en"
                tts_result = _TTS.synthesize(text, target_lang)
                self.send_response(200)
                self.send_header("Content-Type", tts_result.mime_type)
                self.send_header("Content-Length", str(len(tts_result.audio_bytes)))
                self.send_header("X-TTS-Backend", tts_result.backend_name)
                self.send_header("X-TTS-Language", tts_result.resolved_language)
                self.send_header("X-TTS-Notes", self._safe_header_value(tts_result.notes))
                self.end_headers()
                self.wfile.write(tts_result.audio_bytes)
                return

            self.send_error(404, "Not found")
        except Exception as exc:
            self._send_json(
                {
                    "ok": False,
                    "error": str(exc),
                    "backend_name": "server-error",
                },
                500,
            )

    def _send_json(self, payload: dict, status_code: int) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _safe_header_value(self, value: str, limit: int = 180) -> str:
        sanitized = " ".join(str(value).replace("\r", " ").replace("\n", " ").split())
        return sanitized[:limit]


def run() -> None:
    handler = lambda *args, **kwargs: WebAppHandler(
        *args,
        directory=str(WEBAPP_ROOT),
        **kwargs,
    )
    server = ThreadingHTTPServer((DEFAULT_CONFIG.host, DEFAULT_CONFIG.port), handler)
    scheme = "http"
    if DEFAULT_CONFIG.certfile and DEFAULT_CONFIG.keyfile:
        cert_path = Path(DEFAULT_CONFIG.certfile)
        key_path = Path(DEFAULT_CONFIG.keyfile)
        if not cert_path.exists():
            raise FileNotFoundError(f"Certificate file was not found: {cert_path}")
        if not key_path.exists():
            raise FileNotFoundError(f"Key file was not found: {key_path}")

        ssl_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ssl_context.load_cert_chain(certfile=str(cert_path), keyfile=str(key_path))
        server.socket = ssl_context.wrap_socket(server.socket, server_side=True)
        scheme = "https"

    print(f"Serving online translator on {DEFAULT_CONFIG.host}:{DEFAULT_CONFIG.port}")
    print(f"Open locally at {scheme}://127.0.0.1:{DEFAULT_CONFIG.port}")
    lan_ip = _detect_lan_ip()
    if lan_ip:
        print(f"Open from another device at {scheme}://{lan_ip}:{DEFAULT_CONFIG.port}")
    else:
        print(f"Open from another device using your computer's LAN IP on port {DEFAULT_CONFIG.port}")
    print("Press Ctrl+C to stop")
    server.serve_forever()


def _detect_lan_ip() -> str | None:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            return sock.getsockname()[0]
    except OSError:
        return None
