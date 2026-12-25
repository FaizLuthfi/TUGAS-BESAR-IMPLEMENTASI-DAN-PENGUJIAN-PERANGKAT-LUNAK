// src/services/menuService.js
import { createMenuItem } from "../models/MenuItem";
import { readJSON, writeJSON, genId } from "./storage";
import { mockRequest, ApiError } from "./network";
import { STORAGE_KEYS } from "../models/constants";
import { USE_MOCK, apiRequest, emitRefresh } from "./api";

function mapMenu(r) {
  const materials = (r.materials || []).map((m) => ({
    materialId: m.material_id,
    quantityNeeded: Number(m.quantity_needed || 1),
  }));
  return {
    menuId: r.menu_id,
    name: r.name,
    description: r.description || "",
    price: Number(r.price),
    stock: Number(r.stock),
    available: Number(r.available ?? r.stock),
    category: r.category || "Makanan",
    emoji: r.emoji || "🍽️",
    imageUrl: r.image_url || "",
    materials,
    materialIds: r.material_ids || materials.map((m) => m.materialId),
  };
}

// Mode mock: porsi yang bisa dipesan, dibatasi stok menu dan bahan baku (sama seperti backend).
function withAvailable(menu) {
  const stocks = readJSON(STORAGE_KEYS.materials, []);
  const portions = (menu.materials || []).map((m) => {
    const material = stocks.find((x) => x.id === m.materialId);
    return material ? Math.floor(material.quantity / m.quantityNeeded) : Infinity;
  });
  return { ...menu, available: Math.min(menu.stock, ...portions) };
}

