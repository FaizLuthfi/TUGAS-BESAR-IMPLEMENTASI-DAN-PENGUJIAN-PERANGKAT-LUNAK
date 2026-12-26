// src/services/orderService.js
import {
  STORAGE_KEYS,
  ORDER_STATUS,
  ORDER_STATUS_FLOW,
  ACTIVE_STATUSES,
  NOTIF_TARGET,
  PAYMENT_METHOD,
  PAYMENT_STATUS,
  DELIVERY_FEE,
} from "../models/constants";
import { createOrder } from "../models/Order";
import { createOrderItem } from "../models/OrderItem";
import { createOrderStatus } from "../models/OrderStatus";
import { createPayment } from "../models/Payment";
import { readJSON, writeJSON, genId } from "./storage";
import { mockRequest, ApiError } from "./network";
import { notificationService } from "./notificationService";
import { USE_MOCK, apiRequest, emitRefresh } from "./api";

const STATUS_TO_API = {
  [ORDER_STATUS.MENUNGGU]: "MENUNGGU",
  [ORDER_STATUS.DITERIMA]: "DITERIMA",
  [ORDER_STATUS.DIPROSES]: "DIPROSES",
  [ORDER_STATUS.DIKIRIM]: "DIKIRIM",
  [ORDER_STATUS.SELESAI]: "SELESAI",
  [ORDER_STATUS.DIBATALKAN]: "DIBATALKAN",
};

export const API_TO_STATUS = Object.fromEntries(
  Object.entries(STATUS_TO_API).map(([label, code]) => [code, label])
);

export const API_TO_PAY_STATUS = {
  PENDING: PAYMENT_STATUS.BELUM_BAYAR,
  PAID: PAYMENT_STATUS.LUNAS,
  CANCELLED: PAYMENT_STATUS.DIBATALKAN,
  REFUNDED: PAYMENT_STATUS.DIKEMBALIKAN,
};

function mapOrder(r) {
  const items = (r.items || []).map((it) => ({
    itemId: it.item_id,
    menuId: it.menu_id,
    menuName: it.name,
    price: Number(it.unit_price),
    quantity: Number(it.quantity),
    note: it.note || "",
    subTotal: Number(it.subtotal ?? it.unit_price * it.quantity),
  }));
  const subtotal = Number(r.subtotal ?? items.reduce((s, it) => s + it.subTotal, 0));
  const deliveryFee = Number(r.delivery_fee ?? 0);
  const pay = r.payment || {};
  return {
    orderId: r.order_id,
    orderDate: r.order_date,
    subtotal,
    deliveryFee,
    totalPrice: Number(r.total_price ?? subtotal + deliveryFee),
    deliveryAddress: r.delivery_address || "",
    customerId: r.customer_id,
    customerName: r.customer_username || r.customer_nama || "",
    items,
    statusHistory: (r.status_history || []).map((s) => ({
      statusId: s.status_id,
      status: API_TO_STATUS[s.status] || s.status,
      updatedAt: s.updated_at,
      updatedBy: s.updated_by || "Sistem",
    })),
    payment: {
      paymentId: pay.payment_id,
      method: pay.method === "CASH" ? PAYMENT_METHOD.TUNAI : PAYMENT_METHOD.QRIS,
      status: API_TO_PAY_STATUS[pay.status] || PAYMENT_STATUS.BELUM_BAYAR,
      paymentDate: pay.payment_date || null,
    },
  };
}

const getCurrent = (order) =>
  order.statusHistory[order.statusHistory.length - 1]?.status;

const materialUsageForMenu = (menu, matId) => {
  if (Array.isArray(menu?.materials) && menu.materials.length > 0) {
    const found = menu.materials.find((x) => (x.materialId ?? x.id) === matId);
    return found ? Number(found.quantityNeeded ?? 1) : 0;
  }
  return menu?.materialIds?.includes(matId) ? 1 : 0;
};

const calculateMaterialsUsed = (items, menus, materials) => {
  const used = {};
  for (const mat of materials) {
    const total = items.reduce((sum, it) => {
      const menu = menus.find((x) => x.menuId === it.menuId);
      return sum + materialUsageForMenu(menu, mat.id) * it.quantity;
    }, 0);
    if (total > 0) used[mat.id] = total;
  }
  return used;
};

const adjustMaterials = (materials, used, sign) =>
  materials.map((mat) =>
    used[mat.id]
      ? {
          ...mat,
          quantity: mat.quantity + sign * used[mat.id],
          lastUpdated: new Date().toISOString(),
        }
      : mat
  );

