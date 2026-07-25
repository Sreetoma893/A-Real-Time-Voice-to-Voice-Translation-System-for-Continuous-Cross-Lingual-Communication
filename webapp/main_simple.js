const appState = {
  listening: false,
  lastMode: "Text",
  recognition: null,
  availableVoices: [],
  activeAudio: null,
  recordingMode: false,
  recordingStream: null,
  mediaRecorder: null,
  mediaChunks: [],
  captureAudioContext: null,
  captureSource: null,
  captureProcessor: null,
  captureBuffers: [],
  captureSampleRate: 16000,
  captureInterval: null,
  recordingChunkPending: false,
  liveTranscriptParts: [],
};

const sourceLang = document.querySelector("#source-lang");
const targetLang = document.querySelector("#target-lang");
const inputText = document.querySelector("#input-text");
const outputText = document.querySelector("#output-text");
const correctionText = document.querySelector("#correction-text");
const translateBtn = document.querySelector("#translate-btn");
const listenBtn = document.querySelector("#listen-btn");
const swapBtn = document.querySelector("#swap-btn");
const speakBtn = document.querySelector("#speak-btn");
const copyBtn = document.querySelector("#copy-btn");
const teachBtn = document.querySelector("#teach-btn");
const themeToggle = document.querySelector("#theme-toggle");
const workspaceStatus = document.querySelector("#workspace-status");
const latencyValue = document.querySelector("#latency-value");
const runtimeMode = document.querySelector("#runtime-mode");
const capabilityStatus = document.querySelector("#capability-status");
const demoFill = document.querySelector("#demo-fill");
const latencyBar = document.querySelector("#latency-bar");
const heroSourcePreview = document.querySelector("#hero-source-preview");
const heroTargetPreview = document.querySelector("#hero-target-preview");
const sampleChips = Array.from(document.querySelectorAll(".sample-chip"));
const historyList = document.querySelector("#history-list");
const clearHistoryBtn = document.querySelector("#clear-history-btn");

const HISTORY_STORAGE_KEY = "neuralbridge-history";
const HISTORY_LIMIT = 8;

const languageLabels = {
  auto: "Auto Detect",
  en: "English",
  bn: "Bangla",
  hi: "Hindi",
  as: "Assamese",
  fr: "French",
  es: "Spanish",
};

const speechLocales = {
  auto: "en-IN",
  en: "en-IN",
  bn: "bn-BD",
  hi: "hi-IN",
  as: "as-IN",
  fr: "fr-FR",
  es: "es-ES",
};

const API_BASE_STORAGE_KEY = "neuralbridge-api-base";

function isMobileDevice() {
  const agent = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(agent);
}

function isVoiceCaptureAllowedContext() {
  return window.isSecureContext || window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
}

function buildApiCandidates() {
  const candidates = [];
  const rememberedBase = window.localStorage.getItem(API_BASE_STORAGE_KEY);

  if (rememberedBase) {
    candidates.push(rememberedBase);
  }

  if (window.location.protocol === "http:" || window.location.protocol === "https:") {
    candidates.push(window.location.origin);
    if (window.location.port !== "8010" && window.location.hostname) {
      candidates.push(`${window.location.protocol}//${window.location.hostname}:8010`);
    }
  }

  if (window.location.hostname && window.location.hostname !== "127.0.0.1" && window.location.hostname !== "localhost") {
    candidates.push(`http://${window.location.hostname}:8010`);
  }

  candidates.push("http://127.0.0.1:8010");
  candidates.push("http://localhost:8010");

  return [...new Set(candidates.filter(Boolean))];
}

async function apiRequest(path, options) {
  const failures = [];

  for (const base of buildApiCandidates()) {
    const normalizedBase = base.replace(/\/$/, "");
    try {
      const response = await fetch(`${normalizedBase}${path}`, options);
      window.localStorage.setItem(API_BASE_STORAGE_KEY, normalizedBase);
      return response;
    } catch (error) {
      failures.push(`${normalizedBase}: ${error.message}`);
    }
  }

  throw new Error(failures.join(" | ") || "Could not connect to the translation server.");
}

