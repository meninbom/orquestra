// Web replacement for the Electron presenter bridge (desktop/presenter.cjs).
//
// In the browser the audience screen is a second window of the same origin
// (`#audience`), opened by the presenter and kept in sync over a
// BroadcastChannel. It works with a projector or second monitor (drag the
// window there and go fullscreen), and on tablets/phones as a separate tab.
// The Electron build keeps installing its own bridge through preload, so this
// module does nothing when `window.orquestraPresenter` already exists.
import { sanitizePresenterState, type PresenterState } from "./presenterProtocol";

type Command = "next" | "previous" | "stop";
type Message =
  | { type: "state"; state: PresenterState }
  | { type: "ready" }
  | { type: "laser"; point: { x: number; y: number } | null }
  | { type: "command"; command: Command }
  | { type: "audience-closed" }
  | { type: "close" };

const CHANNEL = "orquestra-presenter";
const COMMANDS = new Set<Command>(["next", "previous", "stop"]);

const validLaser = (value: unknown): value is { x: number; y: number } | null =>
  value === null ||
  (!!value && typeof value === "object" && Number.isFinite((value as any).x) && Number.isFinite((value as any).y));

export function installWebPresenterBridge() {
  if (typeof window === "undefined" || window.orquestraPresenter || window.orquestraDesktop) return;
  if (typeof BroadcastChannel === "undefined") return;
  const isAudience = location.hash === "#audience";
  const channel = new BroadcastChannel(CHANNEL);
  const listeners = new Set<(message: Message) => void>();
  channel.onmessage = (event) => listeners.forEach((listener) => listener(event.data as Message));
  const post = (message: Message) => channel.postMessage(message);
  const subscribe = (listener: (message: Message) => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };

  let audience: Window | null = null;
  let latest: PresenterState | null = null;
  let watch = 0;
  const audienceClosed = () => {
    window.clearInterval(watch);
    watch = 0;
    audience = null;
    listeners.forEach((listener) => listener({ type: "audience-closed" }));
  };

  if (isAudience) {
    // Let the presenter know the public screen went away (tab closed, reload).
    window.addEventListener("pagehide", () => post({ type: "audience-closed" }));
    subscribe((message) => { if (message.type === "close") window.close(); });
  } else {
    subscribe((message) => { if (message.type === "ready" && latest) post({ type: "state", state: latest }); });
    window.addEventListener("pagehide", () => { if (audience) post({ type: "close" }); });
  }

  const setDocumentFullscreen = async (value: boolean) => {
    try {
      if (value && !document.fullscreenElement) await document.documentElement.requestFullscreen?.();
      else if (!value && document.fullscreenElement) await document.exitFullscreen?.();
    } catch {
      // Browsers refuse fullscreen outside a user gesture; report the real state.
    }
    return !!document.fullscreenElement;
  };

  window.orquestraPresenter = {
    isAudience,
    async openAudience() {
      const url = `${location.pathname}${location.search}#audience`;
      audience = window.open(url, "orquestra-audience", "popup,width=1280,height=720");
      if (!audience) return { opened: false, displayCount: 1 };
      window.clearInterval(watch);
      // `closed` is the only reliable signal when the user closes the window.
      watch = window.setInterval(() => { if (audience?.closed) audienceClosed(); }, 600);
      const extended = (screen as Screen & { isExtended?: boolean }).isExtended;
      return { opened: true, displayCount: extended ? 2 : 1 };
    },
    async closeAudience() {
      post({ type: "close" });
      audience?.close();
      if (audience) audienceClosed();
    },
    async publish(state) {
      const clean = sanitizePresenterState(state);
      if (!clean) throw new Error("Estado de apresentação inválido.");
      latest = clean;
      post({ type: "state", state: clean });
    },
    laser(point) {
      if (!isAudience && validLaser(point)) post({ type: "laser", point });
    },
    onLaser(callback) {
      return subscribe((message) => { if (message.type === "laser" && validLaser(message.point)) callback(message.point); });
    },
    onState(callback) {
      const off = subscribe((message) => {
        if (message.type !== "state") return;
        const clean = sanitizePresenterState(message.state);
        if (clean) callback(clean);
      });
      if (isAudience) post({ type: "ready" });
      return off;
    },
    onAudienceClosed(callback) {
      return subscribe((message) => {
        if (message.type !== "audience-closed" || isAudience) return;
        if (audience && !audience.closed) return; // a stale message from a reload
        window.clearInterval(watch);
        watch = 0;
        audience = null;
        callback();
      });
    },
    setFullscreen: (value) => setDocumentFullscreen(value),
    setAudienceFullscreen: (value) => (isAudience ? setDocumentFullscreen(value) : Promise.resolve(false)),
    onFullscreen(callback) {
      const sync = () => callback(!!document.fullscreenElement);
      document.addEventListener("fullscreenchange", sync);
      return () => document.removeEventListener("fullscreenchange", sync);
    },
    onCommand(callback) {
      return subscribe((message) => {
        if (!isAudience && message.type === "command" && COMMANDS.has(message.command)) callback(message.command);
      });
    },
    command(command) {
      if (isAudience && COMMANDS.has(command)) post({ type: "command", command });
    },
  };
}
