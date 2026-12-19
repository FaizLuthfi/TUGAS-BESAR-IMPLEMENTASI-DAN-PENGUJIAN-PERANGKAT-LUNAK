// src/models/Order.js
export function calculateTotal(items, deliveryFee = 0) {
  return items.reduce((sum, it) => sum + it.subTotal, 0) + Number(deliveryFee || 0);
}

export function createOrder({
  orderId,
  customerId,
  customerName,
  deliveryAddress,
  items,
  payment,
  statusHistory,
  deliveryFee = 0,
  orderDate = new Date().toISOString(),
}) {
  const subtotal = items.reduce((sum, it) => sum + it.subTotal, 0);
  const fee = Number(deliveryFee || 0);
  return {
    orderId,
    orderDate,
    subtotal,
    deliveryFee: fee,
    totalPrice: subtotal + fee,
    deliveryAddress,
    statusHistory,
    items,
    payment,
    customerId,
    customerName,
  };
}

export function getCurrentStatus(order) {
  const h = order.statusHistory;
  return h.length ? h[h.length - 1].status : null;
}
