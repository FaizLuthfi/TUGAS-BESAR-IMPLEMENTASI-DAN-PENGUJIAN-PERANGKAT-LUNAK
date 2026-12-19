// src/services/materialService.js
import { STORAGE_KEYS } from "../models/constants";
import { createMaterialStock } from "../models/MaterialStock";
import { readJSON, writeJSON, genId } from "./storage";
import { mockRequest, ApiError } from "./network";
import { USE_MOCK, apiRequest, emitRefresh } from "./api";

function mapMaterial(r) {
  return {
    id: r.material_id,
    materialName: r.material_name,
    quantity: Number(r.quantity),
    unit: r.unit || "porsi",
    lastUpdated: r.last_updated || new Date().toISOString(),
  };
}

const INVALID_STOCK_MSG = "Terjadi Kesalahan Tolong Masukan Data yang Valid.";

export const materialService = {
  async getAll() {
    if (USE_MOCK) {
      return mockRequest(() => readJSON(STORAGE_KEYS.materials, []));
    }
    const payload = await apiRequest("/api/materials");
    return { status: 200, ok: true, data: (payload.materials || []).map(mapMaterial) };
  },

  async setQuantity(id, quantity) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (quantity === "" || quantity === null || quantity === undefined)
          throw new ApiError(INVALID_STOCK_MSG, 400);
        const qty = Number(quantity);
        if (Number.isNaN(qty) || !Number.isInteger(qty) || qty < 0)
          throw new ApiError(INVALID_STOCK_MSG, 400);
        const list = readJSON(STORAGE_KEYS.materials, []);
        const idx = list.findIndex((m) => m.id === id);
        if (idx < 0) throw new ApiError("Bahan baku tidak ditemukan", 404);
        list[idx] = { ...list[idx], quantity: qty, lastUpdated: new Date().toISOString() };
        writeJSON(STORAGE_KEYS.materials, list);
        return list[idx];
      });
    }

    const payload = await apiRequest(`/api/materials/${id}`, {
      method: "PUT",
      body: { quantity },
    });
    emitRefresh(STORAGE_KEYS.materials);
    return { status: 200, ok: true, data: mapMaterial(payload.material), message: payload.message };
  },

  async adjustQuantity(id, delta) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (delta === "" || delta === null || delta === undefined)
          throw new ApiError(INVALID_STOCK_MSG, 400);
        const d = Number(delta);
        if (Number.isNaN(d) || !Number.isInteger(d))
          throw new ApiError(INVALID_STOCK_MSG, 400);
        const list = readJSON(STORAGE_KEYS.materials, []);
        const idx = list.findIndex((m) => m.id === id);
        if (idx < 0) throw new ApiError("Bahan baku tidak ditemukan", 404);
        const next = list[idx].quantity + d;
        if (next < 0) throw new ApiError(INVALID_STOCK_MSG, 400);
        list[idx] = { ...list[idx], quantity: next, lastUpdated: new Date().toISOString() };
        writeJSON(STORAGE_KEYS.materials, list);
        return list[idx];
      });
    }

    const payload = await apiRequest(`/api/materials/${id}/adjust`, {
      method: "PATCH",
      body: { delta },
    });
    emitRefresh(STORAGE_KEYS.materials);
    return { status: 200, ok: true, data: mapMaterial(payload.material), message: payload.message };
  },

  async create({ materialName, quantity, unit }) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (!materialName?.trim() || quantity === "" || quantity === null || quantity === undefined)
          throw new ApiError(INVALID_STOCK_MSG, 400);
        const qty = Number(quantity);
        if (Number.isNaN(qty) || !Number.isInteger(qty) || qty < 0)
          throw new ApiError(INVALID_STOCK_MSG, 400);
        const list = readJSON(STORAGE_KEYS.materials, []);
        const item = createMaterialStock({
          id: genId("MAT"),
          materialName: materialName.trim(),
          quantity: qty,
          unit: unit?.trim() || "porsi",
        });
        writeJSON(STORAGE_KEYS.materials, [...list, item]);
        return item;
      });
    }

    const payload = await apiRequest("/api/materials", {
      method: "POST",
      body: {
        material_name: materialName,
        quantity,
        unit: unit?.trim() || "porsi",
      },
    });
    emitRefresh(STORAGE_KEYS.materials);
    return { status: 201, ok: true, data: mapMaterial(payload.material), message: payload.message };
  },
};
