import { useEffect, useMemo, useRef, useState, type TouchEvent as ReactTouchEvent } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Smartphone } from "lucide-react";
import { StaticScene } from "./StaticScene";
import { sceneRenderBounds } from "./sceneBounds";
import { useRelaySocket } from "./remoteHost";
import { sanitizeRemoteState, type RemoteCommand, type RemoteState } from "./remoteProtocol";
import type { PresenterState } from "./presenterProtocol";
import { BrandMark } from "./BrandMark";
import "./remote-control.css";

const clockText = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const rest = `${String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return hours ? `${hours}:${rest}` : rest;
};

/** Read-only picture of one slide at one step, scaled into its box. */
function SlidePreview({ scene, index, step, light, label }: { scene: PresenterState["scene"]; index: number; step: number; light: boolean; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useMemo(() => ({ ...scene, items: scene.items.filter((item) => item.step <= step) }), [scene, step]);
  useEffect(() => {
    // Same frame as the audience screen: the whole scene, not just what is visible yet.
    const bounds = sceneRenderBounds(scene, index);
    ref.current?.querySelector("svg")?.setAttribute("viewBox", `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`);
  });
  return <div ref={ref} className={`remote-slide${light ? " light" : ""}`} role="img" aria-label={label}>
    <StaticScene scene={visible} index={index} light={light} images={{}} embeddedFonts="" />
  </div>;
}

export function RemoteControlView({ room }: { room: string }) {
  const [state, setState] = useState<RemoteState | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [hostOnline, setHostOnline] = useState<boolean | null>(null);
  const [now, setNow] = useState(Date.now());
  const [pressed, setPressed] = useState<"next" | "previous" | null>(null);
  const relay = useRelaySocket(room, "remote", (data) => {
    if (data?.type === "host" && typeof data.online === "boolean") setHostOnline(data.online);
    else if (data?.type === "state") {
      const clean = sanitizeRemoteState(data.state);
      if (clean) { setState(clean); setReceivedAt(Date.now()); setHostOnline(true); }
    }
  });
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 500); return () => window.clearInterval(id); }, []);
  useEffect(() => {
    document.body.classList.add("remote-body");
    document.title = "Orquestra · Controle remoto";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#0b0b0d");
    return () => document.body.classList.remove("remote-body");
  }, []);
  // Keep the phone screen on while it is the presentation remote.
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    const request = () => {
      if (document.visibilityState !== "visible") return;
      void (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock
        ?.request("screen").then((value) => { lock = value; }).catch(() => {});
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => { document.removeEventListener("visibilitychange", request); void lock?.release().catch(() => {}); };
  }, []);

  const command = (value: RemoteCommand) => {
    if (!relay.send({ type: "command", command: value })) return;
    if (value.type === "next" || value.type === "previous") {
      navigator.vibrate?.(12);
      setPressed(value.type);
      window.setTimeout(() => setPressed(null), 160);
    }
  };
  const commandRef = useRef(command);
  commandRef.current = command;

  // Swipe sideways anywhere outside the notes to move, like the presentation itself.
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (event: ReactTouchEvent) => {
    if (event.touches.length !== 1) { touch.current = null; return; }
    const t = event.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  };
  const onTouchEnd = (event: ReactTouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const t = event.changedTouches[0];
    const dx = t.clientX - start.x, dy = t.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - start.t < 800) commandRef.current({ type: dx < 0 ? "next" : "previous" });
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).matches("select,input,textarea")) return;
      if (["ArrowRight", "PageDown", " "].includes(event.key)) { event.preventDefault(); commandRef.current({ type: "next" }); }
      else if (["ArrowLeft", "PageUp"].includes(event.key)) { event.preventDefault(); commandRef.current({ type: "previous" }); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const connected = relay.status === "online" && hostOnline === true;
  const statusText = relay.status !== "online"
    ? (relay.status === "offline" ? "Reconectando…" : "Conectando…")
    : hostOnline ? "Conectado" : "Aguardando a apresentação";
  const elapsed = state ? state.timer.elapsedMs + (state.timer.running ? Math.max(0, now - receivedAt) : 0) : 0;
  const clock = new Date(now).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  if (!state) {
    return <main className="remote remote-waiting">
      <span className="remote-waiting-icon" aria-hidden="true"><Smartphone /></span>
      <h1>Controle remoto</h1>
      <p role="status">{relay.status === "online"
        ? hostOnline ? "Carregando a apresentação…" : "Abra a apresentação no outro aparelho. Este celular conecta sozinho quando ela começar."
        : relay.status === "offline" ? "Sem conexão. Tentando de novo…" : "Conectando…"}</p>
    </main>;
  }

  const { current, next } = state;
  const section = state.sections[current.index] || "Seção";
  const atEnd = next === null;
  return <main className={`remote${connected ? "" : " is-disconnected"}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
    <div className="remote-header">
      <BrandMark className="remote-brand" />
      <div className="remote-heading">
        <strong>{section}</strong>
        <span>Seção {String(current.index + 1).padStart(2, "0")} de {String(state.sections.length).padStart(2, "0")} · Etapa {current.step + 1}/{state.maxStep + 1}</span>
      </div>
      <span className="remote-status" role="status"><span className={`remote-dot${connected ? " is-online" : ""}`} aria-hidden="true" />{statusText}</span>
    </div>
    <div className="remote-progress" aria-hidden="true">
      {state.sections.map((_, i) => <span key={i} className={i < current.index ? "is-done" : i === current.index ? "is-current" : ""} />)}
    </div>

    <section className="remote-current" aria-label="Slide atual">
      <SlidePreview scene={current.scene} index={current.index} step={current.step} light={state.light} label={`Agora: ${section}, etapa ${current.step + 1}`} />
    </section>

    <div className="remote-row">
      <section className="remote-next" aria-label="A seguir">
        <span className="remote-label">{atEnd ? "Fim" : next.scene ? "Próxima seção" : "Próxima etapa"}</span>
        {atEnd
          ? <div className="remote-slide remote-end">Fim da apresentação</div>
          : <SlidePreview scene={next.scene ?? current.scene} index={next.index} step={next.step} light={state.light} label={`A seguir: ${state.sections[next.index] || "Seção"}, etapa ${next.step + 1}`} />}
      </section>
      <section className="remote-timer" aria-label="Cronômetro">
        <span className="remote-label">{state.timer.running ? "Cronômetro" : "Cronômetro pausado"}</span>
        <strong aria-live="off">{clockText(elapsed)}</strong>
        <span className="remote-clock">{clock}</span>
        <div className="remote-timer-actions">
          <button type="button" onClick={() => command({ type: "timer", action: "toggle" })} aria-label={state.timer.running ? "Pausar cronômetro" : "Iniciar cronômetro"}>
            {state.timer.running ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          </button>
          <button type="button" onClick={() => command({ type: "timer", action: "reset" })} aria-label="Zerar cronômetro"><RotateCcw aria-hidden="true" /></button>
        </div>
      </section>
    </div>

    <section className="remote-notes" aria-label="Notas do apresentador" onTouchStart={(event) => event.stopPropagation()} onTouchEnd={(event) => event.stopPropagation()}>
      {state.notes.trim() ? <p>{state.notes}</p> : <p className="remote-empty">Sem notas nesta seção.</p>}
    </section>

    <label className="remote-select">
      <span className="remote-label">Ir para seção</span>
      <select value={current.index} onChange={(event) => command({ type: "select", index: Number(event.target.value) })}>
        {state.sections.map((name, i) => <option key={i} value={i}>{String(i + 1).padStart(2, "0")} · {name}</option>)}
      </select>
    </label>

    <nav className="remote-controls" aria-label="Navegação">
      <button type="button" className={pressed === "previous" ? "is-pressed" : ""} onClick={() => command({ type: "previous" })} disabled={!connected} aria-label="Voltar"><ChevronLeft aria-hidden="true" />Voltar</button>
      <button type="button" className={`remote-advance${pressed === "next" ? " is-pressed" : ""}`} onClick={() => command({ type: "next" })} disabled={!connected || atEnd} aria-label="Avançar">Avançar<ChevronRight aria-hidden="true" /></button>
    </nav>
  </main>;
}