function refreshVoices() {
  if (!("speechSynthesis" in window)) {
    appState.availableVoices = [];
    return;
  }
  appState.availableVoices = window.speechSynthesis.getVoices();
}

function supportsRecordedAudioFallback() {
  return Boolean(
    window.isSecureContext &&
    navigator.mediaDevices &&
    navigator.mediaDevices.getUserMedia &&
    (window.MediaRecorder || window.AudioContext || window.webkitAudioContext)
  );
}

function applyTheme(theme) {
  const resolvedTheme = theme === "day" ? "day" : "night";
  document.body.dataset.theme = resolvedTheme;
  window.localStorage.setItem("neuralbridge-theme", resolvedTheme);
}

function loadInitialTheme() {
  const savedTheme = window.localStorage.getItem("neuralbridge-theme");
  if (savedTheme) {
    applyTheme(savedTheme);
    return;
  }

  const prefersLight =
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: light)").matches;
  applyTheme(prefersLight ? "day" : "night");
}

function toggleTheme() {
  const nextTheme = document.body.dataset.theme === "day" ? "night" : "day";
  applyTheme(nextTheme);
}

function updateCapabilityStatus(message) {
  if (message) {
    capabilityStatus.textContent = message;
    return;
  }

  const speechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognitionLabel = speechRecognition
    ? "Browser voice ready"
    : supportsRecordedAudioFallback()
      ? "Recorded mic fallback ready"
      : "Voice input unavailable";
  const speechLabel =
    "speechSynthesis" in window ? "Output voice ready" : "Output voice unavailable";
  capabilityStatus.textContent = `${recognitionLabel} | ${speechLabel}`;
}

function updateLatencyBar(latencyMs) {
  const width = Math.max(8, Math.min(100, Math.round(latencyMs / 8)));
  latencyBar.style.width = `${width}%`;
}

function loadHistory() {
  try {
    const saved = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function saveHistory(items) {
  window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items));
}

function renderHistory() {
  const items = loadHistory();
  if (!items.length) {
    historyList.textContent = "No saved translation history yet.";
    return;
  }

  historyList.innerHTML = items
    .map(
      (item, index) => `
        <article class="history-item" data-history-index="${index}">
          <div class="history-meta">
            <span>${languageLabels[item.source_lang] || item.source_lang} to ${languageLabels[item.target_lang] || item.target_lang}</span>
            <span>${item.timestamp}</span>
          </div>
          <p class="history-source">${item.input_text}</p>
          <p class="history-target">${item.translated_text}</p>
          <button class="sample-chip history-use-btn" type="button" data-history-index="${index}">Use Again</button>
        </article>
      `
    )
    .join("");
}

function rememberTranslation(payload) {
  const items = loadHistory();
  const nextItem = {
    input_text: payload.input_text || "",
    translated_text: payload.translated_text || "",
    source_lang: payload.source_language || sourceLang.value,
    target_lang: payload.target_language || targetLang.value,
    timestamp: new Date().toLocaleString(),
  };

  const deduped = items.filter(
    (item) =>
      !(
        item.input_text === nextItem.input_text &&
        item.translated_text === nextItem.translated_text &&
        item.source_lang === nextItem.source_lang &&
        item.target_lang === nextItem.target_lang
      )
  );

  deduped.unshift(nextItem);
  saveHistory(deduped.slice(0, HISTORY_LIMIT));
  renderHistory();
}

function syncTelemetry(sourceValue, targetValue) {
  const sourceLabel = languageLabels[sourceValue] || sourceValue || "Auto";
  const targetLabel = languageLabels[targetValue] || targetValue || "Unknown";
  workspaceStatus.textContent = `${sourceLabel} to ${targetLabel}`;
}

