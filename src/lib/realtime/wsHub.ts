import type { WebSocket } from "ws";
import { getCurrentTenantId } from "@/lib/tenantContext";

const DEFAULT_TENANT_ID = "omni-tenant-01";

function scopeRoomName(room: string, explicitTenantId?: string): string {
  if (!room || room.startsWith("t:")) return room;
  const tenantId = explicitTenantId || getCurrentTenantId();
  if (!tenantId || tenantId === DEFAULT_TENANT_ID) return room;
  return `t:${tenantId}:${room}`;
}

export type WsRole = "rep" | "visitor" | "system";

export interface WsClientMeta {
  id: string;
  role: WsRole;
  tenantId?: string;
  userId?: string;
  visitorId?: string;
  isAlive: boolean;
  connectedAt: number;
}

export interface WsEventMessage<T = unknown> {
  type: string;
  room?: string;
  payload: T;
  timestamp?: number;
}

export class RealtimeWsHub {
  private rooms: Map<string, Set<WebSocket>> = new Map();
  private socketRooms: Map<WebSocket, Set<string>> = new Map();
  private clients: Map<WebSocket, WsClientMeta> = new Map();
  private visitorPresence: Map<string, { isOnline: boolean; isTabFocused: boolean; lastSeen: number }> = new Map();

