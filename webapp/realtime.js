const rtState = {
  active: false,
  sessionId: 0,
  recognition: null,
  availableVoices: [],
  activeAudio: null,
  activeUtterance: null,
  browserSpeaking: false,
  playbackInProgress: false,
  audioPrimed: false,
  translationQueue: [],
  queue: [],
  processingTranslation: false,
  processingPlayback: false,
  nextChunkSequence: 1,
  nextSegmentSequence: 1,
  lastSubmittedTranscript: "",
  lastActivityAt: 0,
  watchdogTimer: null,
  restartInFlight: false,
  usingBrowserRecognition: false,
  sessionSegments: [],
  inputStream: null,
  selectedInputLabel: "Browser default microphone",
  preferredSinkId: "",
  preferredSinkLabel: "System default speaker",
  recentTranscriptHistory: [],
  recentPlaybackHistory: [],
  committedTranscriptLines: [],
  committedTranslationLines: [],
  interimTranscript: "",
  outputSuppressionUntil: 0,
  browserFatalError: "",
};

const rtEngineMode = document.querySelector("#rt-engine-mode");
const rtInputDevice = document.querySelector("#rt-input-device");
const rtSourceLang = document.querySelector("#rt-source-lang");
const rtTargetLang = document.querySelector("#rt-target-lang");
const rtVoiceStyle = document.querySelector("#rt-voice-style");
const rtStartBtn = document.querySelector("#rt-start-btn");
const rtStopBtn = document.querySelector("#rt-stop-btn");
const rtExportBtn = document.querySelector("#rt-export-btn");
const rtStatus = document.querySelector("#realtime-status");
const rtSessionMode = document.querySelector("#rt-session-mode");
const rtTranscriptStream = document.querySelector("#rt-transcript-stream");
const rtTranslationStream = document.querySelector("#rt-translation-stream");
const rtActivityLog = document.querySelector("#rt-activity-log");
const rtSegmentCount = document.querySelector("#rt-segment-count");
const rtQueueCount = document.querySelector("#rt-queue-count");
const rtInputLabel = document.querySelector("#rt-input-label");
const themeToggle = document.querySelector("#theme-toggle");
const rtWarningModal = document.querySelector("#rt-warning-modal");
const rtWarningText = document.querySelector("#rt-warning-text");
const rtWarningClose = document.querySelector("#rt-warning-close");

const speechLocales = {
  auto: "en-IN",
  en: "en-IN",
  bn: "bn-BD",
  hi: "hi-IN",
  as: "as-IN",
};

const API_BASE_STORAGE_KEY = "neuralbridge-api-base";
const MAX_ACTIVITY_LOG_LINES = 80;
const MAX_SESSION_SEGMENTS = 240;
const MAX_COMPLETED_SEGMENTS_IN_MEMORY = 120;
const RECENT_TEXT_MEMORY_LIMIT = 18;
const DUPLICATE_TRANSCRIPT_WINDOW_MS = 12000;
const PLAYBACK_ECHO_GUARD_MS = 2200;
const MAX_STREAM_LINES = 120;
const REALTIME_BUILD = "20260418e";

function isMobileDevice() {
  const agent = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(agent);
}

function isVoiceCaptureAllowedContext() {
  return window.isSecureContext || window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
}

