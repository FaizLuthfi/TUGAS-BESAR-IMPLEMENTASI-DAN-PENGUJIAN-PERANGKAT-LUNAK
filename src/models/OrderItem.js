// src/models/OrderItem.js
export function calculateSubTotal(price, quantity) {
  return Number(price) * Number(quantity);
}

export function createOrderItem({ itemId, menuId, menuName, price, quantity, note = "" }) {
  return {
    itemId,
    menuId,
    menuName,
    price: Number(price),
    quantity: Number(quantity),
    note: note || "",
    subTotal: calculateSubTotal(price, quantity),
  };
}
