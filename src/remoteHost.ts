import { useEffect, useRef, useState } from "react";
import { relaySocketUrl, sanitizeRemoteCommand, type RemoteCommand, type RemoteState } from "./remoteProtocol";

export type RelayStatus = "off" | "connecting" | "online" | "offline";

/** Opens a relay socket for `room` with reconnects and keep-alive pings. */
export function useRelaySocket(room: string | null, role: "host" | "remote", onMessage: (data: any) => void) {
  const [status, setStatus] = useState<RelayStatus>("off");
  const socketRef = useRef<WebSocket | null>(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;
  useEffect(() => {
    const url = room ? relaySocketUrl(location, room, role) : null;
    if (!url) { setStatus("off"); return; }
    let stopped = false;
    let retry = 0;
    let retryTimer = 0;
    let ping = 0;
    const connect = () => {
      if (stopped) return;
      setStatus((value) => value === "online" ? "offline" : value === "off" ? "connecting" : value);
      const socket = new WebSocket(url);
      socketRef.current = socket;
      socket.onopen = () => {
        retry = 0;
        setStatus("online");
        window.clearInterval(ping);
        ping = window.setInterval(() => { if (socket.readyState === WebSocket.OPEN) socket.send("ping"); }, 20000);
      };
      socket.onmessage = (event) => {
        if (typeof event.data !== "string" || event.data === "pong") return;
        try { handler.current(JSON.parse(event.data)); } catch {}
      };
      socket.onclose = (event) => {
        window.clearInterval(ping);
        if (socketRef.current === socket) socketRef.current = null;
        if (stopped) return;
        setStatus("offline");
        // Another tab took over as host: do not fight it.
        if (event.code === 4000) return;
        retry = Math.min(retry + 1, 6);
        retryTimer = window.setTimeout(connect, Math.min(1000 * 2 ** (retry - 1), 15000));
      };
    };
    connect();
    // Phones drop sockets when the screen locks; reconnect as soon as it is back.
    const wake = () => {
      if (document.visibilityState !== "visible" || stopped) return;
      const socket = socketRef.current;
      if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) {
        window.clearTimeout(retryTimer);
        retry = 0;
        connect();
      }
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(ping);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      socketRef.current?.close(1000, "Encerrado");
      socketRef.current = null;
      setStatus("off");
    };
  }, [room, role]);
  const send = (data: unknown) => {
    const socket = socketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(data));
    return true;
  };
  return { status, send };
}

/** Presenter side: publishes the private view and runs the phone's commands. */
export function useRemoteHost(room: string | null, state: () => RemoteState, sectionCount: number, onCommand: (command: RemoteCommand) => void) {
  const [remotes, setRemotes] = useState(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const commandRef = useRef(onCommand);
  commandRef.current = onCommand;
  const countRef = useRef(sectionCount);
  countRef.current = sectionCount;
  const lastSent = useRef("");
  const relay = useRelaySocket(room, "host", (data) => {
    if (data?.type === "peers" && Number.isInteger(data.remotes)) setRemotes(Math.max(0, data.remotes));
    else if (data?.type === "sync") { lastSent.current = ""; publish(); }
    else if (data?.type === "command") {
      const command = sanitizeRemoteCommand(data.command, countRef.current);
      if (command) commandRef.current(command);
    }
  });
  const publish = () => {
    const snapshot = stateRef.current();
    // Timer elapsed changes every call while it runs; compare without it.
    const key = JSON.stringify({ ...snapshot, timer: { running: snapshot.timer.running, base: snapshot.timer.running ? 0 : snapshot.timer.elapsedMs } });
    if (key === lastSent.current) return;
    if (relay.send({ type: "state", state: snapshot })) lastSent.current = key;
  };
  useEffect(() => { if (relay.status === "online") { lastSent.current = ""; } else setRemotes(0); }, [relay.status]);
  // Cheap check after every render of the presenter: sends only when something changed.
  useEffect(() => { if (relay.status === "online" && remotes > 0) publish(); });
  return { status: relay.status, remotes };
}