function explainMobileVoiceRequirement() {
  if (isMobileDevice() && !isVoiceCaptureAllowedContext()) {
    return "Mobile voice input needs HTTPS. Text translation will work, but microphone capture usually stays blocked on http://192.168.x.x links.";
  }
  return null;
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

function appendLog(text) {
  const line = `[${new Date().toLocaleTimeString()}] ${text}`;
  const existingLines = rtActivityLog.textContent
    .split("\n")
    .map((entry) => entry.trim())
    .filter(Boolean);
  existingLines.unshift(line);
  rtActivityLog.textContent = existingLines.slice(0, MAX_ACTIVITY_LOG_LINES).join("\n");
}

function resetActivityLog() {
  rtActivityLog.textContent = `Session log cleared. Build ${REALTIME_BUILD}.`;
}

function supportsBrowserRecognition() {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function updateStatus(text) {
  if (rtStatus.textContent === text) {
    return;
  }
  rtStatus.textContent = text;
}

function setRealtimeBoxValue(element, value) {
  if (!element) {
    return;
  }

  if ("value" in element) {
    element.value = value;
    element.scrollTop = element.scrollHeight;
    return;
  }

  element.textContent = value;
}

function getRealtimeBoxValue(element) {
  if (!element) {
    return "";
  }

  if ("value" in element) {
    return element.value || "";
  }

  return element.textContent || "";
}

function appendStreamLine(store, text) {
  const normalized = normalizeRealtimeChunk(text);
  if (!normalized) {
    return;
  }

  store.push(normalized);
  if (store.length > MAX_STREAM_LINES) {
    store.splice(0, store.length - MAX_STREAM_LINES);
  }
}

function renderTranscriptStream() {
  const lines = [...rtState.committedTranscriptLines];
  if (rtState.interimTranscript) {
    lines.push(rtState.interimTranscript);
  }
  setRealtimeBoxValue(rtTranscriptStream, lines.join("\n") || "Waiting for speech...");
}

function renderTranslationStream() {
  setRealtimeBoxValue(
    rtTranslationStream,
    rtState.committedTranslationLines.join("\n") || "Translated speech will appear here."
  );
}

function selectedRealtimeEngineMode() {
  return rtEngineMode ? rtEngineMode.value : "backend";
}

function selectedRealtimeEngineLabel() {
  return selectedRealtimeEngineMode() === "backend" ? "Backend live" : "Browser speech";
}

function pruneSessionSegments() {
  if (rtState.sessionSegments.length <= MAX_SESSION_SEGMENTS) {
    return;
  }

  const pendingSegmentIds = new Set(rtState.queue.map((segment) => segment.id));
  const retained = [];
  let completedCount = 0;

  for (let index = rtState.sessionSegments.length - 1; index >= 0; index -= 1) {
    const segment = rtState.sessionSegments[index];
    const isPending = pendingSegmentIds.has(segment.id);
    const isCompleted = !isPending && (segment.status === "completed" || segment.status === "failed");

    if (isPending || !isCompleted) {
      retained.push(segment);
      continue;
    }

    if (completedCount < MAX_COMPLETED_SEGMENTS_IN_MEMORY) {
      retained.push(segment);
      completedCount += 1;
    }
  }

  rtState.sessionSegments = retained.reverse();
}

function pendingBacklogCount() {
  return (
    rtState.translationQueue.length +
    rtState.queue.length +
    (rtState.processingTranslation ? 1 : 0)
  );
}

function updateRealtimeMetrics() {
  rtSegmentCount.textContent = String(rtState.sessionSegments.length);
  rtQueueCount.textContent = String(pendingBacklogCount());
  rtInputLabel.textContent = rtState.selectedInputLabel;
}

function updateSessionMode() {
  if (!rtState.active) {
    rtSessionMode.textContent = "Stopped";
    return;
  }

  if (rtState.playbackInProgress && pendingBacklogCount()) {
    rtSessionMode.textContent = "Playing + Queue";
    return;
  }

  if (rtState.playbackInProgress) {
    rtSessionMode.textContent = "Playing";
    return;
  }

  if (pendingBacklogCount()) {
    rtSessionMode.textContent = "Processing";
    return;
  }

  rtSessionMode.textContent = "Listening";
}

function syncRealtimeButtons() {
  rtStartBtn.disabled = rtState.active;
  rtStopBtn.disabled = !rtState.active;
}

function showWarningModal(message) {
  rtWarningText.textContent = message;
  rtWarningModal.classList.remove("is-hidden");
}

function hideWarningModal() {
  rtWarningModal.classList.add("is-hidden");
}

function refreshVoices() {
  if (!("speechSynthesis" in window)) {
    rtState.availableVoices = [];
    return;
  }
  rtState.availableVoices = window.speechSynthesis.getVoices();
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

async function ensurePreferredOutputDevice() {
  if (!supportsSinkSelection()) {
    rtState.preferredSinkId = "";
    rtState.preferredSinkLabel = "System default speaker";
    return;
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  const outputs = devices.filter((device) => device.kind === "audiooutput");
  if (!outputs.length) {
    rtState.preferredSinkId = "";
    rtState.preferredSinkLabel = "System default speaker";
    return;
  }

  const bluetooth = outputs.find((device) => isBluetoothOutputLabel(device.label));
  const speaker = outputs.find(
    (device) => isSpeakerOutputLabel(device.label) && !isHeadphoneOutputLabel(device.label)
  );
  const nonHeadphone = outputs.find((device) => !isHeadphoneOutputLabel(device.label));
  const chosen = bluetooth || speaker || nonHeadphone || outputs[0];

  rtState.preferredSinkId = chosen.deviceId || "";
  rtState.preferredSinkLabel = chosen.label || "System default speaker";
}

async function applyPreferredOutputDevice(audio) {
  if (!supportsSinkSelection()) {
    return;
  }

  await ensurePreferredOutputDevice();
  if (!rtState.preferredSinkId) {
    return;
  }

  await audio.setSinkId(rtState.preferredSinkId);
}

async function unlockAudioDeviceLabels() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return;
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  stream.getTracks().forEach((track) => track.stop());
}

async function refreshDetectedMicrophones() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return [];
  }

  await unlockAudioDeviceLabels();
  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices.filter((device) => device.kind === "audioinput");
  return inputs;
}

function isHeadphoneInput(label) {
  const value = (label || "").toLowerCase();
  return (
    value.includes("headphone") ||
    value.includes("headset") ||
    value.includes("earphone") ||
    value.includes("earbud") ||
    value.includes("airpods") ||
    value.includes("bluetooth")
  );
}

function isInbuiltInput(label) {
  const value = (label || "").toLowerCase();
  if (isHeadphoneInput(value)) {
    return false;
  }
  return (
    value.includes("internal") ||
    value.includes("built-in") ||
    value.includes("array") ||
    value.includes("default") ||
    value.includes("realtek") ||
    value.includes("digital microphone") ||
    value.includes("mic array")
  );
}

async function pickInputDevice(preference) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return {
      deviceId: null,
      label: "Browser default microphone",
      matchedPreference: false,
    };
  }

  const inputs = await refreshDetectedMicrophones();
  if (!inputs.length) {
    return {
      deviceId: null,
      label: "Browser default microphone",
      matchedPreference: false,
    };
  }

  const matcher = preference === "headphone" ? isHeadphoneInput : isInbuiltInput;
  const preferred = inputs.find((device) => matcher(device.label));
  const fallback =
    preference === "headphone"
      ? inputs[0]
      : inputs.find((device) => !isHeadphoneInput(device.label)) || inputs[0];
  const selected = preferred || fallback;

  return {
    deviceId: selected.deviceId || null,
    label: selected.label || "Browser default microphone",
    matchedPreference: Boolean(preferred),
  };
}