function logPipeline(payload) {
  latencyValue.textContent = `${payload.latency_ms || 0} ms`;
  runtimeMode.textContent = appState.lastMode;
  syncTelemetry(payload.source_language, payload.target_language);
  heroSourcePreview.textContent = payload.normalized_text || payload.input_text || "";
  heroTargetPreview.textContent = payload.translated_text || "";
  correctionText.value = payload.translated_text || "";
  updateLatencyBar(payload.latency_ms || 0);
}

function syncTranscriptInput() {
  const transcript = appState.liveTranscriptParts.join(" ").trim();
  inputText.value = transcript;
  heroSourcePreview.textContent = transcript || "Listening...";
}

async function runTranslation(mode = "Text") {
  const text = inputText.value.trim();
  if (!text) {
    outputText.textContent = "Please enter some text first.";
    return;
  }

  appState.lastMode = mode;
  translateBtn.disabled = true;
  translateBtn.textContent = "Translating...";

  try {
    const response = await apiRequest("/api/translate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        source_lang: sourceLang.value,
        target_lang: targetLang.value,
      }),
    });

    const responseText = await response.text();
    let payload = null;
    try {
      payload = responseText ? JSON.parse(responseText) : null;
    } catch (parseError) {
      payload = null;
    }

    if (!response.ok || !payload.ok) {
      throw new Error(
        (payload && payload.error) ||
        responseText ||
        `Translation failed with status ${response.status}`
      );
    }

    outputText.textContent = payload.translated_text;
    logPipeline(payload);
    rememberTranslation(payload);
    updateCapabilityStatus("Online translation completed.");
  } catch (error) {
    outputText.textContent = `Translation failed: ${error.message}`;
    updateCapabilityStatus("Translation request failed.");
  } finally {
    translateBtn.disabled = false;
    translateBtn.textContent = "Translate Now";
  }
}

function createRecognition() {
  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    return null;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = speechLocales[sourceLang.value] || "en-IN";
  recognition.interimResults = true;
  recognition.continuous = true;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    appState.listening = true;
    listenBtn.textContent = "Stop Voice Input";
    listenBtn.classList.add("is-live");
    runtimeMode.textContent = "Voice";
    updateCapabilityStatus(
      sourceLang.value === "auto"
        ? "Listening with browser voice input. Speak now."
        : `Listening in ${languageLabels[sourceLang.value] || sourceLang.value}.`
    );
  };

  recognition.onresult = (event) => {
    let transcript = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      transcript += event.results[i][0].transcript;
    }
    inputText.value = transcript.trim();
    heroSourcePreview.textContent = inputText.value;
    updateCapabilityStatus("Voice detected. Transcript is appearing in the input box.");
  };

  recognition.onerror = (event) => {
    updateCapabilityStatus(
      `Voice recognition failed: ${event.error || "unknown error"}.`
    );
  };

  recognition.onend = () => {
    const wasListening = appState.listening;
    appState.listening = false;
    listenBtn.textContent = "Use Voice Input";
    listenBtn.classList.remove("is-live");
    appState.recognition = null;

    if (wasListening && inputText.value.trim()) {
      runTranslation("Voice");
    }
  };

  return recognition;
}

async function ensureMicrophonePermission() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return;
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  stream.getTracks().forEach((track) => track.stop());
}

function mergeAudioBuffers(buffers) {
  const totalLength = buffers.reduce((sum, buffer) => sum + buffer.length, 0);
  const merged = new Float32Array(totalLength);
  let offset = 0;
  buffers.forEach((buffer) => {
    merged.set(buffer, offset);
    offset += buffer.length;
  });
  return merged;
}

function resampleFloat32Audio(samples, sourceRate, targetRate) {
  if (sourceRate === targetRate) {
    return samples;
  }

  const ratio = sourceRate / targetRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(newLength);

  for (let i = 0; i < newLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let total = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      total += samples[j];
      count += 1;
    }
    result[i] = count ? total / count : samples[Math.min(start, samples.length - 1)] || 0;
  }

  return result;
}

