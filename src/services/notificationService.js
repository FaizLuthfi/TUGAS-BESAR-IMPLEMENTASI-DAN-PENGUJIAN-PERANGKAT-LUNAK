// src/services/notificationService.js
import { STORAGE_KEYS } from "../models/constants";
import { readJSON, writeJSON, genId } from "./storage";
import { USE_MOCK, apiRequest, emitRefresh } from "./api";

function mapNotif(r) {
  return {
    notifId: r.notif_id,
    target: r.target,
    userId: r.user_id,
    title: r.title,
    message: r.message,
    orderId: r.order_id,
    read: Boolean(r.is_read),
    createdAt: r.created_at,
  };
}

export const notificationService = {
  push({ target, userId = null, title, message, orderId = null }) {
    const list = readJSON(STORAGE_KEYS.notifications, []);
    const notif = {
      notifId: genId("NTF"),
      target,
      userId,
      title,
      message,
      orderId,
      read: false,
      createdAt: new Date().toISOString(),
    };
    writeJSON(STORAGE_KEYS.notifications, [notif, ...list].slice(0, 100));
    return notif;
  },

  // Synchronous (untuk mode mock)
  getFor({ target, userId = null }) {
    return readJSON(STORAGE_KEYS.notifications, []).filter(
      (n) => n.target === target && (n.userId === null || n.userId === userId)
    );
  },

  // Async (bekerja untuk mode API maupun mock)
  async listFor({ target, userId = null }) {
    if (USE_MOCK) {
      return this.getFor({ target, userId });
    }
    const q = new URLSearchParams({ target });
    if (userId !== null && userId !== undefined) q.set("user_id", String(userId));
    const payload = await apiRequest(`/api/notifications?${q.toString()}`, {
      skipNetworkCheck: true,
    });
    return (payload.notifications || []).map(mapNotif);
  },

  async markAllRead({ target, userId = null }) {
    if (USE_MOCK) {
      const list = readJSON(STORAGE_KEYS.notifications, []).map((n) =>
        n.target === target && (n.userId === null || n.userId === userId)
          ? { ...n, read: true }
          : n
      );
      writeJSON(STORAGE_KEYS.notifications, list);
      return;
    }
    await apiRequest("/api/notifications/read-all", {
      method: "POST",
      body: { target, user_id: userId },
      skipNetworkCheck: true,
    });
    emitRefresh(STORAGE_KEYS.notifications);
  },

  async markRead(notifId) {
    if (USE_MOCK) {
      const list = readJSON(STORAGE_KEYS.notifications, []).map((n) =>
        n.notifId === notifId ? { ...n, read: true } : n
      );
      writeJSON(STORAGE_KEYS.notifications, list);
      return;
    }
    await apiRequest(`/api/notifications/${notifId}/read`, {
      method: "PATCH",
      skipNetworkCheck: true,
    });
    emitRefresh(STORAGE_KEYS.notifications);
  },

  async clearFor({ target, userId = null }) {
    if (USE_MOCK) {
      const list = readJSON(STORAGE_KEYS.notifications, []).filter(
        (n) => !(n.target === target && (n.userId === null || n.userId === userId))
      );
      writeJSON(STORAGE_KEYS.notifications, list);
      return;
    }
    const q = new URLSearchParams({ target });
    if (userId !== null && userId !== undefined) q.set("user_id", String(userId));
    await apiRequest(`/api/notifications?${q.toString()}`, {
      method: "DELETE",
      skipNetworkCheck: true,
    });
    emitRefresh(STORAGE_KEYS.notifications);
  },
};