async function attachPreferredInputStream() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Microphone access is not available in this browser.");
  }

  if (rtState.inputStream) {
    rtState.inputStream.getTracks().forEach((track) => track.stop());
    rtState.inputStream = null;
  }

  const picked = await pickInputDevice(rtInputDevice.value);

  if (rtInputDevice.value === "headphone" && !picked.matchedPreference) {
    const warningMessage = "Headphone is not connected. Please choose Inbuilt.";
    showWarningModal(warningMessage);
    updateStatus(warningMessage);
    appendLog("Headphone mode was selected, but no headphone microphone was detected.");
    throw new Error(warningMessage);
  }

  const audio = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  if (picked.deviceId) {
    audio.deviceId = { exact: picked.deviceId };
  }

  try {
    rtState.inputStream = await navigator.mediaDevices.getUserMedia({ audio });
    rtState.selectedInputLabel = picked.label;
  } catch (error) {
    rtState.inputStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    rtState.selectedInputLabel = "Browser default microphone";
    appendLog("Requested microphone route was unavailable. Using browser default microphone.");
  }

  appendLog(`Selected input device: ${rtState.selectedInputLabel}`);
  updateStatus(`Using input: ${rtState.selectedInputLabel}`);
  updateRealtimeMetrics();
}

function markRealtimeActivity() {
  rtState.lastActivityAt = Date.now();
}

function normalizeRealtimeChunk(text) {
  return text.replace(/\s+/g, " ").trim();
}

function normalizeComparisonText(text) {
  return normalizeRealtimeChunk(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeComparisonText(text) {
  return normalizeComparisonText(text)
    .split(" ")
    .map((part) => part.trim())
    .filter(Boolean);
}

function calculateTokenOverlapScore(left, right) {
  const leftTokens = tokenizeComparisonText(left);
  const rightTokens = tokenizeComparisonText(right);
  if (!leftTokens.length || !rightTokens.length) {
    return 0;
  }

  const leftSet = new Set(leftTokens);
  const rightSet = new Set(rightTokens);
  let shared = 0;
  for (const token of leftSet) {
    if (rightSet.has(token)) {
      shared += 1;
    }
  }

  return shared / Math.max(leftSet.size, rightSet.size);
}

function rememberRecentText(history, text) {
  const normalized = normalizeComparisonText(text);
  if (!normalized) {
    return;
  }

  history.unshift({
    normalized,
    raw: normalizeRealtimeChunk(text),
    at: Date.now(),
  });
  if (history.length > RECENT_TEXT_MEMORY_LIMIT) {
    history.length = RECENT_TEXT_MEMORY_LIMIT;
  }
}

function pruneRecentTextHistory(history, maxAgeMs) {
  const cutoff = Date.now() - maxAgeMs;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].at < cutoff) {
      history.splice(index, 1);
    }
  }
}

function shouldSuppressTranscriptAsDuplicate(text) {
  const normalized = normalizeComparisonText(text);
  if (!normalized) {
    return true;
  }

  pruneRecentTextHistory(rtState.recentTranscriptHistory, DUPLICATE_TRANSCRIPT_WINDOW_MS);
  pruneRecentTextHistory(rtState.recentPlaybackHistory, DUPLICATE_TRANSCRIPT_WINDOW_MS);

  if (normalized === normalizeComparisonText(rtState.lastSubmittedTranscript || "")) {
    return true;
  }

  if (
    rtState.translationQueue.some((entry) => normalizeComparisonText(entry.text) === normalized) ||
    rtState.queue.some((entry) => normalizeComparisonText(entry.transcript) === normalized)
  ) {
    return true;
  }

  if (
    rtState.recentTranscriptHistory.some((entry) => entry.normalized === normalized)
  ) {
    return true;
  }

  const veryShortPhrase = tokenizeComparisonText(text).length <= 2;
  if (!veryShortPhrase) {
    const similarRecentTranscript = rtState.recentTranscriptHistory.find(
      (entry) => calculateTokenOverlapScore(entry.raw, text) >= 0.94
    );
    if (similarRecentTranscript) {
      return true;
    }
  }

  const suppressionActive = Date.now() < rtState.outputSuppressionUntil;
  if (suppressionActive) {
    const matchingPlayback = rtState.recentPlaybackHistory.find((entry) => {
      if (entry.normalized === normalized) {
        return true;
      }
      return !veryShortPhrase && calculateTokenOverlapScore(entry.raw, text) >= 0.84;
    });
    if (matchingPlayback) {
      appendLog(`Ignored probable speaker echo: "${normalizeRealtimeChunk(text)}"`);
      return true;
    }
  }

  return false;
}

function withTimeout(promise, timeoutMs, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      window.setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs);
    }),
  ]);
}