  /**
   * Register a new client connection
   */
  public registerClient(ws: WebSocket, meta: Partial<WsClientMeta> = {}): WsClientMeta {
    const tenantId = meta.tenantId || getCurrentTenantId() || DEFAULT_TENANT_ID;
    const fullMeta: WsClientMeta = {
      id: meta.id || `ws_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      role: meta.role || "rep",
      tenantId,
      userId: meta.userId,
      visitorId: meta.visitorId,
      isAlive: true,
      connectedAt: Date.now(),
    };
    this.clients.set(ws, fullMeta);
    this.socketRooms.set(ws, new Set());

    if (fullMeta.role === "visitor" && fullMeta.visitorId) {
      this.setVisitorPresence(fullMeta.visitorId, { isOnline: true, isTabFocused: true }, tenantId);
      const visId = fullMeta.visitorId;
      void import("@/lib/chatSummarizer")
        .then((m) => m.cancelPendingVisitorLeaveSummary(visId, tenantId))
        .catch(() => {});
    }

    return fullMeta;
  }

  /**
   * Join a specific room (e.g., 'reps_floor', 'visitor_cmwuy4xsp0001...')
   */
  public joinRoom(ws: WebSocket, room: string): void {
    if (!room) return;
    if (!this.rooms.has(room)) {
      this.rooms.set(room, new Set());
    }
    this.rooms.get(room)!.add(ws);

    if (!this.socketRooms.has(ws)) {
      this.socketRooms.set(ws, new Set());
    }
    this.socketRooms.get(ws)!.add(room);
  }

  /**
   * Leave a specific room
   */
  public leaveRoom(ws: WebSocket, room: string): void {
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

  /**
   * Remove a socket completely when disconnected
   */
  public removeSocket(ws: WebSocket): void {
    const meta = this.clients.get(ws);
    if (meta?.visitorId) {
      const targetTenant = meta.tenantId || getCurrentTenantId() || DEFAULT_TENANT_ID;
      let hasOther = false;
      for (const [otherWs, otherMeta] of this.clients) {
        if (
          otherWs !== ws &&
          otherMeta.visitorId === meta.visitorId &&
          (otherMeta.tenantId || DEFAULT_TENANT_ID) === targetTenant
        ) {
          hasOther = true;
          break;
        }
      }
      if (!hasOther) {
        this.setVisitorPresence(meta.visitorId, { isOnline: false, isTabFocused: false }, targetTenant);
        const visId = meta.visitorId;
        void import("@/lib/chatSummarizer")
          .then((m) => m.scheduleVisitorLeaveSummary(visId, targetTenant))
          .catch(() => {});
      }
    }

    const clientRooms = this.socketRooms.get(ws);
    if (clientRooms) {
      clientRooms.forEach(room => {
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

  /**
   * Update visitor presence state (online vs tab switched/away vs offline)
   */
  public setVisitorPresence(
    visitorId: string,
    presence: Partial<{ isOnline: boolean; isTabFocused: boolean }>,
    explicitTenantId?: string
  ): void {
    if (!visitorId) return;
    const tenantId = explicitTenantId || getCurrentTenantId() || DEFAULT_TENANT_ID;
    const key = `${tenantId}:${visitorId}`;
    const current = this.visitorPresence.get(key) || { isOnline: true, isTabFocused: true, lastSeen: Date.now() };
    const updated = {
      isOnline: presence.isOnline !== undefined ? presence.isOnline : current.isOnline,
      isTabFocused: presence.isTabFocused !== undefined ? presence.isTabFocused : current.isTabFocused,
      lastSeen: Date.now(),
    };
    this.visitorPresence.set(key, updated);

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

  /**
   * Get visitor presence state
   */
  public getVisitorPresence(
    visitorId: string,
    explicitTenantId?: string
  ): { isOnline: boolean; isTabFocused: boolean; tabStatus: "active" | "away" | "offline" } | undefined {
    const tenantId = explicitTenantId || getCurrentTenantId() || DEFAULT_TENANT_ID;
    const presence = this.visitorPresence.get(`${tenantId}:${visitorId}`);
    if (!presence) return undefined;
    const tabStatus = !presence.isOnline ? "offline" : (presence.isTabFocused ? "active" : "away");
    return {
      isOnline: presence.isOnline,
      isTabFocused: presence.isTabFocused,
      tabStatus,
    };
  }

  /**
   * Update heartbeat status
   */
  public setAlive(ws: WebSocket, isAlive: boolean): void {
    const meta = this.clients.get(ws);
    if (meta) {
      meta.isAlive = isAlive;
    }
  }

  public getMeta(ws: WebSocket): WsClientMeta | undefined {
    return this.clients.get(ws);
  }

  public getClients(): Map<WebSocket, WsClientMeta> {
    return this.clients;
  }

  /**
   * Broadcast an event message to all sockets in a specific room
   */
  public broadcastToRoom<T = unknown>(room: string, type: string, payload: T, explicitTenantId?: string): void {
    const scopedRoom = scopeRoomName(room, explicitTenantId);
    const roomSet = this.rooms.get(scopedRoom);
    if (!roomSet || roomSet.size === 0) return;

    const message: WsEventMessage<T> = {
      type,
      room: scopedRoom,
      payload,
      timestamp: Date.now(),
    };
    const serialized = JSON.stringify(message);

    for (const ws of roomSet) {
      if (ws.readyState === 1 /* OPEN */) {
        try {
          ws.send(serialized);
        } catch (err) {
          console.error(`[WsHub] Failed to send message to socket in room ${scopedRoom}:`, err);
        }
      }
    }
  }

  /**
   * Broadcast to all connected clients
   */
  public broadcastToAll<T = unknown>(type: string, payload: T): void {
    const message: WsEventMessage<T> = {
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
          console.error(`[WsHub] Failed to broadcast message:`, err);
        }
      }
    }
  }

  /**
   * Handle incoming socket messages from client
   */
  public handleIncomingMessage(ws: WebSocket, rawData: string | Buffer): void {
    try {
      const dataStr = typeof rawData === "string" ? rawData : rawData.toString("utf-8");
      const message: WsEventMessage = JSON.parse(dataStr);

      if (!message || !message.type) return;

      switch (message.type) {
        case "ping":
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
          }
          break;

        case "join_room":
          if (message.room) {
            this.joinRoom(ws, message.room);
            if (ws.readyState === 1) {
              ws.send(JSON.stringify({ type: "room_joined", room: message.room, timestamp: Date.now() }));
            }
          }
          break;

        case "leave_room":
          if (message.room) {
            this.leaveRoom(ws, message.room);
            if (ws.readyState === 1) {
              ws.send(JSON.stringify({ type: "room_left", room: message.room, timestamp: Date.now() }));
            }
          }
          break;

        case "chat:typing":
          // Re-broadcast typing event to room
          if (message.room) {
            this.broadcastToRoom(message.room, "chat:typing", message.payload);
          }
          break;

        case "visitor:tab_state":
          if (message.payload && typeof (message.payload as any).visitorId === "string") {
            const vId = (message.payload as any).visitorId;
            const isTabFocused = Boolean((message.payload as any).isTabFocused);
            this.setVisitorPresence(vId, { isOnline: true, isTabFocused });
          }
          break;

        default:
          // If message specifies a room, forward to the room
          if (message.room) {
            this.broadcastToRoom(message.room, message.type, message.payload);
          }
          break;
      }
    } catch (err) {
      console.error("[WsHub] Error handling message:", err);
    }
  }
}

// Global Singleton pattern for Next.js hot-reloading support
declare global {
  // eslint-disable-next-line no-var
  var __apexWsHub: RealtimeWsHub | undefined;
}

export const wsHub: RealtimeWsHub = globalThis.__apexWsHub || new RealtimeWsHub();
if (process.env.NODE_ENV !== "production") {
  globalThis.__apexWsHub = wsHub;
}
