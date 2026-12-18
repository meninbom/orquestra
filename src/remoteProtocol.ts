// Phone remote control: the device that holds the board (the presenter) joins a
// relay room as "host", and a phone opens the room link as "remote". The host
// sends the private presenter view (current and next slide, notes, timer); the
// phone sends navigation commands back. The relay is a Cloudflare Durable Object
// (worker/index.ts) that only forwards messages between the two roles.
import { sanitizePresenterState, type PresenterState } from "./presenterProtocol";

export type RemoteSlide = { scene: PresenterState["scene"]; index: number; step: number };
/** Next slide; `scene` is left out when the next step is in the current scene. */
export type RemoteNext = { index: number; step: number; scene?: PresenterState["scene"] } | null;
/** Elapsed time when the message was sent, so clocks on both devices never need to agree. */
export type RemoteTimer = { elapsedMs: number; running: boolean };
export type RemoteState = {
  title: string;
  current: RemoteSlide;
  next: RemoteNext;
  maxStep: number;
  sections: string[];
  notes: string;
  light: boolean;
  playing: boolean;
  timer: RemoteTimer;
};
export type RemoteCommand =
  | { type: "next" }
  | { type: "previous" }
  | { type: "togglePlay" }
  | { type: "select"; index: number }
  | { type: "timer"; action: "toggle" | "reset" };

/** Messages the host sends through the relay. */
export type HostMessage = { type: "state"; state: RemoteState };
/** Messages the relay itself sends. */
export type RelayMessage =
  | { type: "peers"; remotes: number }
  | { type: "host"; online: boolean }
  | { type: "sync" };

export const ROOM_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;
const MAX_SECTIONS = 200;
const MAX_NOTES = 20000;
const MAX_NAME = 200;

/** 128 random bits, base64url. Whoever has the link can drive the presentation. */
export function createRoomId(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(16));
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function roomFromHash(hash: string): string | null {
  const match = /^#remote=([^&]+)$/.exec(hash);
  return match && ROOM_PATTERN.test(match[1]) ? match[1] : null;
}

/** Link the phone opens. Null where the app has no web address (the Electron build). */
export function remoteLink(location: Pick<Location, "protocol" | "origin" | "pathname">, room: string): string | null {
  if (location.protocol !== "https:" && location.protocol !== "http:") return null;
  return `${location.origin}${location.pathname}#remote=${room}`;
}

export function relaySocketUrl(location: Pick<Location, "protocol" | "host">, room: string, role: "host" | "remote"): string | null {
  if (location.protocol !== "https:" && location.protocol !== "http:") return null;
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}/api/remote/${room}?role=${role}`;
}

const slide = (scene: unknown, index: unknown, step: unknown, light: boolean): RemoteSlide | null => {
  const clean = sanitizePresenterState({ scene, index, step, light, playing: false });
  return clean ? { scene: clean.scene, index: clean.index, step: clean.step } : null;
};

/** Runs on the phone: validates the host's message and keeps only known fields. */
export function sanitizeRemoteState(value: unknown): RemoteState | null {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const input = value as Record<string, any>;
    if (typeof input.light !== "boolean" || typeof input.playing !== "boolean") return null;
    const current = input.current && typeof input.current === "object" ? slide(input.current.scene, input.current.index, input.current.step, input.light) : null;
    if (!current) return null;
    let next: RemoteNext = null;
    if (input.next !== null) {
      if (!input.next || typeof input.next !== "object") return null;
      const n = input.next;
      if (n.scene === undefined) {
        if (n.index !== current.index || !Number.isInteger(n.step) || n.step < 0 || n.step > 20) return null;
        next = { index: n.index, step: n.step };
      } else {
        const clean = slide(n.scene, n.index, n.step, input.light);
        if (!clean) return null;
        next = clean;
      }
    }
    if (!Number.isInteger(input.maxStep) || input.maxStep < 0 || input.maxStep > 20) return null;
    if (!Array.isArray(input.sections) || input.sections.length > MAX_SECTIONS || !input.sections.every((name: unknown) => typeof name === "string")) return null;
    if (typeof input.notes !== "string" || typeof input.title !== "string") return null;
    const timer = input.timer;
    if (!timer || typeof timer !== "object" || !Number.isFinite(timer.elapsedMs) || timer.elapsedMs < 0 || typeof timer.running !== "boolean") return null;
    return {
      title: input.title.slice(0, MAX_NAME),
      current, next,
      maxStep: input.maxStep,
      sections: input.sections.map((name: string) => name.slice(0, MAX_NAME)),
      notes: input.notes.slice(0, MAX_NOTES),
      light: input.light, playing: input.playing,
      timer: { elapsedMs: timer.elapsedMs, running: timer.running },
    };
  } catch { return null; }
}

/** Runs on the host: commands come from the network, so only known shapes pass. */
export function sanitizeRemoteCommand(value: unknown, sectionCount: number): RemoteCommand | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  switch (input.type) {
    case "next": case "previous": case "togglePlay": return { type: input.type };
    case "select":
      return Number.isInteger(input.index) && (input.index as number) >= 0 && (input.index as number) < sectionCount
        ? { type: "select", index: input.index as number } : null;
    case "timer":
      return input.action === "toggle" || input.action === "reset" ? { type: "timer", action: input.action } : null;
    default: return null;
  }
}

/** Builds what the phone sees from the presenter's position. */
export function buildRemoteState(input: {
  title: string;
  scenes: (PresenterState["scene"] & { presenterNotes?: string })[];
  index: number; step: number; light: boolean; playing: boolean;
  timer: { elapsedMs: number; startedAt: number | null }; now: number;
}): RemoteState {
  const publicScene = (scene: PresenterState["scene"] & { presenterNotes?: string }): PresenterState["scene"] => {
    const { presenterNotes: _notes, ...rest } = scene;
    return rest;
  };
  const scene = input.scenes[input.index];
  const lastStep = (s: PresenterState["scene"]) => Math.max(0, ...s.items.filter((item) => !item.hidden).map((item) => item.step || 0));
  const maxStep = lastStep(scene);
  const next: RemoteNext = input.step < maxStep
    ? { index: input.index, step: input.step + 1 }
    : input.index < input.scenes.length - 1
      ? { index: input.index + 1, step: 0, scene: publicScene(input.scenes[input.index + 1]) }
      : null;
  const running = input.timer.startedAt !== null;
  return {
    title: input.title.slice(0, MAX_NAME),
    current: { scene: publicScene(scene), index: input.index, step: input.step },
    next,
    maxStep,
    sections: input.scenes.slice(0, MAX_SECTIONS).map((s) => s.name.slice(0, MAX_NAME)),
    notes: (scene.presenterNotes || "").slice(0, MAX_NOTES),
    light: input.light, playing: input.playing,
    timer: { elapsedMs: Math.max(0, running ? input.now - (input.timer.startedAt as number) : input.timer.elapsedMs), running },
  };
}