function registerFallbackSegment(transcript, translatedText, sourceLanguage, targetLanguage, note) {
  const cleanTranscript = normalizeRealtimeChunk(transcript);
  if (!cleanTranscript) {
    return null;
  }

  const segment = buildSegmentRecord(
    rtState.nextSegmentSequence,
    cleanTranscript,
    normalizeRealtimeChunk(translatedText || cleanTranscript),
    sourceLanguage || rtSourceLang.value,
    targetLanguage || rtTargetLang.value
  );
  rtState.nextSegmentSequence += 1;
  rtState.lastSubmittedTranscript = cleanTranscript;
  rememberRecentText(rtState.recentTranscriptHistory, cleanTranscript);
  rtState.interimTranscript = "";
  appendStreamLine(rtState.committedTranscriptLines, cleanTranscript);
  appendStreamLine(rtState.committedTranslationLines, segment.translatedText);
  renderTranscriptStream();
  renderTranslationStream();
  rtState.sessionSegments.push(segment);
  pruneSessionSegments();
  rtState.queue.push(segment);
  updateRealtimeMetrics();
  updateSessionMode();
  appendLog(note || `Queued fallback segment ${segment.sequence}: "${segment.transcript}"`);
  return segment;
}

function buildSegmentRecord(sequence, transcript, translatedText, sourceLanguage, targetLanguage) {
  return {
    id: `segment-${sequence}`,
    sequence,
    createdAt: new Date().toLocaleTimeString(),
    transcript,
    translatedText,
    sourceLanguage,
    targetLanguage,
    status: "queued",
    audioReady: false,
    audioUrl: null,
    audioMimeType: "",
    ttsBackend: "",
    ttsNotes: "",
    ttsPromise: null,
  };
}

function releaseSegmentAudio(segment) {
  if (segment && segment.audioUrl) {
    URL.revokeObjectURL(segment.audioUrl);
    segment.audioUrl = null;
    segment.audioReady = false;
    segment.audioMimeType = "";
  }
}

function resetRealtimeStateForNewSession() {
  rtState.queue.forEach((segment) => releaseSegmentAudio(segment));
  rtState.translationQueue = [];
  rtState.queue = [];
  rtState.processingTranslation = false;
  rtState.processingPlayback = false;
  rtState.playbackInProgress = false;
  rtState.browserSpeaking = false;
  rtState.nextChunkSequence = 1;
  rtState.nextSegmentSequence = 1;
  rtState.lastSubmittedTranscript = "";
  rtState.watchdogTimer = null;
  rtState.restartInFlight = false;
  rtState.usingBrowserRecognition = false;
  rtState.sessionSegments = [];
  rtState.selectedInputLabel = "Browser default microphone";
  rtState.activeAudio = null;
  rtState.activeUtterance = null;
  rtState.recognition = null;
  rtState.recentTranscriptHistory = [];
  rtState.recentPlaybackHistory = [];
  rtState.committedTranscriptLines = [];
  rtState.committedTranslationLines = [];
  rtState.interimTranscript = "";
  rtState.outputSuppressionUntil = 0;
  rtState.browserFatalError = "";
  resetActivityLog();
  renderTranscriptStream();
  renderTranslationStream();
  updateRealtimeMetrics();
  updateSessionMode();
  syncRealtimeButtons();
}

function registerTranscriptResult(payload, sequence) {
  const transcript = normalizeRealtimeChunk(payload.transcript_text || "");
  if (!transcript) {
    return null;
  }

  if (transcript === rtState.lastSubmittedTranscript) {
    appendLog(`Skipped a duplicate speech segment at queue position ${sequence}.`);
    return null;
  }

  rtState.lastSubmittedTranscript = transcript;
  rememberRecentText(rtState.recentTranscriptHistory, transcript);
  rtState.interimTranscript = "";
  appendStreamLine(rtState.committedTranscriptLines, transcript);
  renderTranscriptStream();

  const translatedText = normalizeRealtimeChunk(payload.translated_text || transcript);
  const segment = buildSegmentRecord(
    rtState.nextSegmentSequence,
    transcript,
    translatedText,
    payload.source_language || rtSourceLang.value,
    payload.target_language || rtTargetLang.value
  );
  rtState.nextSegmentSequence += 1;
  appendStreamLine(rtState.committedTranslationLines, translatedText);
  renderTranslationStream();
  rtState.sessionSegments.push(segment);
  pruneSessionSegments();
  rtState.queue.push(segment);
  updateRealtimeMetrics();
  updateSessionMode();
  appendLog(`Queued segment ${segment.sequence}: "${segment.transcript}"`);
  return segment;
}

function splitLongTranscriptForRealtime(transcript) {
  const normalized = normalizeRealtimeChunk(transcript);
  if (!normalized) {
    return [];
  }

  const words = normalized.split(" ");
  if (words.length <= 18 && normalized.length <= 120) {
    return [normalized];
  }

  const phraseCandidates = normalized
    .split(/(?<=[,.;!?])\s+/)
    .map((part) => normalizeRealtimeChunk(part))
    .filter(Boolean);

  const baseParts = phraseCandidates.length ? phraseCandidates : [normalized];
  const results = [];

  for (const part of baseParts) {
    const partWords = part.split(" ");
    if (partWords.length <= 18 && part.length <= 120) {
      results.push(part);
      continue;
    }

    let current = [];
    for (const word of partWords) {
      const candidate = normalizeRealtimeChunk([...current, word].join(" "));
      if (candidate.length > 120 || current.length >= 14) {
        if (current.length) {
          results.push(current.join(" "));
        }
        current = [word];
      } else {
        current.push(word);
      }
    }

    if (current.length) {
      results.push(current.join(" "));
    }
  }

  return results.filter(Boolean);
}

