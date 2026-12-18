// Cloudflare Worker for the web build: serves the app (static assets) and runs
// the phone remote relay. Each presentation gets a room, a Durable Object that
// forwards messages between one host (the device with the board) and the phones
// that opened the room link. It stores nothing: when a phone joins, it asks the
// host to send its state again.
import { DurableObject } from "cloudflare:workers";

type Env = { ASSETS: Fetcher; REMOTE_ROOM: DurableObjectNamespace<RemoteRoom> };
type Role = "host" | "remote";

const ROOM_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;
const MAX_MESSAGE = 4 * 1024 * 1024;
const REMOTE_COMMANDS = new Set(["next", "previous", "togglePlay", "select", "timer"]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = /^\/api\/remote\/([^/]+)$/.exec(url.pathname);
    if (match) {
      const room = match[1];
      const role = url.searchParams.get("role");
      if (!ROOM_PATTERN.test(room) || (role !== "host" && role !== "remote")) return new Response("Sala inválida", { status: 400 });
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Esperado WebSocket", { status: 426 });
      return env.REMOTE_ROOM.get(env.REMOTE_ROOM.idFromName(room)).fetch(request);
    }
    if (url.pathname.startsWith("/api/")) return new Response("Não encontrado", { status: 404 });
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class RemoteRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alive pings are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    const role = new URL(request.url).searchParams.get("role") as Role;
    const { 0: client, 1: server } = new WebSocketPair();
    if (role === "host") {
      // A reconnecting host (new tab, network change) replaces the old one.
      for (const old of this.ctx.getWebSockets("host")) {
        try { old.close(4000, "Substituído por outro apresentador"); } catch {}
      }
    }
    this.ctx.acceptWebSocket(server, [role]);
    if (role === "host") {
      this.send(server, { type: "peers", remotes: this.open("remote").length });
      this.broadcast("remote", { type: "host", online: true });
    } else {
      const online = this.open("host").length > 0;
      this.send(server, { type: "host", online });
      this.broadcast("host", { type: "peers", remotes: this.open("remote").length });
      if (online) this.broadcast("host", { type: "sync" });
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string" || message.length > MAX_MESSAGE) return;
    let data: any;
    try { data = JSON.parse(message); } catch { return; }
    if (!data || typeof data !== "object") return;
    const role = this.ctx.getTags(ws)[0] as Role;
    if (role === "host" && data.type === "state") this.broadcastRaw("remote", message);
    else if (role === "remote" && data.type === "command" && data.command && REMOTE_COMMANDS.has(data.command.type)) this.broadcastRaw("host", message);
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, "Fechado"); } catch {}
    this.left(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.left(ws);
  }

  private left(ws: WebSocket) {
    const role = this.ctx.getTags(ws)[0] as Role;
    if (role === "remote") this.broadcast("host", { type: "peers", remotes: this.open("remote").filter((socket) => socket !== ws).length });
    else if (this.open("host").filter((socket) => socket !== ws).length === 0) this.broadcast("remote", { type: "host", online: false });
  }

  private open(role: Role) {
    return this.ctx.getWebSockets(role).filter((socket) => socket.readyState === WebSocket.OPEN);
  }

  private send(ws: WebSocket, data: unknown) {
    try { ws.send(JSON.stringify(data)); } catch {}
  }

  private broadcast(role: Role, data: unknown) {
    this.broadcastRaw(role, JSON.stringify(data));
  }

  private broadcastRaw(role: Role, message: string) {
    for (const socket of this.open(role)) {
      try { socket.send(message); } catch {}
    }
  }
}
