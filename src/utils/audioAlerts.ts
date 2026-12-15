// Web Audio API Synthesizer for Sales Radar Notifications
// 0 external audio files, 0 latency, 100% reliable across all browsers

let audioCtx: AudioContext | null = null;
let isAudioUnlocked = false;
let unlockedAudioEl: HTMLAudioElement | null = null;
const audioReadyListeners = new Set<(ready: boolean) => void>();

export type SoundLogCategory =
  | "visitor"
  | "message"
  | "email"
  | "chat"
  | "csat"
  | "call"
  | "preview"
  | "test";

export type SoundLogOutcome = "played" | "muted" | "debounced" | "blocked";

export type SoundLogSource =
  | "polling"
  | "websocket"
  | "radar"
  | "call"
  | "settings"
  | "manual"
  | "unknown";

export interface SoundDebugEntry {
  id: string;
  timestamp: number;
  category: SoundLogCategory;
  presetId: string;
  presetLabel: string;
  reason: string;
  detail?: string;
  brandName?: string;
  outcome: SoundLogOutcome;
  source: SoundLogSource;
}

export interface SoundAlertReasonInfo {
  reason?: string;
  detail?: string;
  brandName?: string;
  source?: SoundLogSource;
  categoryOverride?: SoundLogCategory;
  bypassDebounce?: boolean;
}

const SOUND_MUTED_STORAGE_KEY = "publishflow_sound_muted";
const SOUND_LOG_STORAGE_KEY = "publishflow_sound_debug_log";
const MAX_SOUND_LOG_ENTRIES = 200;

let soundMutedCache: boolean | null = null;
let soundLogCache: SoundDebugEntry[] | null = null;
let storageListenerAttached = false;

const soundStateListeners = new Set<(state: { ready: boolean; muted: boolean }) => void>();
const soundLogListeners = new Set<(entries: SoundDebugEntry[]) => void>();

function readMutedFromStorage(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SOUND_MUTED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function readLogsFromStorage(): SoundDebugEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SOUND_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_SOUND_LOG_ENTRIES) : [];
  } catch {
    return [];
  }
}

function ensureStorageSync() {
  if (typeof window === "undefined" || storageListenerAttached) return;
  storageListenerAttached = true;
  window.addEventListener("storage", (e) => {
    if (e.key === SOUND_MUTED_STORAGE_KEY) {
      soundMutedCache = e.newValue === "true";
      if (soundMutedCache) {
        stopCallTones();
        try { window.speechSynthesis?.cancel(); } catch {}
      }
      notifySoundState();
    } else if (e.key === SOUND_LOG_STORAGE_KEY) {
      soundLogCache = readLogsFromStorage();
      notifySoundLogs();
    }
  });
}

export function isSoundMuted(): boolean {
  if (typeof window === "undefined") return false;
  ensureStorageSync();
  if (soundMutedCache === null) {
    soundMutedCache = readMutedFromStorage();
  }
  return soundMutedCache;
}

function notifySoundState() {
  const ready = isAudioReady();
  const muted = isSoundMuted();
  audioReadyListeners.forEach((cb) => {
    try { cb(ready); } catch {}
  });
  soundStateListeners.forEach((cb) => {
    try { cb({ ready, muted }); } catch {}
  });
}

function notifySoundLogs() {
  const snapshot = getSoundDebugLogs();
  soundLogListeners.forEach((cb) => {
    try { cb(snapshot); } catch {}
  });
}

export function getSoundState(): { ready: boolean; muted: boolean } {
  return { ready: isAudioReady(), muted: isSoundMuted() };
}

export function subscribeSoundState(
  cb: (state: { ready: boolean; muted: boolean }) => void
): () => void {
  ensureStorageSync();
  soundStateListeners.add(cb);
  return () => {
    soundStateListeners.delete(cb);
  };
}

export function getSoundDebugLogs(): SoundDebugEntry[] {
  if (typeof window === "undefined") return [];
  ensureStorageSync();
  if (soundLogCache === null) {
    soundLogCache = readLogsFromStorage();
  }
  return soundLogCache;
}

export function subscribeSoundLogs(cb: (entries: SoundDebugEntry[]) => void): () => void {
  ensureStorageSync();
  soundLogListeners.add(cb);
  return () => {
    soundLogListeners.delete(cb);
  };
}