function encodeWavFromFloat32(samples, sampleRate) {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  function writeString(offset, value) {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  }

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 8 * bytesPerSample, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clipped = Math.max(-1, Math.min(1, samples[i]));
    const value = clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff;
    view.setInt16(offset, value, true);
    offset += bytesPerSample;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function resetRecordedVoiceInput() {
  if (appState.captureInterval) {
    clearInterval(appState.captureInterval);
    appState.captureInterval = null;
  }

  if (appState.mediaRecorder && appState.mediaRecorder.state !== "inactive") {
    try {
      appState.mediaRecorder.stop();
    } catch (error) {}
  }

  if (appState.captureProcessor) {
    try {
      appState.captureProcessor.disconnect();
    } catch (error) {}
    appState.captureProcessor.onaudioprocess = null;
    appState.captureProcessor = null;
  }

  if (appState.captureSource) {
    try {
      appState.captureSource.disconnect();
    } catch (error) {}
    appState.captureSource = null;
  }

  if (appState.captureAudioContext) {
    appState.captureAudioContext.close().catch(() => {});
    appState.captureAudioContext = null;
  }

  if (appState.recordingStream) {
    appState.recordingStream.getTracks().forEach((track) => track.stop());
    appState.recordingStream = null;
  }

  appState.mediaRecorder = null;
  appState.mediaChunks = [];
  appState.captureBuffers = [];
  appState.recordingChunkPending = false;
  appState.liveTranscriptParts = [];
  appState.recordingMode = false;
  appState.listening = false;
  listenBtn.textContent = "Use Voice Input";
  listenBtn.classList.remove("is-live");
}

async function buildRecordedVoiceWav(minimumSeconds = 0.6) {
  if (appState.mediaRecorder) {
    const recordedBlob = await stopMediaRecorderCapture();
    const wavBlob = await convertAudioBlobToWav(recordedBlob, minimumSeconds);
    if (!wavBlob) {
      throw new Error("Please speak a little longer and try again.");
    }
    return wavBlob;
  }

  const mergedSamples = mergeAudioBuffers(appState.captureBuffers);
  appState.captureBuffers = [];

  if (!mergedSamples.length || !appState.captureSampleRate) {
    throw new Error("Please speak a little longer and try again.");
  }

  if (mergedSamples.length < appState.captureSampleRate * minimumSeconds) {
    throw new Error("Please speak a little longer and try again.");
  }

  const targetSampleRate = 16000;
  const preparedSamples =
    appState.captureSampleRate === targetSampleRate
      ? mergedSamples
      : resampleFloat32Audio(mergedSamples, appState.captureSampleRate, targetSampleRate);
  return encodeWavFromFloat32(preparedSamples, targetSampleRate);
}

function stopMediaRecorderCapture() {
  const recorder = appState.mediaRecorder;
  return new Promise((resolve) => {
    if (!recorder) {
      resolve(null);
      return;
    }

    recorder.onstop = () => {
      const mimeType = recorder.mimeType || "audio/webm";
      const blob = appState.mediaChunks.length
        ? new Blob(appState.mediaChunks, { type: mimeType })
        : null;
      resolve(blob);
    };

    recorder.stop();
  });
}

async function convertAudioBlobToWav(audioBlob, minimumSeconds = 0.6) {
  if (!audioBlob || !audioBlob.size) {
    return null;
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  const decodeContext = new AudioContextClass();

  try {
    const buffer = await audioBlob.arrayBuffer();
    const audioBuffer = await decodeContext.decodeAudioData(buffer.slice(0));
    const monoBuffer = mixAudioBufferToMono(audioBuffer);
    if (!monoBuffer.length || monoBuffer.length < audioBuffer.sampleRate * minimumSeconds) {
      return null;
    }
    const downsampled = resampleFloat32Audio(monoBuffer, audioBuffer.sampleRate, 16000);
    return encodeWavFromFloat32(downsampled, 16000);
  } catch (error) {
    console.error("Could not decode recorded microphone blob.", error);
    return null;
  } finally {
    await decodeContext.close();
  }
}

function mixAudioBufferToMono(audioBuffer) {
  const channels = audioBuffer.numberOfChannels;
  const frameCount = audioBuffer.length;
  const mono = new Float32Array(frameCount);

  for (let channelIndex = 0; channelIndex < channels; channelIndex += 1) {
    const channelData = audioBuffer.getChannelData(channelIndex);
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      mono[frameIndex] += channelData[frameIndex] / channels;
    }
  }

  return mono;
}

async function transcribeRecordedVoiceChunk(isFinalChunk = false) {
  if (appState.recordingChunkPending) {
    return;
  }

  let wavBlob = null;
  try {
    wavBlob = await buildRecordedVoiceWav(isFinalChunk ? 0.35 : 0.9);
  } catch (error) {
    if (isFinalChunk && !appState.liveTranscriptParts.length) {
      throw error;
    }
    return;
  }

  appState.recordingChunkPending = true;
  try {
    const response = await apiRequest("/api/transcribe", {
      method: "POST",
      headers: {
        "Content-Type": "audio/wav",
        "X-Source-Lang": sourceLang.value,
      },
      body: wavBlob,
    });

    const responseText = await response.text();
    let payload = null;
    try {
      payload = responseText ? JSON.parse(responseText) : null;
    } catch (parseError) {
      payload = null;
    }

    if (!response.ok || !payload || !payload.ok) {
      throw new Error(
        (payload && payload.error) ||
        responseText ||
        `Voice transcription failed with status ${response.status}`
      );
    }

    const transcript = String(payload.transcript_text || "").trim();
    if (!transcript) {
      return;
    }

    const previous = appState.liveTranscriptParts[appState.liveTranscriptParts.length - 1] || "";
    if (transcript !== previous) {
      appState.liveTranscriptParts.push(transcript);
      syncTranscriptInput();
      updateCapabilityStatus("Voice detected. Transcript is appearing in the input box.");
    }
  } finally {
    appState.recordingChunkPending = false;
  }
}

async function startRecordedVoiceInput() {
  if (!supportsRecordedAudioFallback()) {
    throw new Error("This browser cannot record microphone audio here.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  appState.recordingStream = stream;
  appState.mediaChunks = [];
  appState.captureBuffers = [];
  appState.liveTranscriptParts = [];
  appState.recordingMode = true;
  appState.listening = true;

  if (window.MediaRecorder) {
    try {
      const recorder = new MediaRecorder(stream);
      appState.mediaRecorder = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          appState.mediaChunks.push(event.data);
        }
      };

      recorder.start(250);
      appState.captureInterval = window.setInterval(() => {
        const recorderRef = appState.mediaRecorder;
        if (recorderRef && recorderRef.state === "recording") {
          try {
            recorderRef.requestData();
          } catch (error) {}
        }
        transcribeRecordedVoiceChunk().catch(() => {});
      }, 2200);
      listenBtn.textContent = "Stop Voice Input";
      listenBtn.classList.add("is-live");
      runtimeMode.textContent = "Voice";
      syncTranscriptInput();
      updateCapabilityStatus("Listening... speak normally and your words will appear in the input box.");
      return;
    } catch (error) {
      console.warn("MediaRecorder capture failed, using Web Audio fallback.", error);
    }
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  const audioContext = new AudioContextClass();
  if (audioContext.state === "suspended") {
    await audioContext.resume();
  }

  const source = audioContext.createMediaStreamSource(stream);
  const processor = audioContext.createScriptProcessor(4096, 1, 1);
  const silentGain = audioContext.createGain();
  silentGain.gain.value = 0;

  appState.captureAudioContext = audioContext;
  appState.captureSource = source;
  appState.captureProcessor = processor;
  appState.captureSampleRate = audioContext.sampleRate;

  processor.onaudioprocess = (event) => {
    const channel = event.inputBuffer.getChannelData(0);
    if (channel && channel.length) {
      appState.captureBuffers.push(new Float32Array(channel));
    }
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioContext.destination);
  appState.captureInterval = window.setInterval(() => {
    transcribeRecordedVoiceChunk().catch(() => {});
  }, 2200);

  listenBtn.textContent = "Stop Voice Input";
  listenBtn.classList.add("is-live");
  runtimeMode.textContent = "Voice";
  syncTranscriptInput();
  updateCapabilityStatus("Listening... speak normally and your words will appear in the input box.");
}

async function stopRecordedVoiceInput() {
  listenBtn.disabled = true;
  updateCapabilityStatus("Finishing voice input...");

  try {
    await transcribeRecordedVoiceChunk(true);
  } finally {
    resetRecordedVoiceInput();
  }

  listenBtn.disabled = false;

  if (inputText.value.trim()) {
    await runTranslation("Voice");
    return;
  }

  updateCapabilityStatus("No clear speech was captured. Please try again.");
}

function toggleVoiceInput() {
  if (!isVoiceCaptureAllowedContext()) {
    updateCapabilityStatus(
      isMobileDevice()
        ? "Mobile voice input needs HTTPS. Open the secure HTTPS link for microphone access."
        : "Voice input needs a secure page. Open the app from localhost or an HTTPS URL."
    );
    return;
  }

  if (appState.listening && appState.recognition) {
    appState.recognition.stop();
    return;
  }

  if (appState.recordingMode) {
    stopRecordedVoiceInput().catch((error) => {
      resetRecordedVoiceInput();
      listenBtn.disabled = false;
      updateCapabilityStatus(error.message || "Recorded voice input failed.");
    });
    return;
  }

  const recognition = createRecognition();
  if (recognition) {
    ensureMicrophonePermission()
      .catch(() => {})
      .finally(() => {
        appState.recognition = recognition;
        try {
          recognition.start();
        } catch (error) {
          appState.recognition = null;
          updateCapabilityStatus("Browser voice input could not start. Please allow microphone access and try again.");
        }
      });
    return;
  }

  startRecordedVoiceInput().catch((error) => {
    resetRecordedVoiceInput();
    updateCapabilityStatus(
      error.message ||
      (isMobileDevice()
        ? "This mobile browser does not support voice input here."
        : "This browser does not support voice input.")
    );
  });
}

function pickVoice(langCode) {
  const prefix = (speechLocales[langCode] || "en").slice(0, 2).toLowerCase();
  return (
    appState.availableVoices.find(
      (voice) => voice.lang && voice.lang.toLowerCase().startsWith(prefix)
    ) || null
  );
}

async function playBackendTTS(text, langCode) {
  const response = await apiRequest("/api/tts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text,
      target_lang: langCode,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    let payload = null;
    try {
      payload = errorText ? JSON.parse(errorText) : null;
    } catch (parseError) {
      payload = null;
    }
    throw new Error(
      (payload && payload.error) ||
      errorText ||
      `Backend TTS failed with status ${response.status}`
    );
  }

  const audioBlob = await response.blob();
  const audioUrl = URL.createObjectURL(audioBlob);

  if (appState.activeAudio) {
    appState.activeAudio.pause();
  }

  const audio = new Audio(audioUrl);
  appState.activeAudio = audio;
  audio.addEventListener("ended", () => {
    URL.revokeObjectURL(audioUrl);
    if (appState.activeAudio === audio) {
      appState.activeAudio = null;
    }
  });
  await audio.play();
}

async function speakOutput() {
  const text = outputText.textContent.trim();
  if (!text || text === "Your translated text will appear here.") {
    return;
  }

  const voice = pickVoice(targetLang.value);
  const shouldUseBackend =
    targetLang.value === "bn" || targetLang.value === "as" || !voice;

  if (shouldUseBackend) {
    try {
      await playBackendTTS(text, targetLang.value);
      updateCapabilityStatus(
        targetLang.value === "as"
          ? "Assamese voice is playing with Bengali-script online fallback."
          : "Online voice output is playing."
      );
      return;
    } catch (error) {
      updateCapabilityStatus(`Online voice playback failed. ${error.message} Trying browser voice.`);
    }
  }

  if (!("speechSynthesis" in window)) {
    updateCapabilityStatus("Speech output is not available in this browser.");
    return;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = speechLocales[targetLang.value] || "en-IN";
  utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
  updateCapabilityStatus("Browser voice output is playing.");
}

function copyOutput() {
  const text = outputText.textContent.trim();
  if (!text) {
    return;
  }

  navigator.clipboard.writeText(text).then(() => {
    updateCapabilityStatus("Translated text copied.");
  });
}

async function saveCorrection() {
  const sourceText = inputText.value.trim();
  const correctedTranslation = correctionText.value.trim();

  if (!sourceText || !correctedTranslation) {
    updateCapabilityStatus("Enter source text and a corrected translation first.");
    return;
  }

  try {
    const response = await apiRequest("/api/remember-translation", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        source_text: sourceText,
        corrected_translation: correctedTranslation,
        source_lang: sourceLang.value,
        target_lang: targetLang.value,
      }),
    });

    const payload = await response.json();
    if (!payload.saved) {
      throw new Error("Save failed");
    }

    outputText.textContent = correctedTranslation;
    updateCapabilityStatus("Saved to local translation memory.");
  } catch (error) {
    updateCapabilityStatus("Could not save the correction.");
  }
}

