// src/services/feedbackService.js
import { STORAGE_KEYS, ORDER_STATUS } from "../models/constants";
import { createFeedback } from "../models/Feedback";
import { readJSON, writeJSON, genId } from "./storage";
import { mockRequest, ApiError } from "./network";
import { USE_MOCK, apiRequest, emitRefresh } from "./api";

function mapFeedback(r) {
  return {
    feedbackId: r.feedback_id,
    orderId: r.order_id,
    customerId: r.customer_id,
    customerName: r.customer_name,
    rating: Number(r.rating),
    message: r.message,
    createdAt: r.created_at,
  };
}

export const feedbackService = {
  async create({ orderId, customer, rating, message }) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (!message || !message.trim())
          throw new ApiError("Ulasan tidak boleh kosong.", 400);
        const r = Number(rating);
        if (!r || r < 1 || r > 5) throw new ApiError("Rating harus 1 sampai 5", 400);

        const orders = readJSON(STORAGE_KEYS.orders, []);
        const order = orders.find((o) => o.orderId === orderId);
        if (!order) throw new ApiError("Pesanan tidak ditemukan", 404);
        const current = order.statusHistory[order.statusHistory.length - 1]?.status;
        if (current !== ORDER_STATUS.SELESAI)
          throw new ApiError("Ulasan hanya untuk pesanan yang sudah selesai", 409);

        const list = readJSON(STORAGE_KEYS.feedbacks, []);
        if (list.some((f) => f.orderId === orderId))
          throw new ApiError("Pesanan ini sudah diberi ulasan", 409);

        const fb = createFeedback({
          feedbackId: genId("FB"),
          rating: r,
          message: message.trim(),
          orderId,
          customerId: customer.customerId,
          customerName: customer.username,
        });
        writeJSON(STORAGE_KEYS.feedbacks, [fb, ...list]);
        return fb;
      });
    }

    if (!message || !message.trim())
      throw new ApiError("Ulasan tidak boleh kosong.", 400);
    const payload = await apiRequest("/api/feedback", {
      method: "POST",
      body: {
        order_id: orderId,
        customer_id: customer.customerId,
        rating: Number(rating),
        message: message.trim(),
      },
    });
    emitRefresh(STORAGE_KEYS.feedbacks);
    return {
      status: 201,
      ok: true,
      data: mapFeedback(payload.feedback),
      message: payload.message || "Terima kasih atas ulasannya.",
    };
  },

  async getAll() {
    if (USE_MOCK) {
      return mockRequest(() => readJSON(STORAGE_KEYS.feedbacks, []));
    }
    const payload = await apiRequest("/api/feedback");
    return { status: 200, ok: true, data: (payload.feedbacks || []).map(mapFeedback) };
  },

  async getByCustomer(customerId) {
    if (USE_MOCK) {
      return mockRequest(() =>
        readJSON(STORAGE_KEYS.feedbacks, []).filter((f) => f.customerId === customerId)
      );
    }
    const payload = await apiRequest(
      `/api/feedback?customer_id=${encodeURIComponent(customerId)}`
    );
    return { status: 200, ok: true, data: (payload.feedbacks || []).map(mapFeedback) };
  },

  async getSummary() {
    if (USE_MOCK) {
      return mockRequest(() => {
        const list = readJSON(STORAGE_KEYS.feedbacks, []);
        const total = list.length;
        const average = total
          ? Number((list.reduce((s, f) => s + f.rating, 0) / total).toFixed(1))
          : 0;
        const distribution = [5, 4, 3, 2, 1].map((star) => ({
          star,
          count: list.filter((f) => f.rating === star).length,
        }));
        return { total, average, distribution, latest: list.slice(0, 10) };
      });
    }
    const payload = await apiRequest("/api/feedback/summary");
    return {
      status: 200,
      ok: true,
      data: {
        total: payload.total || 0,
        average: payload.average || 0,
        distribution: payload.distribution || [],
        latest: (payload.latest || []).map(mapFeedback),
      },
    };
  },
};
