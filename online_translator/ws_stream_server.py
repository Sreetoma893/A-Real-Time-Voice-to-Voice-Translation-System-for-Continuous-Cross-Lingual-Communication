

import sys
import os
from pathlib import Path
PROJECT_ROOT = str(Path(__file__).resolve().parent.parent.parent)
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)
os.chdir(PROJECT_ROOT)
import asyncio
import websockets
import json
import base64

from novel_translator.service import get_asr_backend
from novel_translator.translate import build_bridge_translator
from project_online.online_translator.tts import GoogleTranslateWebTTS
from project_online.online_translator.config import DEFAULT_CONFIG

TTS = GoogleTranslateWebTTS(DEFAULT_CONFIG.request_timeout_seconds)

async def handle_stream(websocket):
    asr = get_asr_backend('auto')
    translator = None
    buffer = bytearray()
    sample_rate = 16000
    target_lang = 'en'
    source_lang = 'auto'
    chunk_size = int(sample_rate * 0.3 * 2)  # 0.3 seconds, 16-bit audio
    overlap_size = int(sample_rate * 0.2 * 2)  # 0.2 seconds overlap
    last_audio = bytearray()
    while True:
        try:
            message = await websocket.recv()
            if isinstance(message, bytes):
                buffer.extend(message)
                # Process every chunk_size bytes for partial results
                while len(buffer) >= chunk_size:
                    # Use overlap with previous audio to avoid missing words
                    audio_chunk = last_audio + buffer[:chunk_size]
                    audio_array = asr.decode_wav_audio(bytes(audio_chunk))
                    # Lower confidence threshold for ASR
                    transcript, confidence = asr.transcribe(audio_array, sample_rate)
                    min_conf = getattr(DEFAULT_CONFIG, 'min_confidence', 0.5)
                    if confidence is None or confidence >= (min_conf - 0.15):
                        if not translator:
                            translator = build_bridge_translator(DEFAULT_CONFIG, source_lang, target_lang)
                        translated = translator.translate(transcript)
                        tts_result = TTS.synthesize(translated, target_lang)
                        await websocket.send(json.dumps({
                            'transcript': transcript,
                            'translation': translated,
                            'tts_audio': base64.b64encode(tts_result.audio_bytes).decode('utf-8'),
                            'confidence': confidence,
                        }))
                    # Save overlap for next chunk
                    last_audio = buffer[chunk_size - overlap_size:chunk_size]
                    buffer = buffer[chunk_size:]
            else:
                # Optionally handle text messages for config
                data = json.loads(message)
                if 'target_lang' in data:
                    target_lang = data['target_lang']
                if 'source_lang' in data:
                    source_lang = data['source_lang']
        except websockets.ConnectionClosed:
            break

async def main():
    async with websockets.serve(handle_stream, "0.0.0.0", 8765):
        await asyncio.Future()  # run forever

if __name__ == "__main__":
    asyncio.run(main())
