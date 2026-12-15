const http = require("http");
const { parse } = require("url");
const { AsyncLocalStorage } = require("async_hooks");
const next = require("next");
const { WebSocketServer } = require("ws");
const { jwtVerify } = require("jose");

if (!globalThis.__omniTenantAls) {
  globalThis.__omniTenantAls = new AsyncLocalStorage();
}

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.BIND_HOST || (dev ? "localhost" : "0.0.0.0");
const port = parseInt(process.env.PORT || "3000", 10);
const DEFAULT_TENANT_ID = "omni-tenant-01";
const SESSION_COOKIE_NAME = "omni_session_token";
const INTERNAL_CRON_SECRET = process.env.JWT_SECRET || "omnipublish-internal-cron";
const JWT_SECRET_BYTES = new TextEncoder().encode(
  process.env.JWT_SECRET || "super-secret-jwt-key-replace-in-production-omnipublish-2026"
);

function parseCookieHeader(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== "string") return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

async function verifyRepSessionFromRequest(req) {
  try {
    const cookies = parseCookieHeader(req?.headers?.cookie || "");
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    const { payload } = await jwtVerify(token, JWT_SECRET_BYTES);
    if (!payload || typeof payload.userId !== "string") return null;
    return {
      userId: payload.userId,
      tenantId: typeof payload.tenantId === "string" && payload.tenantId.trim()
        ? payload.tenantId.trim()
        : DEFAULT_TENANT_ID,
      role: typeof payload.role === "string" ? payload.role : "sales_rep",
    };
  } catch {
    return null;
  }
}

function getActiveTenantId(explicitTenantId) {
  const fromAls =
    typeof globalThis.__omniGetCurrentTenantId === "function"
      ? globalThis.__omniGetCurrentTenantId()
      : undefined;
  return explicitTenantId || fromAls || DEFAULT_TENANT_ID;
}

function scopeRoom(room, tenantId) {
  if (!room || room.startsWith("t:")) return room;
  const resolved = getActiveTenantId(tenantId);
  if (!resolved || resolved === DEFAULT_TENANT_ID) {
    return room;
  }
  return `t:${resolved}:${room}`;
}

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

// Core Realtime Hub implementation on globalThis
class RealtimeWsHub {
  constructor() {
    this.rooms = new Map();
    this.socketRooms = new Map();
    this.clients = new Map();
    this.visitorPresence = new Map();
    this.activeCalls = new Map(); // callId -> call session metadata
    this.visitorActiveCall = new Map(); // visitorId -> callId
    this.userActiveCall = new Map(); // userId -> callId
  }

