// src/services/reportService.js
import {
  ORDER_STATUS,
  PAYMENT_METHOD,
  PAYMENT_STATUS,
  STORAGE_KEYS,
} from "../models/constants";
import { getCurrentStatus } from "../models/Order";
import { toWibDate } from "../utils/format";
import { USE_MOCK, apiRequest } from "./api";
import { mockRequest } from "./network";
import { API_TO_PAY_STATUS, API_TO_STATUS } from "./orderService";
import { readJSON } from "./storage";

const TOP_MENU_LIMIT = 5;
const sum = (list, pick) => list.reduce((total, x) => total + pick(x), 0);

// Mode mock: aturan yang sama dengan GET /api/employee/reports/daily.
function buildMockReport(date) {
  const transactions = readJSON(STORAGE_KEYS.orders, [])
    .filter((o) => toWibDate(o.orderDate) === date)
    .sort((a, b) => a.orderDate.localeCompare(b.orderDate))
    .map((o) => {
      const status = getCurrentStatus(o);
      return {
        orderId: o.orderId,
        orderDate: o.orderDate,
        customerName: o.customerName,
        items: o.items.map((i) => ({ name: i.menuName, quantity: i.quantity })),
        status,
        paymentMethod: o.payment.method,
        paymentStatus: o.payment.status,
        totalPrice: o.totalPrice,
        counted: status === ORDER_STATUS.SELESAI && o.payment.status === PAYMENT_STATUS.LUNAS,
        order: o,
      };
    });
  const counted = transactions.filter((t) => t.counted);
  const refunded = transactions.filter((t) => t.paymentStatus === PAYMENT_STATUS.DIKEMBALIKAN);
  const withStatus = (status) => transactions.filter((t) => t.status === status).length;
  const completedOrders = withStatus(ORDER_STATUS.SELESAI);
  const cancelledOrders = withStatus(ORDER_STATUS.DIBATALKAN);

  const menus = {};
  for (const item of counted.flatMap((t) => t.order.items)) {
    const menu = (menus[item.menuName] ??= { name: item.menuName, quantity: 0, revenue: 0 });
    menu.quantity += item.quantity;
    menu.revenue += item.subTotal;
  }

  return {
    date,
    summary: {
      totalOrders: transactions.length,
      completedOrders,
      cancelledOrders,
      activeOrders: transactions.length - completedOrders - cancelledOrders,
      paidOrders: counted.length,
      revenue: sum(counted, (t) => t.totalPrice),
      menuRevenue: sum(counted, (t) => t.order.subtotal),
      deliveryRevenue: sum(counted, (t) => t.order.deliveryFee),
      refundedOrders: refunded.length,
      refundedAmount: sum(refunded, (t) => t.totalPrice),
    },
    paymentMethods: Object.values(PAYMENT_METHOD).map((method) => {
      const list = counted.filter((t) => t.paymentMethod === method);
      return { method, orders: list.length, revenue: sum(list, (t) => t.totalPrice) };
    }),
    topMenus: Object.values(menus)
      .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue || a.name.localeCompare(b.name))
      .slice(0, TOP_MENU_LIMIT),
    transactions,
  };
}

const mapMethod = (method) => (method === "CASH" ? PAYMENT_METHOD.TUNAI : PAYMENT_METHOD.QRIS);

function mapReport(r) {
  const s = r.summary;
  return {
    date: r.date,
    summary: {
      totalOrders: s.total_orders,
      completedOrders: s.completed_orders,
      cancelledOrders: s.cancelled_orders,
      activeOrders: s.active_orders,
      paidOrders: s.paid_orders,
      revenue: s.revenue,
      menuRevenue: s.menu_revenue,
      deliveryRevenue: s.delivery_revenue,
      refundedOrders: s.refunded_orders,
      refundedAmount: s.refunded_amount,
    },
    paymentMethods: r.payment_methods.map((p) => ({ ...p, method: mapMethod(p.method) })),
    topMenus: r.top_menus,
    transactions: r.transactions.map((t) => ({
      orderId: t.order_id,
      orderDate: t.order_date,
      customerName: t.customer_name,
      items: t.items,
      status: API_TO_STATUS[t.status] || t.status,
      paymentMethod: mapMethod(t.payment_method),
      paymentStatus: API_TO_PAY_STATUS[t.payment_status] || t.payment_status,
      totalPrice: t.total_price,
      counted: t.counted,
    })),
  };
}

export const reportService = {
  /** @param {string} date YYYY-MM-DD (WIB) */
  async getDaily(date) {
    if (USE_MOCK) return mockRequest(() => buildMockReport(date));
    const payload = await apiRequest(
      `/api/employee/reports/daily?date=${encodeURIComponent(date)}`
    );
    return { status: 200, ok: true, data: mapReport(payload.report) };
  },
};
