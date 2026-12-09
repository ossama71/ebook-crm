export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
];

export async function fetchIceServers(visitorId?: string, tenant?: string): Promise<RTCIceServer[]> {
  try {
    const params = new URLSearchParams();
    if (visitorId) params.set("visitorId", visitorId);
    if (tenant) params.set("tenant", tenant);
    const qs = params.toString();
    const res = await fetch(`/api/radar/call-config${qs ? `?${qs}` : ""}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        return data.iceServers;
      }
    }
  } catch {
    // Fallback to STUN defaults
  }
  return DEFAULT_ICE_SERVERS;
}

export async function requestMicrophoneStream(): Promise<{
  stream?: MediaStream;
  error?: string;
  errorCode?: "insecure" | "denied" | "not_found" | "unknown";
}> {
  if (typeof window === "undefined") {
    return { error: "Voice calls are only supported in a browser.", errorCode: "unknown" };
  }
  if (!window.isSecureContext && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
    return {
      error: "Microphone access requires HTTPS on live domains.",
      errorCode: "insecure",
    };
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    return {
      error: "Your browser does not support microphone capture (getUserMedia).",
      errorCode: "unknown",
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    return { stream };
  } catch (err: any) {
    const name = err?.name || "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return {
        error: "Microphone permission was denied. Please allow mic access in your browser bar.",
        errorCode: "denied",
      };
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return {
        error: "No microphone device was detected on this device.",
        errorCode: "not_found",
      };
    }
    return {
      error: err?.message || "Could not access microphone.",
      errorCode: "unknown",
    };
  }
}

export async function addBufferedIceCandidate(
  pc: RTCPeerConnection | null,
  queue: RTCIceCandidateInit[],
  candidate: RTCIceCandidateInit | null | undefined
): Promise<void> {
  if (!pc || !candidate) return;
  if (pc.remoteDescription && pc.remoteDescription.type) {
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore late/stale candidates during teardown
    }
  } else {
    queue.push(candidate);
  }
}

export async function flushIceCandidateQueue(
  pc: RTCPeerConnection | null,
  queue: RTCIceCandidateInit[]
): Promise<void> {
  if (!pc || !pc.remoteDescription || !pc.remoteDescription.type) return;
  while (queue.length > 0) {
    const next = queue.shift();
    if (!next) continue;
    try {
      await pc.addIceCandidate(new RTCIceCandidate(next));
    } catch {
      // Ignore stale candidate
    }
  }
}

export function createAudioLevelMonitor(
  stream: MediaStream,
  onLevel: (level: number) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  let stopped = false;
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;

  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return () => {};
    ctx = new AudioCtx();
    source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);
    intervalId = setInterval(() => {
      if (stopped) return;
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / Math.max(1, data.length);
      onLevel(Math.min(100, Math.round((avg / 90) * 100)));
    }, 140);
  } catch {
    return () => {};
  }

  return () => {
    stopped = true;
    if (intervalId) clearInterval(intervalId);
    try {
      source?.disconnect();
    } catch {}
    try {
      ctx?.close();
    } catch {}
    onLevel(0);
  };
}

export function formatCallDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}