const consumeStock = (cartItems) => {
  const menus = readJSON(STORAGE_KEYS.menus, []);
  const materials = readJSON(STORAGE_KEYS.materials, []);

  for (const ci of cartItems) {
    const m = menus.find((x) => x.menuId === ci.menuId);
    if (!m) throw new ApiError(`Menu "${ci.menuName}" tidak ditemukan`, 404);
    if (m.stock < ci.quantity)
      throw new ApiError(`Stok "${m.name}" tidak mencukupi`, 409);
  }

  const nextMenus = menus.map((m) => {
    const ci = cartItems.find((c) => c.menuId === m.menuId);
    return ci ? { ...m, stock: m.stock - ci.quantity } : m;
  });

  const materialsUsed = calculateMaterialsUsed(cartItems, menus, materials);
  const short = new Set(
    materials.filter((mat) => (materialsUsed[mat.id] || 0) > mat.quantity).map((mat) => mat.id)
  );
  if (short.size > 0) {
    const names = cartItems
      .map((ci) => menus.find((m) => m.menuId === ci.menuId))
      .filter((menu) => [...short].some((id) => materialUsageForMenu(menu, id) > 0))
      .map((menu) => menu.name);
    throw new ApiError(
      `Bahan baku tidak mencukupi untuk: ${names.join(", ")}. Kurangi jumlah pesanan.`,
      409
    );
  }

  writeJSON(STORAGE_KEYS.menus, nextMenus);
  writeJSON(STORAGE_KEYS.materials, adjustMaterials(materials, materialsUsed, -1));
  return materialsUsed;
};

const restoreStock = (order) => {
  const menus = readJSON(STORAGE_KEYS.menus, []);
  const materials = readJSON(STORAGE_KEYS.materials, []);

  const nextMenus = menus.map((m) => {
    const oi = order.items.find((i) => i.menuId === m.menuId);
    return oi ? { ...m, stock: m.stock + oi.quantity } : m;
  });

  // Pakai catatan bahan saat pesanan dibuat; resep menu bisa saja sudah diedit.
  const materialsUsed =
    order.materialsUsed ?? calculateMaterialsUsed(order.items, menus, materials);

  writeJSON(STORAGE_KEYS.menus, nextMenus);
  writeJSON(STORAGE_KEYS.materials, adjustMaterials(materials, materialsUsed, 1));
};

