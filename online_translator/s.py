import asyncio
import websockets
import json
import base64
import aiohttp
import numpy as np
from functools import lru_cache

# ==============================
# CONFIG
# ==============================
HOST = "0.0.0.0"
PORT = 8765
SAMPLE_RATE = 16000
CHUNK_SEC = 0.3
OVERLAP_SEC = 0.2

chunk_size = int(SAMPLE_RATE * CHUNK_SEC * 2)
overlap_size = int(SAMPLE_RATE * OVERLAP_SEC * 2)

# ==============================
# SIMPLE VAD (noise filter)
# ==============================
def is_speech(audio_bytes):
    audio = np.frombuffer(audio_bytes, dtype=np.int16)
    return np.abs(audio).mean() > 500

# ==============================
# GOOGLE TRANSLATE (ASYNC)
# ==============================
async def translate(text, source="auto", target="en"):
    url = "https://translate.googleapis.com/translate_a/single"
    params = {
        "client": "gtx",
        "sl": source,
        "tl": target,
        "dt": "t",
        "q": text
    }

    async with aiohttp.ClientSession() as session:
        async with session.get(url, params=params) as res:
            data = await res.json()
            return "".join([s[0] for s in data[0]])

# ==============================
# CACHE (important)
# ==============================
@lru_cache(maxsize=500)
def cached_translate_sync(text, src, tgt):
    loop = asyncio.get_event_loop()
    return loop.run_until_complete(translate(text, src, tgt))

async def cached_translate(text, src, tgt):
    return await translate(text, src, tgt)

# ==============================
# GOOGLE TTS (ASYNC)
# ==============================
async def tts(text, lang="en"):
    url = "https://translate.google.com/translate_tts"
    params = {
        "ie": "UTF-8",
        "client": "tw-ob",
        "q": text,
        "tl": lang,
    }

    headers = {
        "User-Agent": "Mozilla/5.0"
    }

    async with aiohttp.ClientSession() as session:
        async with session.get(url, params=params, headers=headers) as res:
            return await res.read()

# ==============================
# FAKE ASR (Replace with real)
# ==============================
def fake_asr(audio_bytes):
    # TODO: Replace with real ASR
    return "hello i am testing", 0.9

# ==============================
# REMOVE DUPLICATE TEXT
# ==============================
def remove_duplicate(prev, curr):
    if curr.startswith(prev):
        return curr[len(prev):]
    return curr

# ==============================
# MAIN STREAM HANDLER
# ==============================
async def handle_stream(websocket):
    buffer = bytearray()
    last_audio = bytearray()
    last_text = ""

    source_lang = "auto"
    target_lang = "en"

    while True:
        try:
            message = await websocket.recv()

            # ==============================
            # AUDIO INPUT
            # ==============================
            if isinstance(message, bytes):
                buffer.extend(message)

                while len(buffer) >= chunk_size:
                    audio_chunk = last_audio + buffer[:chunk_size]

                    if not is_speech(audio_chunk):
                        buffer = buffer[chunk_size:]
                        continue

                    # ==============================
                    # ASR
                    # ==============================
                    transcript, confidence = fake_asr(audio_chunk)

                    if confidence < 0.5:
                        buffer = buffer[chunk_size:]
                        continue

                    # Remove duplicates
                    new_text = remove_duplicate(last_text, transcript)
                    last_text = transcript

                    if not new_text.strip():
                        buffer = buffer[chunk_size:]
                        continue

                    # ==============================
                    # TRANSLATE
                    # ==============================
                    translated = await cached_translate(new_text, source_lang, target_lang)

                    # ==============================
                    # TTS
                    # ==============================
                    audio_bytes = await tts(translated, target_lang)

                    # ==============================
                    # SEND BACK
                    # ==============================
                    await websocket.send(json.dumps({
                        "transcript": new_text,
                        "translation": translated,
                        "audio": base64.b64encode(audio_bytes).decode()
                    }))

                    # Overlap
                    last_audio = buffer[chunk_size - overlap_size:chunk_size]
                    buffer = buffer[chunk_size:]

            # ==============================
            # CONFIG INPUT
            # ==============================
            else:
                data = json.loads(message)

                if "target_lang" in data:
                    target_lang = data["target_lang"]

                if "source_lang" in data:
                    source_lang = data["source_lang"]

        except websockets.ConnectionClosed:
            break
        except Exception as e:
            await websocket.send(json.dumps({
                "error": str(e)
            }))

# ==============================
# SERVER START
# ==============================
async def main():
    async with websockets.serve(handle_stream, HOST, PORT):
        print(f"Server running on ws://{HOST}:{PORT}")
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())