export const menuService = {
  async getAll() {
    if (USE_MOCK) {
      return mockRequest(() => readJSON(STORAGE_KEYS.menus, []).map(withAvailable));
    }
    const payload = await apiRequest("/api/menu");
    return { status: 200, ok: true, data: (payload.items || []).map(mapMenu) };
  },

  // Untuk halaman customer: `stock` berisi porsi yang benar-benar bisa dipesan.
  async getOrderable() {
    const res = await this.getAll();
    return { ...res, data: res.data.map((m) => ({ ...m, stock: m.available })) };
  },

  async getById(menuId) {
    if (USE_MOCK) {
      return mockRequest(() => {
        const m = readJSON(STORAGE_KEYS.menus, []).find((x) => x.menuId === menuId);
        if (!m) throw new ApiError("Menu tidak ditemukan", 404);
        return m;
      });
    }
    const payload = await apiRequest(`/api/menu/${menuId}`);
    return { status: 200, ok: true, data: mapMenu(payload.item) };
  },

  async create({ name, description, price, stock, materialIds, materials, category, emoji, imageUrl }) {
    if (USE_MOCK) {
      return mockRequest(() => {
        const hasMaterials =
          (Array.isArray(materials) && materials.length > 0) ||
          (Array.isArray(materialIds) && materialIds.length > 0);
        const empty =
          !name?.trim() ||
          !description?.trim() ||
          price === "" ||
          price === null ||
          price === undefined ||
          stock === "" ||
          stock === null ||
          stock === undefined ||
          !hasMaterials;
        if (empty) throw new ApiError("Data belum lengkap", 400);
        if (Number(price) <= 0 || Number.isNaN(Number(price)))
          throw new ApiError("Harga harus berupa angka lebih dari 0", 400);
        if (Number(stock) < 0 || Number.isNaN(Number(stock)))
          throw new ApiError("Stok awal tidak valid", 400);
        const menus = readJSON(STORAGE_KEYS.menus, []);
        if (menus.some((m) => m.name.toLowerCase() === name.trim().toLowerCase()))
          throw new ApiError("Nama menu sudah ada", 409);
        const menu = createMenuItem({
          menuId: genId("MNU"),
          name: name.trim(),
          description: description.trim(),
          price,
          stock,
          materialIds,
          materials,
          category: category || "Makanan",
          emoji: emoji || (category === "Minuman" ? "🥤" : "🍽️"),
          imageUrl: imageUrl || "",
        });
        writeJSON(STORAGE_KEYS.menus, [...menus, menu]);
        return menu;
      });
    }

    const payload = await apiRequest("/api/menu", {
      method: "POST",
      body: {
        name,
        description,
        price,
        stock,
        category: category || "Makanan",
        emoji: emoji || (category === "Minuman" ? "🥤" : "🍽️"),
        image_url: imageUrl || null,
        materials: (materials || []).map((m) => ({
          material_id: m.materialId ?? m.id,
          quantity_needed: Number(m.quantityNeeded ?? m.quantity ?? 1),
        })),
        material_ids: materialIds || [],
      },
    });
    emitRefresh(STORAGE_KEYS.menus);
    return { status: 201, ok: true, data: mapMenu(payload.item), message: payload.message };
  },

  async update(menuId, { name, description, price, category, emoji, imageUrl, materials }) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (!name?.trim() || !description?.trim() || price === "" || !materials?.length)
          throw new ApiError("Data belum lengkap", 400);
        if (!(Number(price) > 0)) throw new ApiError("Harga harus berupa angka lebih dari 0", 400);
        const menus = readJSON(STORAGE_KEYS.menus, []);
        const idx = menus.findIndex((m) => m.menuId === menuId);
        if (idx < 0) throw new ApiError("Menu tidak ditemukan", 404);
        const lower = name.trim().toLowerCase();
        if (menus.some((m, i) => i !== idx && m.name.toLowerCase() === lower))
          throw new ApiError("Nama menu sudah ada", 409);
        menus[idx] = createMenuItem({
          menuId,
          name: name.trim(),
          description: description.trim(),
          price,
          stock: menus[idx].stock,
          category,
          emoji,
          imageUrl,
          materials,
        });
        writeJSON(STORAGE_KEYS.menus, menus);
        return menus[idx];
      });
    }

    const payload = await apiRequest(`/api/menu/${menuId}`, {
      method: "PUT",
      body: {
        name,
        description,
        price,
        category,
        emoji,
        image_url: imageUrl || null,
        materials: materials.map((m) => ({
          material_id: m.materialId,
          quantity_needed: m.quantityNeeded,
        })),
      },
    });
    emitRefresh(STORAGE_KEYS.menus);
    return { status: 200, ok: true, data: mapMenu(payload.item), message: payload.message };
  },

  async updateStock(menuId, newStock) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (newStock === "" || newStock === null || newStock === undefined || Number.isNaN(Number(newStock)) || Number(newStock) < 0)
          throw new ApiError("Terjadi Kesalahan Tolong Masukan Data yang Valid.", 400);
        const menus = readJSON(STORAGE_KEYS.menus, []);
        const idx = menus.findIndex((m) => m.menuId === menuId);
        if (idx < 0) throw new ApiError("Menu tidak ditemukan", 404);
        menus[idx] = { ...menus[idx], stock: Number(newStock) };
        writeJSON(STORAGE_KEYS.menus, menus);
        return menus[idx];
      });
    }

    const payload = await apiRequest(`/api/menu/${menuId}/stock`, {
      method: "PATCH",
      body: { stock: newStock },
    });
    emitRefresh(STORAGE_KEYS.menus);
    return { status: 200, ok: true, data: mapMenu(payload.item), message: payload.message };
  },

  async remove(menuId) {
    if (USE_MOCK) {
      return mockRequest(() => {
        const menus = readJSON(STORAGE_KEYS.menus, []);
        writeJSON(
          STORAGE_KEYS.menus,
          menus.filter((m) => m.menuId !== menuId)
        );
        return true;
      });
    }

    await apiRequest(`/api/menu/${menuId}`, { method: "DELETE" });
    emitRefresh(STORAGE_KEYS.menus);
    return { status: 200, ok: true, data: true };
  },
};