export const orderService = {
  async create({ customer, cartItems, deliveryAddress, paymentMethod }) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (!cartItems || cartItems.length === 0)
          throw new ApiError("Keranjang masih kosong", 400);
        if (!deliveryAddress?.trim())
          throw new ApiError("Alamat pengiriman wajib diisi", 400);
        if (![PAYMENT_METHOD.QRIS, PAYMENT_METHOD.TUNAI].includes(paymentMethod))
          throw new ApiError("Metode pembayaran tidak valid", 400);

        const materialsUsed = consumeStock(cartItems);

        const orderId = genId("ORD");
        const items = cartItems.map((ci, i) =>
          createOrderItem({
            itemId: `${orderId}-I${i + 1}`,
            menuId: ci.menuId,
            menuName: ci.menuName,
            price: ci.price,
            quantity: ci.quantity,
            note: ci.note || "",
          })
        );
        const order = { materialsUsed, ...createOrder({
          orderId,
          customerId: customer.customerId,
          customerName: customer.username,
          deliveryAddress: deliveryAddress.trim(),
          deliveryFee: DELIVERY_FEE,
          items,
          payment: createPayment({ paymentId: genId("PAY"), method: paymentMethod }),
          statusHistory: [
            createOrderStatus({
              statusId: genId("STS"),
              status: ORDER_STATUS.MENUNGGU,
              updatedBy: customer.customerId,
            }),
          ],
        }) };
        const orders = readJSON(STORAGE_KEYS.orders, []);
        writeJSON(STORAGE_KEYS.orders, [order, ...orders]);

        notificationService.push({
          target: NOTIF_TARGET.EMPLOYEE,
          title: "Pesanan Baru Masuk",
          message: `Pesanan ${order.orderId} dari ${customer.username} menunggu konfirmasi.`,
          orderId: order.orderId,
        });
        return order;
      });
    }

    const payload = await apiRequest("/api/orders", {
      method: "POST",
      body: {
        delivery_address: deliveryAddress,
        payment_method: paymentMethod === PAYMENT_METHOD.TUNAI ? "CASH" : "QRIS",
        items: cartItems.map((ci) => ({
          menu_id: ci.menuId,
          quantity: ci.quantity,
          note: ci.note || "",
        })),
      },
    });
    emitRefresh(STORAGE_KEYS.orders);
    emitRefresh(STORAGE_KEYS.menus);
    emitRefresh(STORAGE_KEYS.materials);
    emitRefresh(STORAGE_KEYS.notifications);
    return { status: 201, ok: true, data: mapOrder(payload.order), message: payload.message };
  },

  async getAll() {
    if (USE_MOCK) {
      return mockRequest(() => readJSON(STORAGE_KEYS.orders, []));
    }
    const payload = await apiRequest("/api/employee/orders?status=ALL");
    return { status: 200, ok: true, data: (payload.orders || []).map(mapOrder) };
  },

  async getByCustomer(customerId) {
    if (USE_MOCK) {
      return mockRequest(() =>
        readJSON(STORAGE_KEYS.orders, []).filter((o) => o.customerId === customerId)
      );
    }
    const payload = await apiRequest("/api/orders");
    return { status: 200, ok: true, data: (payload.orders || []).map(mapOrder) };
  },

  async getActiveByCustomer(customerId) {
    if (USE_MOCK) {
      return mockRequest(() =>
        readJSON(STORAGE_KEYS.orders, []).filter(
          (o) => o.customerId === customerId && ACTIVE_STATUSES.includes(getCurrent(o))
        )
      );
    }
    const payload = await apiRequest(
      "/api/orders?active=true"
    );
    return { status: 200, ok: true, data: (payload.orders || []).map(mapOrder) };
  },

  async getHistoryByCustomer(customerId) {
    if (USE_MOCK) {
      return mockRequest(() =>
        readJSON(STORAGE_KEYS.orders, []).filter(
          (o) =>
            o.customerId === customerId &&
            [ORDER_STATUS.SELESAI, ORDER_STATUS.DIBATALKAN].includes(getCurrent(o))
        )
      );
    }
    const payload = await apiRequest(
      "/api/orders?active=false"
    );
    return { status: 200, ok: true, data: (payload.orders || []).map(mapOrder) };
  },

  async getIncoming() {
    if (USE_MOCK) {
      return mockRequest(() =>
        readJSON(STORAGE_KEYS.orders, []).filter(
          (o) => getCurrent(o) === ORDER_STATUS.MENUNGGU
        )
      );
    }
    const payload = await apiRequest("/api/employee/orders?status=MENUNGGU");
    return { status: 200, ok: true, data: (payload.orders || []).map(mapOrder) };
  },

  async getById(orderId) {
    if (USE_MOCK) {
      return mockRequest(() => {
        const o = readJSON(STORAGE_KEYS.orders, []).find((x) => x.orderId === orderId);
        if (!o) throw new ApiError("Pesanan tidak ditemukan", 404);
        return o;
      });
    }
    const payload = await apiRequest(`/api/employee/orders/${orderId}`);
    return { status: 200, ok: true, data: mapOrder(payload.order) };
  },

  async accept(orderId, employee) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (!orderId) throw new ApiError("Silakan pilih pesanan terlebih dahulu.", 400);
        const orders = readJSON(STORAGE_KEYS.orders, []);
        const idx = orders.findIndex((o) => o.orderId === orderId);
        if (idx < 0) throw new ApiError("Pesanan tidak ditemukan", 404);
        if (getCurrent(orders[idx]) !== ORDER_STATUS.MENUNGGU)
          throw new ApiError("Pesanan sudah diproses.", 409);
        const updated = {
          ...orders[idx],
          statusHistory: [
            ...orders[idx].statusHistory,
            createOrderStatus({
              statusId: genId("STS"),
              status: ORDER_STATUS.DITERIMA,
              updatedBy: employee.name || employee.username || employee.id,
            }),
          ],
        };
        orders[idx] = updated;
        writeJSON(STORAGE_KEYS.orders, orders);
        notificationService.push({
          target: NOTIF_TARGET.CUSTOMER,
          userId: updated.customerId,
          title: "Pesanan Diterima",
          message: `Pesanan ${updated.orderId} telah diterima oleh warkop.`,
          orderId: updated.orderId,
        });
        return updated;
      });
    }

    const payload = await apiRequest(`/api/employee/orders/${orderId}/accept`, {
      method: "POST",
    });
    emitRefresh(STORAGE_KEYS.orders);
    emitRefresh(STORAGE_KEYS.notifications);
    return { status: 200, ok: true, data: mapOrder(payload.order), message: payload.message };
  },

  async updateStatus(orderId, newStatus, employee) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (!orderId) throw new ApiError("Silakan pilih pesanan terlebih dahulu.", 400);
        if (!Object.values(ORDER_STATUS).includes(newStatus))
          throw new ApiError("Status tidak dapat diubah.", 400);
        const orders = readJSON(STORAGE_KEYS.orders, []);
        const idx = orders.findIndex((o) => o.orderId === orderId);
        if (idx < 0) throw new ApiError("Pesanan tidak ditemukan", 404);
        const current = getCurrent(orders[idx]);
        if (current === ORDER_STATUS.SELESAI || current === ORDER_STATUS.DIBATALKAN)
          throw new ApiError("Status tidak dapat diubah.", 409);
        if (newStatus === current)
          throw new ApiError(`Status pesanan sudah ${current}`, 400);

        if (newStatus !== ORDER_STATUS.DIBATALKAN) {
          const curPos = ORDER_STATUS_FLOW.indexOf(current);
          const newPos = ORDER_STATUS_FLOW.indexOf(newStatus);
          if (newPos < curPos || newPos === -1)
            throw new ApiError("Status tidak dapat diubah.", 409);
        }

        const paid = orders[idx].payment.status === PAYMENT_STATUS.LUNAS;
        if (newStatus === ORDER_STATUS.SELESAI && !paid)
          throw new ApiError(
            "Pesanan belum lunas. Tandai pembayaran lunas sebelum menyelesaikan pesanan.",
            409
          );

        const cancelled = newStatus === ORDER_STATUS.DIBATALKAN;
        if (cancelled) restoreStock(orders[idx]);

        const updated = {
          ...orders[idx],
          statusHistory: [
            ...orders[idx].statusHistory,
            createOrderStatus({
              statusId: genId("STS"),
              status: newStatus,
              updatedBy: employee.name || employee.username || employee.id,
            }),
          ],
          payment: cancelled
            ? {
                ...orders[idx].payment,
                status: paid ? PAYMENT_STATUS.DIKEMBALIKAN : PAYMENT_STATUS.DIBATALKAN,
              }
            : orders[idx].payment,
        };
        orders[idx] = updated;
        writeJSON(STORAGE_KEYS.orders, orders);
        notificationService.push({
          target: NOTIF_TARGET.CUSTOMER,
          userId: updated.customerId,
          title: "Status Pesanan Diperbarui",
          message:
            `Pesanan ${updated.orderId} sekarang berstatus "${newStatus}".` +
            (cancelled && paid
              ? " Pembayaran yang sudah lunas ditandai sebagai Dana Dikembalikan."
              : ""),
          orderId: updated.orderId,
        });
        return updated;
      });
    }

    const payload = await apiRequest(`/api/employee/orders/${orderId}/status`, {
      method: "PATCH",
      body: {
        status: STATUS_TO_API[newStatus] || newStatus,
      },
    });
    emitRefresh(STORAGE_KEYS.orders);
    emitRefresh(STORAGE_KEYS.menus);
    emitRefresh(STORAGE_KEYS.materials);
    emitRefresh(STORAGE_KEYS.notifications);
    return { status: 200, ok: true, data: mapOrder(payload.order), message: payload.message };
  },

  async markPaid(orderId, actor = "customer") {
    if (USE_MOCK) {
      return mockRequest(() => {
        const orders = readJSON(STORAGE_KEYS.orders, []);
        const idx = orders.findIndex((o) => o.orderId === orderId);
        if (idx < 0) throw new ApiError("Pesanan tidak ditemukan.", 404);
        if (getCurrent(orders[idx]) === ORDER_STATUS.DIBATALKAN)
          throw new ApiError("Pembayaran tidak dapat diproses untuk pesanan yang dibatalkan.", 409);

        const updated = {
          ...orders[idx],
          payment: {
            ...orders[idx].payment,
            status: PAYMENT_STATUS.LUNAS,
            paymentDate: new Date().toISOString(),
          },
        };
        orders[idx] = updated;
        writeJSON(STORAGE_KEYS.orders, orders);

        notificationService.push({
          target: NOTIF_TARGET.CUSTOMER,
          userId: updated.customerId,
          title: "Pembayaran Dikonfirmasi",
          message:
            actor === "customer"
              ? `Pembayaran simulasi QRIS untuk pesanan ${updated.orderId} telah dikonfirmasi lunas.`
              : `Pembayaran untuk pesanan ${updated.orderId} telah ditandai lunas oleh pegawai.`,
          orderId: updated.orderId,
        });
        return updated;
      });
    }

    const payload = await apiRequest(`/api/orders/${orderId}/pay`, {
      method: "POST",
    });
    emitRefresh(STORAGE_KEYS.orders);
    emitRefresh(STORAGE_KEYS.notifications);
    return { status: 200, ok: true, data: mapOrder(payload.order), message: payload.message };
  },

  getTopMenuIds(customerId, limit = 3) {
    const orders = readJSON(STORAGE_KEYS.orders, []).filter(
      (o) => o.customerId === customerId
    );
    const count = {};
    for (const o of orders)
      for (const it of o.items) count[it.menuId] = (count[it.menuId] || 0) + it.quantity;
    return Object.entries(count)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([menuId]) => menuId);
  },
};
