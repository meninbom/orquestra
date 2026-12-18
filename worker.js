var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker/index.ts
import { DurableObject } from "cloudflare:workers";
var ROOM_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;
var MAX_MESSAGE = 4 * 1024 * 1024;
var REMOTE_COMMANDS = /* @__PURE__ */ new Set(["next", "previous", "togglePlay", "select", "timer"]);
var index_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = /^\/api\/remote\/([^/]+)$/.exec(url.pathname);
    if (match) {
      const room = match[1];
      const role = url.searchParams.get("role");
      if (!ROOM_PATTERN.test(room) || role !== "host" && role !== "remote") return new Response("Sala inv\xE1lida", { status: 400 });
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Esperado WebSocket", { status: 426 });
      return env.REMOTE_ROOM.get(env.REMOTE_ROOM.idFromName(room)).fetch(request);
    }
    if (url.pathname.startsWith("/api/")) return new Response("N\xE3o encontrado", { status: 404 });
    return env.ASSETS.fetch(request);
  }
};
var RemoteRoom = class extends DurableObject {
  static {
    __name(this, "RemoteRoom");
  }
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  async fetch(request) {
    const role = new URL(request.url).searchParams.get("role");
    const { 0: client, 1: server } = new WebSocketPair();
    if (role === "host") {
      for (const old of this.ctx.getWebSockets("host")) {
        try {
          old.close(4e3, "Substitu\xEDdo por outro apresentador");
        } catch {
        }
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
  async webSocketMessage(ws, message) {
    if (typeof message !== "string" || message.length > MAX_MESSAGE) return;
    let data;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }
    if (!data || typeof data !== "object") return;
    const role = this.ctx.getTags(ws)[0];
    if (role === "host" && data.type === "state") this.broadcastRaw("remote", message);
    else if (role === "remote" && data.type === "command" && data.command && REMOTE_COMMANDS.has(data.command.type)) this.broadcastRaw("host", message);
  }
  async webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1e3 : code, "Fechado");
    } catch {
    }
    this.left(ws);
  }
  async webSocketError(ws) {
    this.left(ws);
  }
  left(ws) {
    const role = this.ctx.getTags(ws)[0];
    if (role === "remote") this.broadcast("host", { type: "peers", remotes: this.open("remote").filter((socket) => socket !== ws).length });
    else if (this.open("host").filter((socket) => socket !== ws).length === 0) this.broadcast("remote", { type: "host", online: false });
  }
  open(role) {
    return this.ctx.getWebSockets(role).filter((socket) => socket.readyState === WebSocket.OPEN);
  }
  send(ws, data) {
    try {
      ws.send(JSON.stringify(data));
    } catch {
    }
  }
  broadcast(role, data) {
    this.broadcastRaw(role, JSON.stringify(data));
  }
  broadcastRaw(role, message) {
    for (const socket of this.open(role)) {
      try {
        socket.send(message);
      } catch {
      }
    }
  }
};
export {
  RemoteRoom,
  index_default as default
};
//# sourceMappingURL=index.js.map
