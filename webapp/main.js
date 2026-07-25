const appState = {
  listening: false,
  lastMode: "Text",
  recognition: null,
  availableVoices: [],
  activeAudio: null,
  ambientIndex: 0,
  audioPrimed: false,
  preferredSinkId: "",
  preferredSinkLabel: "System default speaker",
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
const backendMode = document.querySelector("#backend-mode");
const latencyValue = document.querySelector("#latency-value");
const runtimeMode = document.querySelector("#runtime-mode");
const pipelineLog = document.querySelector("#pipeline-log");
const capabilityStatus = document.querySelector("#capability-status");
const demoFill = document.querySelector("#demo-fill");
const latencyBar = document.querySelector("#latency-bar");
const telemetryMode = document.querySelector("#telemetry-mode");
const telemetrySource = document.querySelector("#telemetry-source");
const telemetryTarget = document.querySelector("#telemetry-target");
const telemetryEngine = document.querySelector("#telemetry-engine");
const heroSourcePreview = document.querySelector("#hero-source-preview");
const heroTargetPreview = document.querySelector("#hero-target-preview");
const sampleChips = Array.from(document.querySelectorAll(".sample-chip"));
const ambientSourceA = document.querySelector("#ambient-source-a");
const ambientTargetA = document.querySelector("#ambient-target-a");
const ambientSourceB = document.querySelector("#ambient-source-b");
const ambientTargetB = document.querySelector("#ambient-target-b");
const ambientSourceC = document.querySelector("#ambient-source-c");
const ambientTargetC = document.querySelector("#ambient-target-c");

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

const ambientPairs = [
  {
    source: "ami kal college jabo but class hobe na",
    target: "I will go to college tomorrow, but there will be no class.",
    sourceLang: "auto",
    targetLang: "en",
  },
  {
    source: "main aaj meeting ke baad ghar jaunga",
    target: "আমি আজ মিটিংয়ের পরে বাড়ি যাব।",
    sourceLang: "auto",
    targetLang: "bn",
  },
  {
    source: "moi guwahatir pora ahisu aru etiya officeot asu",
    target: "I came from Guwahati and I am in the office now.",
    sourceLang: "auto",
    targetLang: "en",
  },
  {
    source: "thank you for helping me today",
    target: "আজ আমাকে সাহায্য করার জন্য ধন্যবাদ।",
    sourceLang: "en",
    targetLang: "bn",
  },
  {
    source: "apni kemon achen",
    target: "How are you?",
    sourceLang: "auto",
    targetLang: "en",
  },
  {
    source: "ami tomake onek dhonnobad",
    target: "मैं तुम्हारा बहुत आभारी हूँ।",
    sourceLang: "auto",
    targetLang: "hi",
  },
];

function refreshVoices() {
  if (!("speechSynthesis" in window)) {
    appState.availableVoices = [];
    return;
  }
  appState.availableVoices = window.speechSynthesis.getVoices();
}

function supportsSinkSelection() {
  return (
    typeof HTMLMediaElement !== "undefined" &&
    typeof HTMLMediaElement.prototype.setSinkId === "function" &&
    navigator.mediaDevices &&
    navigator.mediaDevices.enumerateDevices
  );
}

function isBluetoothOutputLabel(label) {
  const value = (label || "").toLowerCase();
  return (
    value.includes("bluetooth") ||
    value.includes("airpods") ||
    value.includes("earbuds") ||
    value.includes("buds")
  );
}

function isHeadphoneOutputLabel(label) {
  const value = (label || "").toLowerCase();
  return (
    value.includes("headphone") ||
    value.includes("headset") ||
    value.includes("earphone") ||
    value.includes("hands-free")
  );
}

function isSpeakerOutputLabel(label) {
  const value = (label || "").toLowerCase();
  return (
    value.includes("speaker") ||
    value.includes("speakers") ||
    value.includes("built-in") ||
    value.includes("internal")
  );
}

async function primeAudioPlayback() {
  if (appState.audioPrimed) {
    return;
  }

  try {
    const audio = new Audio(
      "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YQAAAAA="
    );
    audio.muted = true;
    audio.playsInline = true;
    await audio.play();
    audio.pause();
    audio.currentTime = 0;
  } catch (error) {}

  appState.audioPrimed = true;
}

async function ensurePreferredOutputDevice() {
  if (!supportsSinkSelection()) {
    appState.preferredSinkId = "";
    appState.preferredSinkLabel = "System default speaker";
    return;
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  const outputs = devices.filter((device) => device.kind === "audiooutput");
  if (!outputs.length) {
    appState.preferredSinkId = "";
    appState.preferredSinkLabel = "System default speaker";
    return;
  }

  const bluetooth = outputs.find((device) => isBluetoothOutputLabel(device.label));
  const speaker = outputs.find(
    (device) => isSpeakerOutputLabel(device.label) && !isHeadphoneOutputLabel(device.label)
  );
  const nonHeadphone = outputs.find((device) => !isHeadphoneOutputLabel(device.label));
  const chosen = bluetooth || speaker || nonHeadphone || outputs[0];

  appState.preferredSinkId = chosen.deviceId || "";
  appState.preferredSinkLabel = chosen.label || "System default speaker";
}

async function applyPreferredOutputDevice(audio) {
  if (!supportsSinkSelection()) {
    return;
  }

  await ensurePreferredOutputDevice();
  if (!appState.preferredSinkId) {
    return;
  }

  await audio.setSinkId(appState.preferredSinkId);
}

function updateCapabilityStatus(message) {
  if (message) {
    capabilityStatus.textContent = message;
    return;
  }

  const speechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognitionLabel = speechRecognition ? "Browser voice ready" : "Browser voice unavailable";
  const speechLabel = "speechSynthesis" in window ? "Output voice ready" : "Output voice unavailable";
  capabilityStatus.textContent = `${recognitionLabel} | ${speechLabel}`;
}

function logPipeline(payload) {
  backendMode.textContent = payload.backend_name || "Online";
  latencyValue.textContent = `${payload.latency_ms || 0} ms`;
  runtimeMode.textContent = appState.lastMode;
  telemetryMode.textContent = appState.lastMode;
  telemetrySource.textContent = languageLabels[payload.source_language] || payload.source_language || "Auto";
  telemetryTarget.textContent = languageLabels[payload.target_language] || payload.target_language || "Unknown";
  telemetryEngine.textContent = payload.backend_name || "Online";
  heroSourcePreview.textContent = payload.normalized_text || payload.input_text || "";
  heroTargetPreview.textContent = payload.translated_text || "";
  correctionText.value = payload.translated_text || "";
  updateLatencyBar(payload.latency_ms || 0);
  pipelineLog.innerHTML = `
    Source: ${languageLabels[payload.source_language] || payload.source_language}<br>
    Target: ${languageLabels[payload.target_language] || payload.target_language}<br>
    Input: ${payload.normalized_text || ""}<br>
    Notes: ${payload.notes || ""}
  `;
}

function updateLatencyBar(latencyMs) {
  const width = Math.max(8, Math.min(100, Math.round(latencyMs / 8)));
  latencyBar.style.width = `${width}%`;
}

async function runTranslation(mode = "Text") {
  const text = inputText.value.trim();
  if (!text) {
    outputText.textContent = "Please enter some text first.";
    pipelineLog.textContent = "Waiting for valid input text.";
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
    updateCapabilityStatus("Online translation completed.");
  } catch (error) {
    outputText.textContent = `Translation failed: ${error.message}`;
    pipelineLog.textContent = `The request failed. ${error.message}`;
    updateCapabilityStatus("Translation request failed.");
  } finally {
    translateBtn.disabled = false;
    translateBtn.textContent = "Translate Now";
  }
}

function createRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    return null;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = speechLocales[sourceLang.value] || "en-IN";
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onstart = () => {
    appState.listening = true;
    listenBtn.textContent = "Stop Listening";
    listenBtn.classList.add("is-live");
    runtimeMode.textContent = "Voice";
    updateCapabilityStatus(
      sourceLang.value === "auto"
        ? "Listening with browser voice input. For best results, pick a source language."
        : `Listening in ${languageLabels[sourceLang.value] || sourceLang.value}.`
    );
  };

  recognition.onresult = (event) => {
    let transcript = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      transcript += event.results[i][0].transcript;
    }
    inputText.value = transcript.trim();
  };

  recognition.onerror = () => {
    updateCapabilityStatus("Voice recognition failed. Text translation is still available.");
  };

  recognition.onend = () => {
    const wasListening = appState.listening;
    appState.listening = false;
    listenBtn.textContent = "Use Browser Voice";
    listenBtn.classList.remove("is-live");
    appState.recognition = null;

    if (wasListening && inputText.value.trim()) {
      runTranslation("Voice");
    }
  };

  return recognition;
}