function enqueueTranscriptForTranslation(transcript, sourceLabel = "browser recognition") {
  const normalizedTranscript = normalizeRealtimeChunk(transcript);
  if (!normalizedTranscript || !rtState.active) {
    return;
  }

  const transcriptParts = splitLongTranscriptForRealtime(normalizedTranscript);
  let queuedCount = 0;

  for (const part of transcriptParts) {
    if (shouldSuppressTranscriptAsDuplicate(part)) {
      continue;
    }

    const alreadyQueued = rtState.translationQueue.some(
      (entry) => normalizeComparisonText(entry.text) === normalizeComparisonText(part)
    );
    if (alreadyQueued) {
      continue;
    }

    rtState.translationQueue.push({
      sessionId: rtState.sessionId,
      text: part,
      sourceLabel,
      sequence: rtState.nextChunkSequence,
    });
    rtState.nextChunkSequence += 1;
    queuedCount += 1;
  }

  if (!queuedCount) {
    appendLog(`Skipped duplicate transcript from ${sourceLabel}.`);
    return;
  }

  if (transcriptParts.length > 1) {
    appendLog(`Split a long sentence into ${transcriptParts.length} smaller playback parts.`);
  }

  updateRealtimeMetrics();
  updateSessionMode();
  processTranslationQueue();
}

async function translateTranscriptText(transcriptEntry) {
  const normalizedTranscript = normalizeRealtimeChunk(transcriptEntry.text);
  if (!normalizedTranscript || !rtState.active) {
    return;
  }

  updateStatus(
    rtState.playbackInProgress
      ? "Current output is playing. New sentence is being translated in the queue..."
      : "Translating the latest sentence..."
  );

  const response = await withTimeout(
    apiRequest("/api/translate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text: normalizedTranscript,
        source_lang: rtSourceLang.value,
        target_lang: rtTargetLang.value,
      }),
    }),
    15000,
    "Text translation request"
  );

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
      `Translation failed with status ${response.status}`
    );
  }

  const segment = registerTranscriptResult(
    {
      transcript_text: normalizedTranscript,
      translated_text: payload.translated_text || "",
      source_language: payload.source_language || rtSourceLang.value,
      target_language: payload.target_language || rtTargetLang.value,
    },
    transcriptEntry.sequence
  );

  if (segment) {
    void warmPlaybackAsset(segment);
    processQueue();
    updateStatus(
      rtState.playbackInProgress
        ? "Sentence captured. It will play right after the current output."
        : "Sentence translated. Playing output..."
    );
  }
}

async function processTranslationQueue() {
  if (rtState.processingTranslation || !rtState.translationQueue.length || !rtState.active) {
    return;
  }

  rtState.processingTranslation = true;
  updateRealtimeMetrics();
  updateSessionMode();

  while (rtState.active && rtState.translationQueue.length) {
    const entry = rtState.translationQueue[0];
    if (entry.sessionId !== rtState.sessionId) {
      rtState.translationQueue.shift();
      continue;
    }

    try {
      await translateTranscriptText(entry);
    } catch (error) {
      appendLog(`Sentence translation failed: ${error.message || "unknown error"}`);
      const fallbackSegment = registerFallbackSegment(
        entry.text,
        entry.text,
        rtSourceLang.value,
        rtTargetLang.value,
        `Translation failed for a sentence, so the original transcript was kept in the live queue: "${normalizeRealtimeChunk(entry.text)}"`
      );
      if (fallbackSegment) {
        void warmPlaybackAsset(fallbackSegment);
        processQueue();
      }
      updateStatus("One sentence could not be translated cleanly. The session kept running with transcript fallback.");
    } finally {
      rtState.translationQueue.shift();
      updateRealtimeMetrics();
      updateSessionMode();
    }
  }

  rtState.processingTranslation = false;
  updateRealtimeMetrics();
  updateSessionMode();
}

async function primeRealtimeAudio() {
  if (rtState.audioPrimed) {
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
  } catch (error) {
    appendLog("Audio unlock will wait for the browser's next media gesture.");
  }

  rtState.audioPrimed = true;
}

function pickBrowserVoice(langCode, style) {
  const prefix = (speechLocales[langCode] || "en").slice(0, 2).toLowerCase();
  const matches = rtState.availableVoices.filter(
    (voice) => voice.lang && voice.lang.toLowerCase().startsWith(prefix)
  );
  if (!matches.length) {
    return null;
  }

  const styleHint = style.toLowerCase();
  return (
    matches.find((voice) => {
      const label = `${voice.name} ${voice.voiceURI}`.toLowerCase();
      return label.includes(styleHint);
    }) || matches[0]
  );
}

async function fetchBackendTTS(text, langCode) {
  const response = await withTimeout(apiRequest("/api/tts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text,
      target_lang: langCode,
    }),
  }), 15000, "TTS request");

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

  return {
    audioBlob: await response.blob(),
    backendName: response.headers.get("X-TTS-Backend") || "backend-tts",
    notes: response.headers.get("X-TTS-Notes") || "",
  };
}

