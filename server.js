const http = require("http");
const { parse } = require("url");
const next = require("next");
const { WebSocketServer } = require("ws");

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.BIND_HOST || (dev ? "localhost" : "0.0.0.0");
const port = parseInt(process.env.PORT || "3000", 10);
const DEFAULT_TENANT_ID = "omni-tenant-01";
const INTERNAL_CRON_SECRET = process.env.JWT_SECRET || "omnipublish-internal-cron";

function scopeRoom(room, tenantId) {
  if (!room || room.startsWith("t:") || !tenantId || tenantId === DEFAULT_TENANT_ID) {
    return room;
  }
  return `t:${tenantId}:${room}`;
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

  hasConnectedVisitorSocket(visitorId) {
    for (const [ws, meta] of this.clients) {
      if (meta.role === "visitor" && meta.visitorId === visitorId && ws.readyState === 1) {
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
    if (this.visitorActiveCall.get(call.visitorId) === callId) {
      this.visitorActiveCall.delete(call.visitorId);
    }
    if (call.callerUserId && this.userActiveCall.get(call.callerUserId) === callId) {
      this.userActiveCall.delete(call.callerUserId);
    }
    if (notifyRemaining) {
      const endPayload = {
        callId: call.callId,
        visitorId: call.visitorId,
        reason: endReason || "ended",
        callerUserId: call.callerUserId,
        callerTabId: call.callerTabId,
      };
      this.broadcastToRoom(scopeRoom(`visitor_${call.visitorId}`, call.tenantId), "call:end", endPayload);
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
        if (otherWs !== ws && otherMeta.visitorId === meta.visitorId) {
          hasOther = true;
          break;
        }
      }
      if (!hasOther) {
        this.setVisitorPresence(meta.visitorId, { isOnline: false, isTabFocused: false }, meta.tenantId);
        const ringingCallId = this.visitorActiveCall.get(meta.visitorId);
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
    const current = this.visitorPresence.get(visitorId) || { isOnline: true, isTabFocused: true, lastSeen: Date.now() };
    const updated = {
      isOnline: presence.isOnline !== undefined ? presence.isOnline : current.isOnline,
      isTabFocused: presence.isTabFocused !== undefined ? presence.isTabFocused : current.isTabFocused,
      lastSeen: Date.now(),
      tenantId: explicitTenantId || current.tenantId || DEFAULT_TENANT_ID,
    };
    this.visitorPresence.set(visitorId, updated);

    const tabStatus = !updated.isOnline ? "offline" : (updated.isTabFocused ? "active" : "away");

    this.broadcastToRoom(scopeRoom("reps_floor", updated.tenantId), "visitor:presence", {
      visitorId,
      isOnline: updated.isOnline,
      isTabFocused: updated.isTabFocused,
      tabStatus,
    });
    this.broadcastToRoom(scopeRoom(`visitor_${visitorId}`, updated.tenantId), "visitor:presence", {
      visitorId,
      isOnline: updated.isOnline,
      isTabFocused: updated.isTabFocused,
      tabStatus,
    });
  }

  getVisitorPresence(visitorId) {
    const presence = this.visitorPresence.get(visitorId);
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

  broadcastToRoom(room, type, payload) {
    const roomSet = this.rooms.get(room);
    if (!roomSet || roomSet.size === 0) return;

    const message = {
      type,
      room,
      payload,
      timestamp: Date.now(),
    };
    const serialized = JSON.stringify(message);

    for (const ws of roomSet) {
      if (ws.readyState === 1 /* OPEN */) {
        try {
          ws.send(serialized);
        } catch (err) {
          console.error(`[WsHub] Error sending to room ${room}:`, err);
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
            this.broadcastToRoom(scopeRoom(message.room, senderTenantId), "chat:typing", message.payload);
          }
          break;

        case "visitor:tab_state":
          if (message.payload && typeof message.payload.visitorId === "string") {
            const vId = message.payload.visitorId;
            const isTabFocused = Boolean(message.payload.isTabFocused);
            this.setVisitorPresence(vId, { isOnline: true, isTabFocused }, senderTenantId);
          }
          break;

        case "call:invite": {
          const p = message.payload || {};
          const { callId, visitorId, callerUserId, callerPersona, brandName, callerTabId } = p;
          if (!callId || !visitorId) break;
          const callTenantId = p.tenantId || senderTenantId;

          if (!this.hasConnectedVisitorSocket(visitorId)) {
            this.sendToSocket(ws, "call:unavailable", {
              callId,
              visitorId,
              reason: "offline",
              callerTabId,
            });
            break;
          }

          const existingVisitorCallId = this.visitorActiveCall.get(visitorId);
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
            const existingRepCallId = this.userActiveCall.get(callerUserId);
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
            callerUserId: callerUserId || null,
            callerTabId: callerTabId || null,
            callerWs: ws,
            calleeWs: null,
            state: "ringing",
            startedAt: Date.now(),
            ringTimeout,
          });
          this.visitorActiveCall.set(visitorId, callId);
          if (callerUserId) {
            this.userActiveCall.set(callerUserId, callId);
          }

          this.broadcastToRoom(scopeRoom(`visitor_${visitorId}`, callTenantId), "call:invite", {
            callId,
            visitorId,
            callerUserId,
            callerPersona: callerPersona || "Publishing Specialist",
            brandName: brandName || "Support Desk",
            callerTabId,
          });
          break;
        }

        case "call:accept": {
          const p = message.payload || {};
          const call = this.activeCalls.get(p.callId);
          if (!call || call.visitorId !== p.visitorId) {
            this.sendToSocket(ws, "call:end", {
              callId: p.callId,
              visitorId: p.visitorId,
              reason: "expired",
            });
            break;
          }
          if (call.state !== "ringing") {
            // Another tab already accepted this call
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

          // Tell other visitor tabs to hide the incoming call prompt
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
          if (call) {
            this.cleanupCall(p.callId, p.reason || "declined", false);
            const declinePayload = {
              callId: call.callId,
              visitorId: call.visitorId,
              reason: p.reason || "declined",
              callerTabId: call.callerTabId,
            };
            this.sendToSocket(call.callerWs, "call:decline", declinePayload);
            this.broadcastToRoom(scopeRoom(`visitor_${call.visitorId}`, call.tenantId), "call:taken", declinePayload);
          }
          break;
        }

        case "call:offer":
        case "call:answer":
        case "call:ice":
        case "call:mute_state": {
          const p = message.payload || {};
          const call = this.activeCalls.get(p.callId);
          if (!call) break;
          if (ws === call.callerWs) {
            if (call.calleeWs) {
              this.sendToSocket(call.calleeWs, message.type, p);
            } else {
              this.broadcastToRoom(scopeRoom(`visitor_${call.visitorId}`, call.tenantId), message.type, p);
            }
          } else {
            this.sendToSocket(call.callerWs, message.type, {
              ...p,
              callerTabId: call.callerTabId,
            });
          }
          break;
        }

        case "call:end": {
          const p = message.payload || {};
          if (p.callId && this.activeCalls.has(p.callId)) {
            this.cleanupCall(p.callId, p.reason || "ended", true);
          } else if (p.visitorId) {
            this.broadcastToRoom(scopeRoom(`visitor_${p.visitorId}`, senderTenantId), "call:end", p);
          }
          break;
        }

        default:
          if (message.room) {
            this.broadcastToRoom(scopeRoom(message.room, senderTenantId), message.type, message.payload);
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
    handle(req, res, parsedUrl);
  });

  const wss = new WebSocketServer({ noServer: true });
  globalThis.__apexWss = wss;

  server.on("upgrade", (req, socket, head) => {
    const { pathname } = parse(req.url || "", true);

    // Only intercept requests directed to WebSocket endpoints
    if (pathname === "/api/ws" || pathname === "/ws") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    }
    // Note: Do NOT destroy socket for other paths, as Next.js HMR uses /_next/webpack-hmr
  });

  wss.on("connection", (ws, req) => {
    const { query } = parse(req.url || "", true);
    const role = query.role || "rep";
    const userId = query.userId;
    const visitorId = query.visitorId;
    const tenantId = String(query.tenant || query.t || DEFAULT_TENANT_ID);
    const isTabFocusedOnConnect = query.tabFocused !== "0";

    hub.registerClient(ws, { role, userId, visitorId, tenantId, isTabFocused: isTabFocusedOnConnect });

    if (role === "visitor" && visitorId) {
      hub.setVisitorPresence(visitorId, { isOnline: true, isTabFocused: isTabFocusedOnConnect }, tenantId);
      if (isTabFocusedOnConnect) {
        hub.broadcastToRoom(scopeRoom("reps_floor", tenantId), "visitor:arrived", { visitorId });
      }
    }

    if (query.room) {
      const rooms = Array.isArray(query.room) ? query.room : [query.room];
      rooms.forEach((r) => hub.joinRoom(ws, scopeRoom(r, tenantId)));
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
    const req = http.get(`http://127.0.0.1:${port}/api/emails/scheduled/run`, (resp) => {
      resp.resume();
      isScheduledTickRunning = false;
    });
    req.on("error", () => {
      isScheduledTickRunning = false;
    });
    req.setTimeout(15000, () => {
      req.destroy();
      isScheduledTickRunning = false;
    });
  }, 30000);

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