export function clearSoundDebugLogs(): void {
  soundLogCache = [];
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(SOUND_LOG_STORAGE_KEY);
    } catch {}
  }
  notifySoundLogs();
}

function appendSoundDebugLog(
  entry: Omit<SoundDebugEntry, "id" | "timestamp">
): void {
  if (typeof window === "undefined") return;
  const current = getSoundDebugLogs();
  const nextEntry: SoundDebugEntry = {
    id: `snd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
    ...entry,
  };
  const next = [nextEntry, ...current].slice(0, MAX_SOUND_LOG_ENTRIES);
  soundLogCache = next;
  try {
    window.localStorage.setItem(SOUND_LOG_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  notifySoundLogs();
}

export function setSoundMuted(muted: boolean): void {
  soundMutedCache = Boolean(muted);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SOUND_MUTED_STORAGE_KEY, soundMutedCache ? "true" : "false");
    } catch {}
  }
  if (soundMutedCache) {
    stopCallTones();
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  }
  notifySoundState();
}

export function toggleSoundMuted(): boolean {
  const nextMuted = !isSoundMuted();
  setSoundMuted(nextMuted);
  if (!nextMuted) {
    performGestureUnlock(true, "Unmuted & Enabled Sound Alerts");
  }
  return nextMuted;
}

function notifyAudioReady(_ready: boolean) {
  notifySoundState();
}

export function isAudioReady(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(isAudioUnlocked && audioCtx && audioCtx.state === "running");
}

export function subscribeAudioReady(cb: (ready: boolean) => void): () => void {
  audioReadyListeners.add(cb);
  return () => {
    audioReadyListeners.delete(cb);
  };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const win = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioContextClass = win.AudioContext || win.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
      audioCtx.onstatechange = () => {
        const running = audioCtx?.state === "running";
        if (running) isAudioUnlocked = true;
        notifyAudioReady(Boolean(isAudioUnlocked && running));
      };
    }
  }
  return audioCtx;
}

/**
 * Plays a 1-sample silent buffer + silent WAV on a persistent HTMLAudioElement
 * inside a user gesture so both Web Audio and background-tab HTML5 Audio stay unlocked.
 */
function performGestureUnlock(withFeedbackTone = false, reasonLabel = "Sound Unlocked / Manual Test") {
  if (typeof window === "undefined") return;
  try {
    const playFeedback = () => {
      if (!withFeedbackTone || isSoundMuted()) return;
      lastChimeByCategory.visitor = 0;
      lastGlobalChimeAt = 0;
      playPresetInternal(findSoundPreset("doorbell", "visitor"), "test", {
        bypassDebounce: true,
        reason: reasonLabel,
        source: "manual",
      });
    };

    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === "suspended") {
        ctx.resume().then(() => {
          isAudioUnlocked = true;
          notifyAudioReady(true);
          playFeedback();
        }).catch(() => {
          playFeedback();
        });
      } else if (ctx.state === "running") {
        isAudioUnlocked = true;
        notifyAudioReady(true);
        playFeedback();
      }

      try {
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      } catch {}
    } else {
      playFeedback();
    }

    // Pre-warm a single persistent HTMLAudioElement during the user gesture
    // Reusing this unlocked instance allows chimes to play even when the tab is in the background!
    if (!unlockedAudioEl) {
      const silentUri = generateWavDataUri([{ freq: 440, dur: 0.02, vol: 0.0001 }]);
      unlockedAudioEl = new Audio(silentUri);
      unlockedAudioEl.volume = 0.001;
      unlockedAudioEl.play().then(() => {
        unlockedAudioEl?.pause();
        if (unlockedAudioEl) unlockedAudioEl.currentTime = 0;
        isAudioUnlocked = true;
        notifyAudioReady(true);
      }).catch(() => {});
    }
  } catch {}
}

export function unlockAudioManually(): void {
  if (isSoundMuted()) {
    setSoundMuted(false);
  }
  performGestureUnlock(true, "Manual Enable / Sound Test");
}

/**
 * Runs an audio callback safely ensuring the AudioContext is resumed and running.
 */
function runWithAudioContext(callback: (ctx: AudioContext) => void) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().then(() => {
        isAudioUnlocked = true;
        notifyAudioReady(true);
        callback(ctx);
      }).catch(() => {
        try { callback(ctx); } catch {}
      });
    } else {
      callback(ctx);
    }
  } catch (err) {
    console.warn("AudioContext playback error:", err);
  }
}

// HTML5 Audio Fallback Synthesizer for Background Tabs
// Ensures audio alerts ring even if the tab is in the background, minimized, or unfocused!
function generateWavDataUri(notes: { freq: number; dur: number; vol?: number }[], sampleRate = 22050): string {
  let totalDuration = 0;
  for (const n of notes) totalDuration += n.dur;
  const totalSamples = Math.floor(sampleRate * totalDuration);
  const buffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buffer);

  // RIFF header
  view.setUint32(0, 0x52494646, false); // "RIFF"
  view.setUint32(4, 36 + totalSamples * 2, true);
  view.setUint32(8, 0x57415645, false); // "WAVE"
  view.setUint32(12, 0x666d7420, false); // "fmt "
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461, false); // "data"
  view.setUint32(40, totalSamples * 2, true);

  let offset = 44;
  for (const n of notes) {
    const noteSamples = Math.floor(sampleRate * n.dur);
    const vol = n.vol ?? 0.35;
    for (let i = 0; i < noteSamples; i++) {
      const t = i / sampleRate;
      const attack = Math.min(1, i / (sampleRate * 0.015));
      const decay = Math.exp(-3.5 * (i / noteSamples));
      const sample = Math.sin(2 * Math.PI * n.freq * t) * attack * decay * vol;
      const intSample = Math.max(-32768, Math.min(32767, Math.floor(sample * 32767)));
      view.setInt16(offset, intSample, true);
      offset += 2;
    }
  }

  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return "data:audio/wav;base64," + btoa(binary);
}

let cachedVisitorChimeUri: string | null = null;
let cachedNewChatChimeUri: string | null = null;
let cachedMessageChimeUri: string | null = null;

function playHtml5Audio(uri: string, onFail?: () => void) {
  try {
    if (typeof window === "undefined" || !uri) return;
    // Reuse pre-unlocked element when available so Chrome permits background-tab chimes!
    const audio = unlockedAudioEl || new Audio();
    audio.src = uri;
    audio.volume = 0.9;
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        if (onFail) onFail();
      });
    }
  } catch {
    if (onFail) onFail();
  }
}

/**
 * Dispatches a native OS desktop notification when permitted.
 * Uses `silent: true` so the OS does not stack a second sound on top of our synthesized chime.
 */
export function showDesktopNotification(title: string, options?: NotificationOptions | string) {
  try {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission === "granted") {
      const normalizedOptions: NotificationOptions =
        typeof options === "string" ? { body: options } : options || {};
      const notif = new Notification(title, {
        icon: "/favicon.ico",
        badge: "/favicon.ico",
        silent: true,
        ...normalizedOptions,
      });
      notif.onclick = () => {
        try {
          window.focus();
        } catch {}
        notif.close();
      };
    }
  } catch (err) {
    console.warn("Desktop notification error:", err);
  }
}

/**
 * Requests desktop notification permission safely on user gesture.
 */
export async function requestDesktopNotificationPermission(): Promise<boolean> {
  try {
    if (typeof window === "undefined" || !("Notification" in window)) return false;
    if (Notification.permission === "granted") return true;
    if (Notification.permission !== "denied") {
      const res = await Notification.requestPermission();
      return res === "granted";
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Unlocks Web Audio API on the first user interaction (click, keypress, touch)
 * to comply with modern browser autoplay policies.
 */
export function initAudioUnlock() {
  if (typeof window === "undefined") return;

  const unlock = () => {
    performGestureUnlock(false);

    // Auto-prompt desktop notifications permission on user gesture if not asked yet
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
      try {
        Notification.requestPermission().catch(() => {});
      } catch {}
    }

    if (isAudioReady()) {
      window.removeEventListener("click", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("touchstart", unlock);
      window.removeEventListener("mousedown", unlock);
      window.removeEventListener("pointerdown", unlock);
    }
  };

  if (!isAudioReady()) {
    window.addEventListener("click", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    window.addEventListener("touchstart", unlock, { passive: true });
    window.addEventListener("mousedown", unlock, { passive: true });
    window.addEventListener("pointerdown", unlock, { passive: true });
  }
}

export interface SoundPresetDefinition {
  id: string;
  label: string;
  description: string;
  oscType: OscillatorType;
  notes: { freq: number; time: number; dur: number; vol: number }[];
  wavNotes: { freq: number; dur: number; vol: number }[];
  speechPhrase?: "visitor" | "message";
}

export const VISITOR_SOUND_PRESETS: SoundPresetDefinition[] = [
  {
    id: "doorbell",
    label: "Classic Doorbell (Ding-Dong)",
    description: "Warm dual-tone G5 -> C6 studio doorbell chime",
    oscType: "triangle",
    notes: [
      { freq: 783.99, time: 0.0, dur: 0.35, vol: 0.38 },
      { freq: 1046.5, time: 0.14, dur: 0.55, vol: 0.42 },
    ],
    wavNotes: [
      { freq: 783.99, dur: 0.18, vol: 0.45 },
      { freq: 1046.5, dur: 0.45, vol: 0.5 },
    ],
  },
  {
    id: "welcome_arp",
    label: "Welcoming Arpeggio",
    description: "Ascending C-major chord for new website landings",
    oscType: "sine",
    notes: [
      { freq: 523.25, time: 0.0, dur: 0.3, vol: 0.32 },
      { freq: 659.25, time: 0.08, dur: 0.32, vol: 0.35 },
      { freq: 783.99, time: 0.16, dur: 0.36, vol: 0.38 },
      { freq: 1046.5, time: 0.25, dur: 0.5, vol: 0.42 },
    ],
    wavNotes: [
      { freq: 523.25, dur: 0.11, vol: 0.35 },
      { freq: 659.25, dur: 0.11, vol: 0.38 },
      { freq: 783.99, dur: 0.13, vol: 0.42 },
      { freq: 1046.5, dur: 0.36, vol: 0.45 },
    ],
  },
  {
    id: "radar_sonar",
    label: "Radar Sonar Pulse",
    description: "Distinct low-to-high beacon ring for brand arrivals",
    oscType: "sine",
    notes: [
      { freq: 587.33, time: 0.0, dur: 0.22, vol: 0.34 },
      { freq: 880.0, time: 0.12, dur: 0.32, vol: 0.38 },
      { freq: 1174.66, time: 0.26, dur: 0.45, vol: 0.3 },
    ],
    wavNotes: [
      { freq: 587.33, dur: 0.14, vol: 0.38 },
      { freq: 880.0, dur: 0.18, vol: 0.42 },
      { freq: 1174.66, dur: 0.32, vol: 0.34 },
    ],
  },
  {
    id: "soft_marimba",
    label: "Warm Studio Marimba",
    description: "Gentle F-major wooden percussive chime",
    oscType: "triangle",
    notes: [
      { freq: 698.46, time: 0.0, dur: 0.2, vol: 0.35 },
      { freq: 880.0, time: 0.11, dur: 0.24, vol: 0.38 },
      { freq: 1046.5, time: 0.22, dur: 0.42, vol: 0.4 },
    ],
    wavNotes: [
      { freq: 698.46, dur: 0.12, vol: 0.38 },
      { freq: 880.0, dur: 0.13, vol: 0.42 },
      { freq: 1046.5, dur: 0.32, vol: 0.44 },
    ],
  },
  {
    id: "voice_visitor",
    label: "Voice Alert: \"New visitor\"",
    description: "Spoken voice announcement paired with subtle arrival bell",
    oscType: "triangle",
    notes: [
      { freq: 783.99, time: 0.0, dur: 0.22, vol: 0.28 },
      { freq: 1046.5, time: 0.1, dur: 0.28, vol: 0.32 },
    ],
    wavNotes: [
      { freq: 783.99, dur: 0.12, vol: 0.32 },
      { freq: 1046.5, dur: 0.22, vol: 0.36 },
    ],
    speechPhrase: "visitor",
  },
];

export const MESSAGE_SOUND_PRESETS: SoundPresetDefinition[] = [
  {
    id: "chime_pulse",
    label: "Crisp Message Pulse",
    description: "Fast modern A5 -> D6 inbound reply chime",
    oscType: "triangle",
    notes: [
      { freq: 880.0, time: 0.0, dur: 0.12, vol: 0.28 },
      { freq: 1174.66, time: 0.07, dur: 0.24, vol: 0.34 },
    ],
    wavNotes: [
      { freq: 880.0, dur: 0.1, vol: 0.4 },
      { freq: 1174.66, dur: 0.24, vol: 0.45 },
    ],
  },
  {
    id: "glass_tap",
    label: "Crystal Glass Tap",
    description: "Bright high-clarity E6 -> G6 chat ping",
    oscType: "sine",
    notes: [
      { freq: 1318.51, time: 0.0, dur: 0.11, vol: 0.24 },
      { freq: 1567.98, time: 0.07, dur: 0.2, vol: 0.28 },
    ],
    wavNotes: [
      { freq: 1318.51, dur: 0.09, vol: 0.34 },
      { freq: 1567.98, dur: 0.18, vol: 0.38 },
    ],
  },
  {
    id: "triple_note",
    label: "Bright Triad Ping",
    description: "Energetic 3-note G5 -> B5 -> D6 message alert",
    oscType: "sine",
    notes: [
      { freq: 783.99, time: 0.0, dur: 0.1, vol: 0.26 },
      { freq: 987.77, time: 0.06, dur: 0.11, vol: 0.28 },
      { freq: 1174.66, time: 0.12, dur: 0.22, vol: 0.32 },
    ],
    wavNotes: [
      { freq: 783.99, dur: 0.08, vol: 0.34 },
      { freq: 987.77, dur: 0.08, vol: 0.36 },
      { freq: 1174.66, dur: 0.18, vol: 0.4 },
    ],
  },
  {
    id: "bubble_pop",
    label: "Chat Bubble Pop",
    description: "Snappy C5 -> G5 soft pop sound",
    oscType: "sine",
    notes: [
      { freq: 523.25, time: 0.0, dur: 0.08, vol: 0.32 },
      { freq: 783.99, time: 0.05, dur: 0.15, vol: 0.36 },
    ],
    wavNotes: [
      { freq: 523.25, dur: 0.07, vol: 0.4 },
      { freq: 783.99, dur: 0.14, vol: 0.44 },
    ],
  },
  {
    id: "voice_message",
    label: "Voice Alert: \"New message\"",
    description: "Spoken voice announcement paired with crisp message ping",
    oscType: "sine",
    notes: [
      { freq: 880.0, time: 0.0, dur: 0.1, vol: 0.24 },
      { freq: 1174.66, time: 0.07, dur: 0.16, vol: 0.28 },
    ],
    wavNotes: [
      { freq: 880.0, dur: 0.08, vol: 0.3 },
      { freq: 1174.66, dur: 0.15, vol: 0.34 },
    ],
    speechPhrase: "message",
  },
];

const cachedPresetWavUris = new Map<string, string>();
let lastGlobalChimeAt = 0;
const GLOBAL_CHIME_COOLDOWN_MS = 1500;
const lastChimeByCategory: Record<"visitor" | "message" | "chat", number> = {
  visitor: 0,
  message: 0,
  chat: 0,
};
const DEBOUNCE_MS_BY_CATEGORY: Record<"visitor" | "message" | "chat", number> = {
  visitor: 2200,
  message: 1400,
  chat: 2200,
};

function speakVoiceAnnouncement(kind: "visitor" | "message", brandName?: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    const cleanBrand = brandName ? brandName.trim() : "";
    const text =
      kind === "visitor"
        ? cleanBrand
          ? `New visitor on ${cleanBrand}`
          : "New visitor on website"
        : cleanBrand
          ? `New message from ${cleanBrand}`
          : "New message received";
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.08;
    utter.pitch = kind === "visitor" ? 1.02 : 1.08;
    utter.volume = 0.9;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
  } catch {
    // Graceful no-op if speech synthesis is blocked/unavailable
  }
}

function findSoundPreset(presetId: string | undefined, category: "visitor" | "message"): SoundPresetDefinition {
  const pool = category === "visitor" ? VISITOR_SOUND_PRESETS : MESSAGE_SOUND_PRESETS;
  return pool.find(p => p.id === presetId) || pool[0];
}

function playPresetInternal(
  preset: SoundPresetDefinition,
  category: "visitor" | "message" | "chat" | "test",
  options?: SoundAlertReasonInfo
) {
  const now = Date.now();
  const effectiveCategory: SoundLogCategory = options?.categoryOverride || category;
  const reasonLabel =
    options?.reason ||
    (effectiveCategory === "visitor"
      ? "Visitor alert"
      : effectiveCategory === "email"
      ? "Inbound email alert"
      : effectiveCategory === "message"
      ? "New message alert"
      : effectiveCategory === "chat"
      ? "Inbound chat alert"
      : "Test sound");

  if (isSoundMuted()) {
    appendSoundDebugLog({
      category: effectiveCategory,
      presetId: preset.id,
      presetLabel: preset.label,
      reason: reasonLabel,
      detail: options?.detail,
      brandName: options?.brandName,
      outcome: "muted",
      source: options?.source || "unknown",
    });
    return;
  }

  const bucketKey: "visitor" | "message" | "chat" =
    category === "test" ? "visitor" : category;
  const minGap = DEBOUNCE_MS_BY_CATEGORY[bucketKey];
  if (
    !options?.bypassDebounce &&
    (now - lastChimeByCategory[bucketKey] < minGap || now - lastGlobalChimeAt < GLOBAL_CHIME_COOLDOWN_MS)
  ) {
    appendSoundDebugLog({
      category: effectiveCategory,
      presetId: preset.id,
      presetLabel: preset.label,
      reason: reasonLabel,
      detail: options?.detail,
      brandName: options?.brandName,
      outcome: "debounced",
      source: options?.source || "unknown",
    });
    return;
  }
  lastChimeByCategory[bucketKey] = now;
  lastGlobalChimeAt = now;

  const getFallbackUri = () => {
    const cacheKey = `${bucketKey}:${preset.id}`;
    if (!cachedPresetWavUris.has(cacheKey) && typeof window !== "undefined") {
      cachedPresetWavUris.set(cacheKey, generateWavDataUri(preset.wavNotes));
    }
    return cachedPresetWavUris.get(cacheKey) || "";
  };

  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "running") {
      const audioNow = ctx.currentTime;
      preset.notes.forEach(({ freq, time, dur, vol }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = preset.oscType;
        osc.frequency.setValueAtTime(freq, audioNow + time);
        gain.gain.setValueAtTime(0.001, audioNow + time);
        gain.gain.exponentialRampToValueAtTime(vol, audioNow + time + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, audioNow + time + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(audioNow + time);
        osc.stop(audioNow + time + dur + 0.05);
      });
      appendSoundDebugLog({
        category: effectiveCategory,
        presetId: preset.id,
        presetLabel: preset.label,
        reason: reasonLabel,
        detail: options?.detail,
        brandName: options?.brandName,
        outcome: "played",
        source: options?.source || "unknown",
      });
    } else {
      if (ctx && ctx.state === "suspended") {
        ctx.resume().then(() => {
          isAudioUnlocked = true;
          notifyAudioReady(true);
        }).catch(() => {});
      }
      const uri = getFallbackUri();
      if (uri) {
        let recorded = false;
        playHtml5Audio(uri, () => {
          if (!recorded) {
            recorded = true;
            appendSoundDebugLog({
              category: effectiveCategory,
              presetId: preset.id,
              presetLabel: preset.label,
              reason: reasonLabel,
              detail: options?.detail ? `${options.detail} (Autoplay blocked until page click)` : "Autoplay blocked until page click",
              brandName: options?.brandName,
              outcome: "blocked",
              source: options?.source || "unknown",
            });
          }
        });
        if (!recorded) {
          recorded = true;
          appendSoundDebugLog({
            category: effectiveCategory,
            presetId: preset.id,
            presetLabel: preset.label,
            reason: reasonLabel,
            detail: options?.detail,
            brandName: options?.brandName,
            outcome: "played",
            source: options?.source || "unknown",
          });
        }
      }
    }

    if (preset.speechPhrase && !isSoundMuted()) {
      speakVoiceAnnouncement(preset.speechPhrase, options?.brandName);
    }
  } catch (err) {
    console.warn("Audio playback error:", err);
  }
}

/**
 * Plays an immediate preview of any configured sound or voice preset in Settings.
 */
export function playAlertPresetPreview(
  presetId: string,
  category: "visitor" | "message",
  brandName?: string
) {
  performGestureUnlock(false);
  const preset = findSoundPreset(presetId, category);
  playPresetInternal(preset, category, {
    bypassDebounce: true,
    brandName,
    reason: `Settings sound preview (${category})`,
    source: "settings",
    categoryOverride: "preview",
  });
}

/**
 * Sound 1: NEW CHAT / INBOUND VISITOR QUEUE ALERT
 */
export function playNewChatAlert(
  presetId = "welcome_arp",
  brandName?: string,
  info?: SoundAlertReasonInfo
) {
  const preset = findSoundPreset(presetId, "visitor");
  playPresetInternal(preset, "chat", {
    brandName,
    reason: "New inbound live chat",
    ...info,
  });
}

/**
 * Sound: VISITOR / LEAD ARRIVED OR RETURNED ONLINE ALERT
 * Uses each brand's configured visitor sound preset (default: Dual-Tone Doorbell).
 */
export function playVisitorOnlineAlert(
  presetId = "doorbell",
  brandName?: string,
  info?: SoundAlertReasonInfo
) {
  const preset = findSoundPreset(presetId, "visitor");
  playPresetInternal(preset, "visitor", {
    brandName,
    reason: "Visitor online / arrived",
    ...info,
  });
}

/**
 * Sound 2: NEW MESSAGE ALERT
 * Uses each brand's configured message sound preset (default: Crisp Message Pulse).
 */
export function playNewMessageAlert(
  presetId = "chime_pulse",
  brandName?: string,
  info?: SoundAlertReasonInfo
) {
  const preset = findSoundPreset(presetId, "message");
  playPresetInternal(preset, "message", {
    brandName,
    reason: "New message / alert",
    ...info,
  });
}

/**
 * Sound 3: NEGATIVE CSAT EMERGENCY SUPERVISOR ALERT
 * Urgent descending two-tone alarm (A5 -> D5 -> A5 -> D5)
 * Distinct, high-priority warning alerting supervisors that an author gave a negative rating (<= 2 stars).
 */
export function playNegativeCsatAlert(info?: SoundAlertReasonInfo) {
  const reasonLabel = info?.reason || "Negative CSAT supervisor alarm";
  if (isSoundMuted()) {
    appendSoundDebugLog({
      category: "csat",
      presetId: "negative_csat_alarm",
      presetLabel: "Negative CSAT Alarm",
      reason: reasonLabel,
      detail: info?.detail,
      brandName: info?.brandName,
      outcome: "muted",
      source: info?.source || "radar",
    });
    return;
  }
  appendSoundDebugLog({
    category: "csat",
    presetId: "negative_csat_alarm",
    presetLabel: "Negative CSAT Alarm",
    reason: reasonLabel,
    detail: info?.detail,
    brandName: info?.brandName,
    outcome: "played",
    source: info?.source || "radar",
  });
  runWithAudioContext(ctx => {
    const now = ctx.currentTime;
    const tones = [
      { freq: 880.00, time: 0.00, dur: 0.20, vol: 0.40 },
      { freq: 587.33, time: 0.22, dur: 0.25, vol: 0.42 },
      { freq: 880.00, time: 0.50, dur: 0.20, vol: 0.40 },
      { freq: 587.33, time: 0.72, dur: 0.35, vol: 0.45 },
    ];

    tones.forEach(({ freq, time, dur, vol }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sawtooth"; // Distinctive warning tone
      osc.frequency.setValueAtTime(freq, now + time);

      gain.gain.setValueAtTime(0.001, now + time);
      gain.gain.exponentialRampToValueAtTime(vol, now + time + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + time + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + time);
      osc.stop(now + time + dur + 0.05);
    });
  });
}

let activeCallToneInterval: ReturnType<typeof setInterval> | null = null;
let activeCallToneAudio: HTMLAudioElement | null = null;

/** Stops any ongoing incoming ringtone or outgoing ringback pulse immediately. */
export function stopCallTones(): void {
  if (activeCallToneInterval) {
    clearInterval(activeCallToneInterval);
    activeCallToneInterval = null;
  }
  if (activeCallToneAudio) {
    try {
      activeCallToneAudio.pause();
      activeCallToneAudio.currentTime = 0;
    } catch {}
  }
}

function playSingleRingBurst(isIncoming: boolean) {
  if (isSoundMuted()) return;
  const notes = isIncoming
    ? [
        { freq: 659.25, dur: 0.14, vol: 0.35 },
        { freq: 880.0, dur: 0.16, vol: 0.38 },
        { freq: 0, dur: 0.06, vol: 0 },
        { freq: 659.25, dur: 0.14, vol: 0.35 },
        { freq: 880.0, dur: 0.22, vol: 0.4 },
      ]
    : [
        { freq: 440.0, dur: 0.35, vol: 0.18 },
        { freq: 480.0, dur: 0.35, vol: 0.16 },
      ];

  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "running") {
      const now = ctx.currentTime;
      let offset = 0;
      for (const n of notes) {
        if (n.freq > 0 && n.vol > 0) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = isIncoming ? "triangle" : "sine";
          osc.frequency.setValueAtTime(n.freq, now + offset);
          gain.gain.setValueAtTime(0.001, now + offset);
          gain.gain.exponentialRampToValueAtTime(n.vol, now + offset + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + n.dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + n.dur + 0.03);
        }
        offset += n.dur;
      }
      return;
    }
    const uri = generateWavDataUri(
      notes.map((n) => ({ freq: n.freq || 1, dur: n.dur, vol: n.freq ? n.vol : 0 }))
    );
    if (!activeCallToneAudio) {
      activeCallToneAudio = new Audio(uri);
    } else {
      activeCallToneAudio.src = uri;
    }
    activeCallToneAudio.volume = isIncoming ? 0.85 : 0.45;
    activeCallToneAudio.play().catch(() => {});
  } catch {}
}

/** Starts repeating incoming voice call ringtone (used on website visitor side). */
export function startIncomingCallRingtone(info?: SoundAlertReasonInfo): () => void {
  stopCallTones();
  if (isSoundMuted()) {
    appendSoundDebugLog({
      category: "call",
      presetId: "incoming_call_ringtone",
      presetLabel: "Incoming Call Ringtone",
      reason: info?.reason || "Incoming voice call ringtone",
      detail: info?.detail,
      brandName: info?.brandName,
      outcome: "muted",
      source: info?.source || "call",
    });
    return stopCallTones;
  }
  appendSoundDebugLog({
    category: "call",
    presetId: "incoming_call_ringtone",
    presetLabel: "Incoming Call Ringtone",
    reason: info?.reason || "Incoming voice call ringtone",
    detail: info?.detail,
    brandName: info?.brandName,
    outcome: "played",
    source: info?.source || "call",
  });
  playSingleRingBurst(true);
  activeCallToneInterval = setInterval(() => {
    playSingleRingBurst(true);
  }, 2400);
  return stopCallTones;
}

/** Starts subtle repeating ringback pulse while waiting for visitor to accept. */
export function startOutgoingRingbackTone(info?: SoundAlertReasonInfo): () => void {
  stopCallTones();
  if (isSoundMuted()) {
    appendSoundDebugLog({
      category: "call",
      presetId: "outgoing_ringback",
      presetLabel: "Outgoing Call Ringback",
      reason: info?.reason || "Outgoing voice call ringback",
      detail: info?.detail,
      brandName: info?.brandName,
      outcome: "muted",
      source: info?.source || "call",
    });
    return stopCallTones;
  }
  appendSoundDebugLog({
    category: "call",
    presetId: "outgoing_ringback",
    presetLabel: "Outgoing Call Ringback",
    reason: info?.reason || "Outgoing voice call ringback",
    detail: info?.detail,
    brandName: info?.brandName,
    outcome: "played",
    source: info?.source || "call",
  });
  playSingleRingBurst(false);
  activeCallToneInterval = setInterval(() => {
    playSingleRingBurst(false);
  }, 2800);
  return stopCallTones;
}