async function warmPlaybackAsset(segment) {
  if (!segment) {
    return;
  }

  if (segment.audioReady) {
    return;
  }

  if (segment.ttsPromise) {
    await segment.ttsPromise;
    return;
  }

  const targetLang = segment.targetLanguage || rtTargetLang.value;
  const voiceStyle = rtVoiceStyle.value;
  const browserVoice = pickBrowserVoice(targetLang, voiceStyle);
  const shouldUseBackend =
    targetLang === "bn" ||
    targetLang === "as" ||
    !browserVoice ||
    supportsSinkSelection();

  if (!shouldUseBackend) {
    segment.ttsBackend = "browser-speech";
    return;
  }

  segment.ttsPreparing = true;
  segment.ttsPromise = (async () => {
    try {
      const tts = await fetchBackendTTS(segment.translatedText, targetLang);
      segment.audioUrl = URL.createObjectURL(tts.audioBlob);
      segment.audioReady = true;
      segment.audioMimeType = tts.audioBlob.type || "audio/mpeg";
      segment.ttsBackend = tts.backendName;
      segment.ttsNotes = tts.notes;
    } catch (error) {
      segment.ttsBackend = "browser-fallback";
      segment.ttsNotes = error.message || "Backend TTS could not warm the segment.";
      appendLog(`Warm TTS fallback for segment ${segment.sequence}: ${segment.ttsNotes}`);
    } finally {
      segment.ttsPreparing = false;
      segment.ttsPromise = null;
    }
  })();
  await segment.ttsPromise;
}

async function playPreparedAudio(segment) {
  if (!segment.audioUrl) {
    throw new Error("Prepared audio was not available.");
  }

  const audio = new Audio(segment.audioUrl);
  rtState.activeAudio = audio;
  audio.preload = "auto";
  audio.playsInline = true;
  audio.volume = 0.72;
  await applyPreferredOutputDevice(audio);
  await new Promise((resolve, reject) => {
    const cleanup = () => {
      if (rtState.activeAudio === audio) {
        rtState.activeAudio = null;
      }
    };

    audio.addEventListener(
      "ended",
      () => {
        cleanup();
        resolve();
      },
      { once: true }
    );

    audio.addEventListener(
      "error",
      () => {
        cleanup();
        reject(new Error("Audio playback failed."));
      },
      { once: true }
    );

    audio
      .play()
      .catch((error) => {
        cleanup();
        reject(error);
      });
  });
}

async function playBrowserSpeech(segment) {
  const targetLang = segment.targetLanguage || rtTargetLang.value;
  const voiceStyle = rtVoiceStyle.value;
  const browserVoice = pickBrowserVoice(targetLang, voiceStyle);
  if (!("speechSynthesis" in window) || !browserVoice) {
    throw new Error("No supported speech output voice is available.");
  }

  await new Promise((resolve, reject) => {
    rtState.browserSpeaking = true;
    const utterance = new SpeechSynthesisUtterance(segment.translatedText);
    rtState.activeUtterance = utterance;
    utterance.lang = speechLocales[targetLang] || "en-IN";
    utterance.voice = browserVoice;
    utterance.rate = voiceStyle === "male" ? 0.94 : 1.02;
    utterance.volume = 0.72;
    utterance.onend = () => {
      rtState.browserSpeaking = false;
      rtState.activeUtterance = null;
      resolve();
    };
    utterance.onerror = () => {
      rtState.browserSpeaking = false;
      rtState.activeUtterance = null;
      reject(new Error("Browser speech playback failed."));
    };
    window.speechSynthesis.speak(utterance);
  });
}

async function playSegment(segment) {
  if (segment.audioReady && segment.audioUrl) {
    await playPreparedAudio(segment);
    return;
  }

  await warmPlaybackAsset(segment);
  if (segment.audioReady && segment.audioUrl) {
    await playPreparedAudio(segment);
    return;
  }

  await playBrowserSpeech(segment);
}

function warmNextQueuedSegment() {
  const nextSegment = rtState.queue.find((segment) => !segment.audioReady && !segment.ttsPreparing);
  if (nextSegment) {
    void warmPlaybackAsset(nextSegment);
  }
}

async function processQueue() {
  if (rtState.processingPlayback || !rtState.queue.length || !rtState.active) {
    return;
  }

  rtState.processingPlayback = true;
  updateSessionMode();

  while (rtState.active && rtState.queue.length) {
    const nextItem = rtState.queue[0];
    try {
      nextItem.status = "playing";
      appendLog(`Playing queued translation for "${nextItem.transcript}"`);
      updateStatus(
        pendingBacklogCount() > 1
          ? "Playing translated voice while keeping the rest in queue..."
          : "Playing translated voice..."
      );
      rtState.playbackInProgress = true;
      updateSessionMode();
      warmNextQueuedSegment();
      await withTimeout(
        playSegment(nextItem),
        Math.max(30000, nextItem.translatedText.length * 180),
        "Speech playback"
      );
      nextItem.status = "completed";
      rememberRecentText(rtState.recentPlaybackHistory, nextItem.translatedText);
      rtState.outputSuppressionUntil = Date.now() + PLAYBACK_ECHO_GUARD_MS;
    } catch (error) {
      nextItem.status = "failed";
      appendLog(`Realtime playback issue: ${error.message || "unknown error"}`);
      updateStatus("One queued speech segment could not be played.");
    } finally {
      rtState.queue.shift();
      releaseSegmentAudio(nextItem);
      rtState.playbackInProgress = false;
      updateRealtimeMetrics();
      updateSessionMode();
    }
  }

  rtState.processingPlayback = false;
  updateSessionMode();
  updateStatus(
    pendingBacklogCount()
      ? "Realtime backlog is still being processed..."
      : "Listening continuously..."
  );
}