function swapLanguages() {
  const previousSource = sourceLang.value;
  sourceLang.value = targetLang.value;
  targetLang.value = previousSource === "auto" ? "en" : previousSource;
  syncTelemetry(sourceLang.value, targetLang.value);
}

function loadSample() {
  inputText.value = "ami kal college jabo but class hobe na";
  sourceLang.value = "auto";
  targetLang.value = "en";
  heroSourcePreview.textContent = inputText.value;
  runTranslation("Text");
}

function applySample(text, source, target) {
  inputText.value = text;
  sourceLang.value = source;
  targetLang.value = target;
  heroSourcePreview.textContent = text;
  syncTelemetry(sourceLang.value, targetLang.value);
}

function useHistoryItem(index) {
  const items = loadHistory();
  const item = items[index];
  if (!item) {
    return;
  }

  inputText.value = item.input_text;
  outputText.textContent = item.translated_text;
  correctionText.value = item.translated_text;
  sourceLang.value = item.source_lang;
  targetLang.value = item.target_lang;
  heroSourcePreview.textContent = item.input_text;
  heroTargetPreview.textContent = item.translated_text;
  syncTelemetry(item.source_lang, item.target_lang);
  updateCapabilityStatus("Loaded one item from translation history.");
}

function clearHistory() {
  window.localStorage.removeItem(HISTORY_STORAGE_KEY);
  renderHistory();
  updateCapabilityStatus("Translation history cleared.");
}