function toggleVoiceInput() {
  if (appState.listening && appState.recognition) {
    appState.recognition.stop();
    return;
  }

  const recognition = createRecognition();
  if (!recognition) {
    updateCapabilityStatus("This browser does not support SpeechRecognition.");
    return;
  }

  appState.recognition = recognition;
  recognition.start();
}

function pickVoice(langCode) {
  const prefix = (speechLocales[langCode] || "en").slice(0, 2).toLowerCase();
  return appState.availableVoices.find((voice) =>
    voice.lang && voice.lang.toLowerCase().startsWith(prefix)
  ) || null;
}

async function playBackendTTS(text, langCode) {
  await primeAudioPlayback();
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
    throw new Error("Backend TTS failed");
  }

  const audioBlob = await response.blob();
  const audioUrl = URL.createObjectURL(audioBlob);
  if (appState.activeAudio) {
    appState.activeAudio.pause();
  }

  const audio = new Audio(audioUrl);
  appState.activeAudio = audio;
  audio.preload = "auto";
  audio.playsInline = true;
  audio.volume = 0.82;
  await applyPreferredOutputDevice(audio);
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
    targetLang.value === "bn" ||
    targetLang.value === "as" ||
    !voice ||
    supportsSinkSelection();

  if (shouldUseBackend) {
    try {
      await playBackendTTS(text, targetLang.value);
      updateCapabilityStatus(
        `Online voice output is playing on ${appState.preferredSinkLabel}.`
      );
      return;
    } catch (error) {
      updateCapabilityStatus("Online voice playback failed. Trying browser voice.");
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
}

function loadSample() {
  inputText.value = "ami kal college jabo but class hobe na";
  sourceLang.value = "auto";
  targetLang.value = "en";
  runTranslation("Text");
}

function applySample(text, source, target) {
  inputText.value = text;
  sourceLang.value = source;
  targetLang.value = target;
  heroSourcePreview.textContent = text;
}

function rotateAmbientReel() {
  const first = ambientPairs[appState.ambientIndex % ambientPairs.length];
  const second = ambientPairs[(appState.ambientIndex + 1) % ambientPairs.length];
  const third = ambientPairs[(appState.ambientIndex + 2) % ambientPairs.length];

  ambientSourceA.textContent = first.source;
  ambientTargetA.textContent = first.target;
  ambientSourceB.textContent = second.source;
  ambientTargetB.textContent = second.target;
  ambientSourceC.textContent = third.source;
  ambientTargetC.textContent = third.target;

  if (!inputText.value.trim()) {
    heroSourcePreview.textContent = first.source;
    heroTargetPreview.textContent = first.target;
  }

  appState.ambientIndex += 1;
}

function enableTiltEffects() {
  const cards = document.querySelectorAll(".tilt-card");
  cards.forEach((card) => {
    card.addEventListener("pointermove", (event) => {
      const rect = card.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      card.style.transform = `perspective(1600px) rotateX(${(-y * 7).toFixed(2)}deg) rotateY(${(x * 9).toFixed(2)}deg) translateY(-2px)`;
    });

    card.addEventListener("pointerleave", () => {
      card.style.transform = "";
    });
  });
}

function syncInitialTelemetry() {
  telemetryMode.textContent = appState.lastMode;
  telemetrySource.textContent = languageLabels[sourceLang.value] || sourceLang.value;
  telemetryTarget.textContent = languageLabels[targetLang.value] || targetLang.value;
  telemetryEngine.textContent = backendMode.textContent || "Online";
  updateLatencyBar(0);
}

translateBtn.addEventListener("click", () => runTranslation("Text"));
listenBtn.addEventListener("click", toggleVoiceInput);
swapBtn.addEventListener("click", swapLanguages);
speakBtn.addEventListener("click", speakOutput);
copyBtn.addEventListener("click", copyOutput);
teachBtn.addEventListener("click", saveCorrection);
demoFill.addEventListener("click", loadSample);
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

refreshVoices();
if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = refreshVoices;
}
updateCapabilityStatus();
rotateAmbientReel();
syncInitialTelemetry();
setInterval(rotateAmbientReel, 3400);
enableTiltEffects();