async function ensureRealtimeMicrophonePermission() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return;
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  stream.getTracks().forEach((track) => track.stop());
}

function stopWatchdog() {
  if (rtState.watchdogTimer) {
    clearInterval(rtState.watchdogTimer);
    rtState.watchdogTimer = null;
  }
}

async function recoverRealtimeEngine(reason) {
  if (!rtState.active || rtState.restartInFlight) {
    return;
  }

  rtState.restartInFlight = true;
  appendLog(`Realtime engine recovery started: ${reason}`);

  try {
    if (rtState.recognition) {
      try {
        rtState.recognition.onresult = null;
        rtState.recognition.onend = null;
        rtState.recognition.onerror = null;
        rtState.recognition.stop();
      } catch (error) {}
      rtState.recognition = null;
    }

    await startBrowserRecognition();
    markRealtimeActivity();
    updateStatus("Realtime listener recovered automatically.");
    appendLog("Browser recognition recovered automatically.");
  } catch (error) {
    appendLog(`Realtime recovery failed: ${error.message || "unknown error"}`);
    updateStatus("Realtime recovery is waiting for browser speech access...");
  } finally {
    rtState.restartInFlight = false;
  }
}

function startWatchdog() {
  stopWatchdog();
  rtState.watchdogTimer = window.setInterval(() => {
    if (!rtState.active || rtState.restartInFlight) {
      return;
    }

    const idleMs = Date.now() - rtState.lastActivityAt;
    if (idleMs < 25000) {
      return;
    }

    if (rtState.playbackInProgress || pendingBacklogCount()) {
      return;
    }

    void recoverRealtimeEngine(`idle for ${Math.round(idleMs / 1000)} seconds`);
  }, 5000);
}

function createBrowserRecognition() {
  const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognitionClass) {
    return null;
  }

  const recognition = new SpeechRecognitionClass();
  recognition.lang = speechLocales[rtSourceLang.value] || "en-IN";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    markRealtimeActivity();
    appendLog("Browser speech recognition is active.");
    updateStatus(`${selectedRealtimeEngineLabel()} is listening continuously. Sentence end will translate instantly.`);
  };

  recognition.onresult = (event) => {
    let finalParts = [];
    let interimParts = [];

    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const part = normalizeRealtimeChunk(event.results[i][0].transcript || "");
      if (!part) {
        continue;
      }

      if (event.results[i].isFinal) {
        finalParts.push(part);
      } else {
        interimParts.push(part);
      }
    }

    if (interimParts.length) {
      const interimText = interimParts.join(" ");
      if (rtState.interimTranscript !== interimText) {
        rtState.interimTranscript = interimText;
        renderTranscriptStream();
      }
      updateStatus(
        rtState.playbackInProgress
          ? "Output is playing. Listening for the next sentence..."
          : "Listening for sentence completion..."
      );
    }

    if (!finalParts.length) {
      return;
    }

    const finalTranscript = normalizeRealtimeChunk(finalParts.join(" "));
    if (!finalTranscript) {
      return;
    }

    rtState.interimTranscript = "";
    renderTranscriptStream();
    markRealtimeActivity();
    enqueueTranscriptForTranslation(finalTranscript);
  };

  recognition.onerror = (event) => {
    markRealtimeActivity();
    const errorCode = event.error || "unknown";
    appendLog(`Browser recognition error: ${errorCode}`);
    if (["audio-capture", "language-not-supported", "not-allowed", "service-not-allowed"].includes(errorCode)) {
      rtState.browserFatalError = errorCode;
      updateStatus("Browser live speech is blocked. Allow microphone access or try Chrome over HTTPS.");
      return;
    }

    if (rtState.active && ["network", "no-speech"].includes(errorCode)) {
      updateStatus(`${selectedRealtimeEngineLabel()} is reconnecting after a speech service interruption...`);
      window.setTimeout(() => {
        if (!rtState.active) {
          return;
        }
        void recoverRealtimeEngine(`browser error: ${errorCode}`);
      }, 350);
    }
  };

  recognition.onend = () => {
    if (!rtState.active || rtState.recognition !== recognition) {
      return;
    }

    window.setTimeout(() => {
      if (!rtState.active || rtState.recognition !== recognition) {
        return;
      }
      try {
        recognition.start();
      } catch (error) {
        appendLog("Browser recognition restart is waiting for the browser.");
      }
    }, 250);
  };

  return recognition;
}

async function startBrowserRecognition() {
  const recognition = createBrowserRecognition();
  if (!recognition) {
    throw new Error("Browser speech recognition is unavailable.");
  }

  rtState.usingBrowserRecognition = true;
  rtState.recognition = recognition;
  recognition.start();
}