translateBtn.addEventListener("click", () => runTranslation("Text"));
listenBtn.addEventListener("click", toggleVoiceInput);
swapBtn.addEventListener("click", swapLanguages);
speakBtn.addEventListener("click", speakOutput);
copyBtn.addEventListener("click", copyOutput);
teachBtn.addEventListener("click", saveCorrection);
demoFill.addEventListener("click", loadSample);
themeToggle.addEventListener("click", toggleTheme);
clearHistoryBtn.addEventListener("click", clearHistory);

historyList.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }

  const button = target.closest(".history-use-btn");
  if (!button) {
    return;
  }

  useHistoryItem(Number(button.dataset.historyIndex));
});

sampleChips.forEach((chip) => {
  chip.addEventListener("click", () => {
    applySample(
      chip.dataset.sampleText || "",
      chip.dataset.sampleSource || "auto",
      chip.dataset.sampleTarget || "en"
    );
    runTranslation("Text");
  });
});

loadInitialTheme();
refreshVoices();
if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = refreshVoices;
}
if (isMobileDevice() && !isVoiceCaptureAllowedContext()) {
  updateCapabilityStatus("Text translation is ready. Mobile microphone access on LAN links usually needs HTTPS.");
} else {
  updateCapabilityStatus();
}
syncTelemetry(sourceLang.value, targetLang.value);
updateLatencyBar(0);
renderHistory();