  registerClient(ws, meta = {}) {
    const tenantId = meta.tenantId || DEFAULT_TENANT_ID;
    const fullMeta = {
      id: meta.id || `ws_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      role: meta.role || "rep",
      userId: meta.userId,
      visitorId: meta.visitorId,
      tenantId,
      isAlive: true,
      connectedAt: Date.now(),
    };
    this.clients.set(ws, fullMeta);
    this.socketRooms.set(ws, new Set());

    if (fullMeta.role === "visitor" && fullMeta.visitorId) {
      this.setVisitorPresence(
        fullMeta.visitorId,
        {
          isOnline: true,
          isTabFocused: meta.isTabFocused !== undefined ? Boolean(meta.isTabFocused) : true,
        },
        tenantId
      );
    }

    return fullMeta;
  }

  hasConnectedVisitorSocket(visitorId, explicitTenantId) {
    const tenantId = getActiveTenantId(explicitTenantId);
    for (const [ws, meta] of this.clients) {
      if (
        meta.role === "visitor" &&
        meta.visitorId === visitorId &&
        meta.tenantId === tenantId &&
        ws.readyState === 1
      ) {
        return true;
      }
    }
    return false;
  }

  sendToSocket(ws, type, payload) {
    if (ws && ws.readyState === 1) {
      try {
        ws.send(JSON.stringify({ type, payload, timestamp: Date.now() }));
      } catch (err) {
        console.error("[WsHub] sendToSocket failed:", err);
      }
    }
  }

  cleanupCall(callId, endReason, notifyRemaining = true) {
    const call = this.activeCalls.get(callId);
    if (!call) return null;
    if (call.ringTimeout) {
      clearTimeout(call.ringTimeout);
    }
    this.activeCalls.delete(callId);
    const vKey = `${call.tenantId}:${call.visitorId}`;
    if (this.visitorActiveCall.get(vKey) === callId) {
      this.visitorActiveCall.delete(vKey);
    }
    if (call.callerUserId) {
      const uKey = `${call.tenantId}:${call.callerUserId}`;
      if (this.userActiveCall.get(uKey) === callId) {
        this.userActiveCall.delete(uKey);
      }
    }
    if (notifyRemaining) {
      const endPayload = {
        callId: call.callId,
        visitorId: call.visitorId,
        reason: endReason || "ended",
        callerUserId: call.callerUserId,
        callerTabId: call.callerTabId,
      };
      this.broadcastToRoom(`visitor_${call.visitorId}`, "call:end", endPayload, call.tenantId);
      this.sendToSocket(call.callerWs, "call:end", endPayload);
    }
    return call;
  }

  joinRoom(ws, room) {
    if (!room) return;
    if (!this.rooms.has(room)) {
      this.rooms.set(room, new Set());
    }
    this.rooms.get(room).add(ws);

    if (!this.socketRooms.has(ws)) {
      this.socketRooms.set(ws, new Set());
    }
    this.socketRooms.get(ws).add(room);
  }

  leaveRoom(ws, room) {
    if (!room) return;
    const roomSet = this.rooms.get(room);
    if (roomSet) {
      roomSet.delete(ws);
      if (roomSet.size === 0) {
        this.rooms.delete(room);
      }
    }
    const clientRooms = this.socketRooms.get(ws);
    if (clientRooms) {
      clientRooms.delete(room);
    }
  }

  removeSocket(ws) {
    const meta = this.clients.get(ws);

    // Tear down any active or ringing voice call tied to this socket immediately
    for (const [callId, call] of this.activeCalls.entries()) {
      if (call.callerWs === ws) {
        this.cleanupCall(callId, "rep_disconnected", true);
      } else if (call.calleeWs === ws) {
        this.cleanupCall(callId, "visitor_disconnected", true);
      }
    }

    if (meta && meta.visitorId) {
      let hasOther = false;
      for (const [otherWs, otherMeta] of this.clients) {
        if (otherWs !== ws && otherMeta.visitorId === meta.visitorId && otherMeta.tenantId === meta.tenantId) {
          hasOther = true;
          break;
        }
      }
      if (!hasOther) {
        this.setVisitorPresence(meta.visitorId, { isOnline: false, isTabFocused: false }, meta.tenantId);
        const ringingCallId = this.visitorActiveCall.get(`${meta.tenantId}:${meta.visitorId}`);
        if (ringingCallId) {
          this.cleanupCall(ringingCallId, "visitor_disconnected", true);
        }
      }
    }

    const clientRooms = this.socketRooms.get(ws);
    if (clientRooms) {
      clientRooms.forEach((room) => {
        const roomSet = this.rooms.get(room);
        if (roomSet) {
          roomSet.delete(ws);
          if (roomSet.size === 0) {
            this.rooms.delete(room);
          }
        }
      });
      this.socketRooms.delete(ws);
    }
    this.clients.delete(ws);
  }

  setVisitorPresence(visitorId, presence = {}, explicitTenantId) {
    if (!visitorId) return;
    const tenantId = getActiveTenantId(explicitTenantId);
    const pKey = `${tenantId}:${visitorId}`;
    const current = this.visitorPresence.get(pKey) || { isOnline: true, isTabFocused: true, lastSeen: Date.now() };
    const updated = {
      isOnline: presence.isOnline !== undefined ? presence.isOnline : current.isOnline,
      isTabFocused: presence.isTabFocused !== undefined ? presence.isTabFocused : current.isTabFocused,
      lastSeen: Date.now(),
      tenantId,
    };
    this.visitorPresence.set(pKey, updated);

    const tabStatus = !updated.isOnline ? "offline" : (updated.isTabFocused ? "active" : "away");

    this.broadcastToRoom("reps_floor", "visitor:presence", {
      visitorId,
      isOnline: updated.isOnline,
      isTabFocused: updated.isTabFocused,
      tabStatus,
    }, tenantId);
    this.broadcastToRoom(`visitor_${visitorId}`, "visitor:presence", {
      visitorId,
      isOnline: updated.isOnline,
      isTabFocused: updated.isTabFocused,
      tabStatus,
    }, tenantId);
  }

  getVisitorPresence(visitorId, explicitTenantId) {
    const tenantId = getActiveTenantId(explicitTenantId);
    const presence = this.visitorPresence.get(`${tenantId}:${visitorId}`);
    if (!presence) return undefined;
    const tabStatus = !presence.isOnline ? "offline" : (presence.isTabFocused ? "active" : "away");
    return {
      isOnline: presence.isOnline,
      isTabFocused: presence.isTabFocused,
      tabStatus,
    };
  }

  setAlive(ws, isAlive) {
    const meta = this.clients.get(ws);
    if (meta) {
      meta.isAlive = isAlive;
    }
  }

  broadcastToRoom(room, type, payload, explicitTenantId) {
    const scoped = scopeRoom(room, explicitTenantId);
    const roomSet = this.rooms.get(scoped);
    if (!roomSet || roomSet.size === 0) return;

    const message = {
      type,
      room: scoped,
      payload,
      timestamp: Date.now(),
    };
    const serialized = JSON.stringify(message);

    for (const ws of roomSet) {
      if (ws.readyState === 1 /* OPEN */) {
        try {
          ws.send(serialized);
        } catch (err) {
          console.error(`[WsHub] Error sending to room ${scoped}:`, err);
        }
      }
    }
  }

  broadcastToAll(type, payload) {
    const message = {
      type,
      payload,
      timestamp: Date.now(),
    };
    const serialized = JSON.stringify(message);

    for (const [ws] of this.clients) {
      if (ws.readyState === 1 /* OPEN */) {
        try {
          ws.send(serialized);
        } catch (err) {
          console.error("[WsHub] Error broadcasting to all:", err);
        }
      }
    }
  }

  handleIncomingMessage(ws, rawData) {
    try {
      const dataStr = typeof rawData === "string" ? rawData : rawData.toString("utf-8");
      const message = JSON.parse(dataStr);

      if (!message || !message.type) return;
      const senderMeta = this.clients.get(ws) || {};
      const senderTenantId = senderMeta.tenantId || DEFAULT_TENANT_ID;

      switch (message.type) {
        case "ping":
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
          }
          break;

        case "join_room":
          if (message.room) {
            if (
              senderMeta.role === "visitor" &&
              message.room !== `visitor_${senderMeta.visitorId}` &&
              message.room !== scopeRoom(`visitor_${senderMeta.visitorId}`, senderTenantId)
            ) {
              break;
            }
            const scoped = scopeRoom(message.room, senderTenantId);
            this.joinRoom(ws, scoped);
            if (ws.readyState === 1) {
              ws.send(JSON.stringify({ type: "room_joined", room: scoped, timestamp: Date.now() }));
            }
          }
          break;

        case "leave_room":
          if (message.room) {
            const scoped = scopeRoom(message.room, senderTenantId);
            this.leaveRoom(ws, scoped);
            if (ws.readyState === 1) {
              ws.send(JSON.stringify({ type: "room_left", room: scoped, timestamp: Date.now() }));
            }
          }
          break;

        case "chat:typing":
          if (message.room) {
            if (
              senderMeta.role === "visitor" &&
              message.room !== `visitor_${senderMeta.visitorId}` &&
              message.room !== scopeRoom(`visitor_${senderMeta.visitorId}`, senderTenantId)
            ) {
              break;
            }
            this.broadcastToRoom(message.room, "chat:typing", message.payload, senderTenantId);
          }
          break;

        case "visitor:tab_state":
          if (message.payload && typeof message.payload.visitorId === "string") {
            const vId = senderMeta.role === "visitor" ? senderMeta.visitorId : message.payload.visitorId;
            if (!vId) break;
            const isTabFocused = Boolean(message.payload.isTabFocused);
            this.setVisitorPresence(vId, { isOnline: true, isTabFocused }, senderTenantId);
          }
          break;

        case "call:invite": {
          if (senderMeta.role !== "rep") break;
          const p = message.payload || {};
          const { callId, visitorId, callerPersona, brandName, callerTabId } = p;
          if (!callId || !visitorId) break;
          const callTenantId = senderTenantId;
          const callerUserId = senderMeta.userId || p.callerUserId || null;

          if (!this.hasConnectedVisitorSocket(visitorId, callTenantId)) {
            this.sendToSocket(ws, "call:unavailable", {
              callId,
              visitorId,
              reason: "offline",
              callerTabId,
            });
            break;
          }

          const vCallKey = `${callTenantId}:${visitorId}`;
          const existingVisitorCallId = this.visitorActiveCall.get(vCallKey);
          if (existingVisitorCallId && existingVisitorCallId !== callId) {
            this.sendToSocket(ws, "call:busy", {
              callId,
              visitorId,
              reason: "visitor_in_call",
              callerTabId,
            });
            break;
          }

          if (callerUserId) {
            const uCallKey = `${callTenantId}:${callerUserId}`;
            const existingRepCallId = this.userActiveCall.get(uCallKey);
            if (existingRepCallId && existingRepCallId !== callId) {
              this.sendToSocket(ws, "call:busy", {
                callId,
                visitorId,
                reason: "rep_in_call",
                callerTabId,
              });
              break;
            }
          }

          const ringTimeout = setTimeout(() => {
            const active = this.activeCalls.get(callId);
            if (active && active.state === "ringing") {
              this.cleanupCall(callId, "no_answer", true);
            }
          }, 45000);

          this.activeCalls.set(callId, {
            callId,
            visitorId,
            tenantId: callTenantId,
            callerUserId,
            callerTabId: callerTabId || null,
            callerWs: ws,
            calleeWs: null,
            state: "ringing",
            startedAt: Date.now(),
            ringTimeout,
          });
          this.visitorActiveCall.set(vCallKey, callId);
          if (callerUserId) {
            this.userActiveCall.set(`${callTenantId}:${callerUserId}`, callId);
          }

          this.broadcastToRoom(`visitor_${visitorId}`, "call:invite", {
            callId,
            visitorId,
            callerUserId,
            callerPersona: callerPersona || "Publishing Specialist",
            brandName: brandName || "Support Desk",
            callerTabId,
          }, callTenantId);
          break;
        }

        case "call:accept": {
          const p = message.payload || {};
          const call = this.activeCalls.get(p.callId);
          if (
            !call ||
            call.tenantId !== senderTenantId ||
            call.visitorId !== p.visitorId ||
            (senderMeta.role === "visitor" && senderMeta.visitorId !== call.visitorId)
          ) {
            this.sendToSocket(ws, "call:end", {
              callId: p.callId,
              visitorId: p.visitorId,
              reason: "expired",
            });
            break;
          }
          if (call.state !== "ringing") {
            this.sendToSocket(ws, "call:taken", {
              callId: p.callId,
              visitorId: p.visitorId,
            });
            break;
          }
          if (call.ringTimeout) {
            clearTimeout(call.ringTimeout);
            call.ringTimeout = null;
          }
          call.state = "connected";
          call.calleeWs = ws;

          for (const clientWs of this.rooms.get(scopeRoom(`visitor_${call.visitorId}`, call.tenantId)) || []) {
            if (clientWs !== ws) {
              this.sendToSocket(clientWs, "call:taken", {
                callId: call.callId,
                visitorId: call.visitorId,
              });
            }
          }

          this.sendToSocket(call.callerWs, "call:accept", {
            callId: call.callId,
            visitorId: call.visitorId,
            callerTabId: call.callerTabId,
          });
          break;
        }

        case "call:decline": {
          const p = message.payload || {};
          const call = this.activeCalls.get(p.callId);
          if (
            call &&
            call.tenantId === senderTenantId &&
            (ws === call.callerWs || (senderMeta.role === "visitor" && senderMeta.visitorId === call.visitorId))
          ) {
            this.cleanupCall(p.callId, p.reason || "declined", false);
            const declinePayload = {
              callId: call.callId,
              visitorId: call.visitorId,
              reason: p.reason || "declined",
              callerTabId: call.callerTabId,
            };
            this.sendToSocket(call.callerWs, "call:decline", declinePayload);
            this.broadcastToRoom(`visitor_${call.visitorId}`, "call:taken", declinePayload, call.tenantId);
          }
          break;
        }

        case "call:offer":
        case "call:answer":
        case "call:ice":
        case "call:mute_state": {
          const p = message.payload || {};
          const call = this.activeCalls.get(p.callId);
          if (!call || call.tenantId !== senderTenantId) break;
          if (ws === call.callerWs) {
            if (call.calleeWs) {
              this.sendToSocket(call.calleeWs, message.type, p);
            } else {
              this.broadcastToRoom(`visitor_${call.visitorId}`, message.type, p, call.tenantId);
            }
          } else if (ws === call.calleeWs || (senderMeta.role === "visitor" && senderMeta.visitorId === call.visitorId)) {
            this.sendToSocket(call.callerWs, message.type, {
              ...p,
              callerTabId: call.callerTabId,
            });
          }
          break;
        }

        case "call:end": {
          const p = message.payload || {};
          const call = p.callId ? this.activeCalls.get(p.callId) : null;
          if (
            call &&
            call.tenantId === senderTenantId &&
            (ws === call.callerWs || ws === call.calleeWs || senderMeta.role === "rep" || senderMeta.visitorId === call.visitorId)
          ) {
            this.cleanupCall(p.callId, p.reason || "ended", true);
          } else if (p.visitorId && (senderMeta.role === "rep" || senderMeta.visitorId === p.visitorId)) {
            this.broadcastToRoom(`visitor_${p.visitorId}`, "call:end", p, senderTenantId);
          }
          break;
        }

        default:
          if (message.room && senderMeta.role !== "visitor") {
            this.broadcastToRoom(message.room, message.type, message.payload, senderTenantId);
          }
          break;
      }
    } catch (err) {
      console.error("[WsHub] Error handling message:", err);
    }
  }
}

// Attach singleton to globalThis
if (!globalThis.__apexWsHub) {
  globalThis.__apexWsHub = new RealtimeWsHub();
}
const hub = globalThis.__apexWsHub;

app.prepare().then(() => {
  const server = http.createServer((req, res) => {
    const parsedUrl = parse(req.url, true);
    const reqTenantStore = { tenantId: "", prismaClient: null };
    globalThis.__omniTenantAls.run(reqTenantStore, () => {
      handle(req, res, parsedUrl);
    });
  });

  const wss = new WebSocketServer({ noServer: true });
  globalThis.__apexWss = wss;

  server.on("upgrade", async (req, socket, head) => {
    const { pathname, query } = parse(req.url || "", true);

    // Only intercept requests directed to WebSocket endpoints
    if (pathname === "/api/ws" || pathname === "/ws") {
      try {
        const rawRole = String(query.role || "rep");
        let authMeta = null;

        if (rawRole === "visitor") {
          const visitorId = typeof query.visitorId === "string" ? query.visitorId.trim() : "";
          if (!visitorId) {
            socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
            socket.destroy();
            return;
          }
          const rawTenant = String(query.tenant || query.t || "").trim();
          let resolvedTenantId = rawTenant || DEFAULT_TENANT_ID;
          if (rawTenant && typeof globalThis.__omniResolveTenantId === "function") {
            resolvedTenantId = await globalThis.__omniResolveTenantId(rawTenant).catch(() => "");
            if (!resolvedTenantId) {
              socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
              socket.destroy();
              return;
            }
          }
          authMeta = {
            role: "visitor",
            userId: undefined,
            visitorId,
            tenantId: resolvedTenantId,
          };
        } else {
          const session = await verifyRepSessionFromRequest(req);
          if (!session) {
            socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
            socket.destroy();
            return;
          }
          authMeta = {
            role: "rep",
            userId: session.userId,
            visitorId: undefined,
            tenantId: session.tenantId,
          };
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit("connection", ws, req, authMeta);
        });
      } catch {
        socket.destroy();
      }
    }
    // Note: Do NOT destroy socket for other paths, as Next.js HMR uses /_next/webpack-hmr
  });

  wss.on("connection", (ws, req, authMeta) => {
    const { query } = parse(req.url || "", true);
    const meta = authMeta || {};
    const role = meta.role || "rep";
    const userId = meta.userId;
    const visitorId = meta.visitorId;
    const tenantId = meta.tenantId || DEFAULT_TENANT_ID;
    const isTabFocusedOnConnect = query.tabFocused !== "0";

    hub.registerClient(ws, { role, userId, visitorId, tenantId, isTabFocused: isTabFocusedOnConnect });

    if (role === "visitor" && visitorId) {
      hub.setVisitorPresence(visitorId, { isOnline: true, isTabFocused: isTabFocusedOnConnect }, tenantId);
      if (isTabFocusedOnConnect) {
        hub.broadcastToRoom("reps_floor", "visitor:arrived", { visitorId }, tenantId);
      }
    }

    if (query.room) {
      const rooms = Array.isArray(query.room) ? query.room : [query.room];
      rooms.forEach((r) => {
        if (role === "visitor" && r !== `visitor_${visitorId}`) return;
        hub.joinRoom(ws, scopeRoom(r, tenantId));
      });
    }

    // Acknowledge connection
    if (ws.readyState === 1) {
      ws.send(
        JSON.stringify({
          type: "connected",
          timestamp: Date.now(),
        })
      );
    }

    ws.on("message", (data) => {
      hub.handleIncomingMessage(ws, data);
    });

    ws.on("pong", () => {
      hub.setAlive(ws, true);
    });

    ws.on("close", () => {
      hub.removeSocket(ws);
    });

    ws.on("error", (err) => {
      console.error("[WebSocket Client Error]", err);
      hub.removeSocket(ws);
    });
  });

  // Keep-alive heartbeat interval (every 30 seconds)
  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (ws.readyState === 1 /* OPEN */) {
        try {
          ws.ping();
        } catch {
          // ignore
        }
      }
    });
  }, 30000);

  // Scheduled 1-to-1 Email queue tick (every 30 seconds)
  let isScheduledTickRunning = false;
  const scheduledEmailInterval = setInterval(() => {
    if (isScheduledTickRunning) return;
    isScheduledTickRunning = true;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/api/emails/scheduled/run",
        method: "GET",
        headers: {
          "x-internal-cron-secret": INTERNAL_CRON_SECRET,
        },
      },
      (resp) => {
        resp.resume();
        isScheduledTickRunning = false;
      }
    );
    req.on("error", () => {
      isScheduledTickRunning = false;
    });
    req.setTimeout(15000, () => {
      req.destroy();
      isScheduledTickRunning = false;
    });
    req.end();
  }, 30000);

  // Automatic 2-way IMAP Inbound Email Sync tick (every 15 seconds)
  let isInboundSyncTickRunning = false;
  const triggerInboundEmailSync = () => {
    if (isInboundSyncTickRunning) return;
    isInboundSyncTickRunning = true;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/api/emails/inbound/sync",
        method: "GET",
        headers: {
          "x-internal-cron-secret": INTERNAL_CRON_SECRET,
        },
      },
      (resp) => {
        resp.resume();
        isInboundSyncTickRunning = false;
      }
    );
    req.on("error", () => {
      isInboundSyncTickRunning = false;
    });
    req.setTimeout(25000, () => {
      req.destroy();
      isInboundSyncTickRunning = false;
    });
    req.end();
  };
  const startupInboundSyncTimer = setTimeout(triggerInboundEmailSync, 8000);
  const inboundEmailInterval = setInterval(triggerInboundEmailSync, 15000);

  // Daily + Startup Automatic Tenant Schema Migration Sweep
  let isMigrationSweepRunning = false;
  const triggerSchemaSweep = () => {
    if (isMigrationSweepRunning) return;
    isMigrationSweepRunning = true;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/api/control-panel/migrations/cron",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-cron-secret": INTERNAL_CRON_SECRET,
        },
      },
      (resp) => {
        resp.resume();
        isMigrationSweepRunning = false;
      }
    );
    req.on("error", () => {
      isMigrationSweepRunning = false;
    });
    req.setTimeout(60000, () => {
      req.destroy();
      isMigrationSweepRunning = false;
    });
    req.end();
  };

  // Run 25 seconds after server startup, then every 24 hours
  const startupMigrationTimer = setTimeout(triggerSchemaSweep, 25000);
  const dailyMigrationInterval = setInterval(triggerSchemaSweep, 24 * 60 * 60 * 1000);

  server.on("close", () => {
    clearInterval(heartbeatInterval);
    clearInterval(scheduledEmailInterval);
    clearTimeout(startupInboundSyncTimer);
    clearInterval(inboundEmailInterval);
    clearTimeout(startupMigrationTimer);
    clearInterval(dailyMigrationInterval);
  });

  const onListening = () => {
    console.log(`> PublishFlow ready on http://${hostname}:${port}`);
    console.log(`> Real-time WebSockets active on ws://${hostname}:${port}/api/ws`);
  };

  if (dev || process.env.BIND_HOST) {
    server.listen(port, hostname, onListening);
  } else {
    // Bind dual-stack (:: / 0.0.0.0) in production so Railway IPv4 & IPv6 proxies both connect
    server.listen(port, onListening);
  }
});