async function startRealtimeSession() {
  if (rtState.active) {
    return;
  }

  const mobileVoiceRequirement = explainMobileVoiceRequirement();
  if (mobileVoiceRequirement) {
    updateStatus(mobileVoiceRequirement);
    rtSessionMode.textContent = "Blocked";
    showWarningModal(mobileVoiceRequirement);
    appendLog(mobileVoiceRequirement);
    return;
  }

  if (!supportsBrowserRecognition()) {
    const unsupportedMessage = isMobileDevice()
      ? "This mobile browser does not support live browser speech here. Use Chrome with HTTPS for microphone access."
      : "This browser does not support live browser speech recognition.";
    updateStatus(unsupportedMessage);
    appendLog(unsupportedMessage);
    return;
  }

  resetRealtimeStateForNewSession();
  await primeRealtimeAudio();
  try {
    hideWarningModal();
    await ensureRealtimeMicrophonePermission();
    await attachPreferredInputStream();
  } catch (error) {
    appendLog(`Could not start microphone capture: ${error.message || "unknown error"}`);
    updateStatus("Could not start microphone capture.");
    return;
  }

  rtState.active = true;
  rtState.sessionId += 1;
  markRealtimeActivity();
  syncRealtimeButtons();
  startWatchdog();
  try {
    const preferredEngine = selectedRealtimeEngineMode();
    await startBrowserRecognition();
    updateSessionMode();
    appendLog(
      preferredEngine === "backend"
        ? "Realtime session started in backend live mode with fast browser capture plus backend translation and voice."
        : "Realtime session started in browser speech mode."
    );
  } catch (error) {
    rtState.active = false;
    appendLog(`Could not start realtime capture: ${error.message || "unknown error"}`);
    updateStatus("Could not start realtime capture.");
    syncRealtimeButtons();
  }
}

function stopRealtimeSession() {
  rtState.active = false;
  stopWatchdog();
  rtState.restartInFlight = false;
  if (rtState.recognition) {
    try {
      rtState.recognition.onresult = null;
      rtState.recognition.onend = null;
      rtState.recognition.onerror = null;
      rtState.recognition.stop();
    } catch (error) {}
    rtState.recognition = null;
  }
  rtState.usingBrowserRecognition = false;
  if (rtState.inputStream) {
    rtState.inputStream.getTracks().forEach((track) => track.stop());
    rtState.inputStream = null;
  }

  if (rtState.activeAudio) {
    rtState.activeAudio.pause();
    rtState.activeAudio = null;
  }
  if (rtState.activeUtterance || rtState.browserSpeaking) {
    window.speechSynthesis.cancel();
    rtState.activeUtterance = null;
    rtState.browserSpeaking = false;
  }
  rtState.translationQueue = [];
  rtState.queue.forEach((segment) => releaseSegmentAudio(segment));
  rtState.queue = [];
  rtState.processingTranslation = false;
  rtState.processingPlayback = false;
  rtState.playbackInProgress = false;
  rtState.selectedInputLabel = "Browser default microphone";
  rtState.outputSuppressionUntil = 0;
  appendLog("Realtime session manually stopped.");
  updateStatus("Realtime session stopped.");
  updateSessionMode();
  updateRealtimeMetrics();
  syncRealtimeButtons();
}

function exportRealtimeSession() {
  if (!rtState.sessionSegments.length) {
    updateStatus("No realtime session transcript is available to export.");
    return;
  }

  const transcript = [
    "NeuralBridge Online Realtime Session",
    `Exported: ${new Date().toLocaleString()}`,
    `Input language: ${rtSourceLang.options[rtSourceLang.selectedIndex].text}`,
    `Output language: ${rtTargetLang.options[rtTargetLang.selectedIndex].text}`,
    `Voice style: ${rtVoiceStyle.value}`,
    `Input device mode: ${rtInputDevice.value}`,
    "",
    "Captured segments:",
    ...rtState.sessionSegments.map(
      (segment) =>
        `${segment.sequence}. [${segment.createdAt}] (${segment.status || "queued"}) ${segment.transcript}\n   -> ${segment.translatedText}`
    ),
    "",
    "Latest translated stream:",
    getRealtimeBoxValue(rtTranslationStream).trim(),
  ].join("\n");

  const blob = new Blob([transcript], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `neuralbridge-realtime-session-${Date.now()}.txt`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  updateStatus("Realtime session exported.");
}

themeToggle.addEventListener("click", toggleTheme);
rtStartBtn.addEventListener("click", startRealtimeSession);
rtStopBtn.addEventListener("click", stopRealtimeSession);
rtExportBtn.addEventListener("click", exportRealtimeSession);
rtWarningClose.addEventListener("click", hideWarningModal);
rtEngineMode.addEventListener("change", () => {
  if (!rtState.active) {
    updateStatus(`${selectedRealtimeEngineLabel()} is ready.`);
    return;
  }

  updateStatus(`Switching to ${selectedRealtimeEngineLabel()}...`);
  void recoverRealtimeEngine("engine mode changed");
});
rtSourceLang.addEventListener("change", () => {
  if (!rtState.active) {
    return;
  }

  updateStatus("Applying the new input language to live speech recognition...");
  void recoverRealtimeEngine("input language changed");
});
rtInputDevice.addEventListener("change", async () => {
  const inputs = await refreshDetectedMicrophones();
  if (!inputs.length) {
    return;
  }
});

loadInitialTheme();
refreshVoices();
if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = refreshVoices;
}
const initialMobileVoiceRequirement = explainMobileVoiceRequirement();
if (initialMobileVoiceRequirement) {
  updateStatus(initialMobileVoiceRequirement);
  appendLog(initialMobileVoiceRequirement);
} else {
  updateStatus(`Ready for live speech translation without recorded chunk capture. Build ${REALTIME_BUILD}.`);
}
updateRealtimeMetrics();
syncRealtimeButtons();
resetActivityLog();
refreshDetectedMicrophones().catch(() => {});
