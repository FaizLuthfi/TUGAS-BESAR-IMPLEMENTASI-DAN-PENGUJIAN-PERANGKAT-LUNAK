// src/context/CartContext.jsx
import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { STORAGE_KEYS, PAYMENT_METHOD, DELIVERY_FEE } from "../models/constants";
import { calculateSubTotal } from "../models/OrderItem";
import { readJSON, writeJSON } from "../services/storage";
import { orderService } from "../services/orderService";
import { useAuth } from "../hooks/useAuth";

export const CartContext = createContext(null);

const loadCart = (customerId) => {
  const all = readJSON(STORAGE_KEYS.cart, {});
  return customerId ? all[customerId] || [] : [];
};

const saveCart = (customerId, items) => {
  if (!customerId) return;
  const all = readJSON(STORAGE_KEYS.cart, {});
  writeJSON(STORAGE_KEYS.cart, { ...all, [customerId]: items });
};

export function CartProvider({ children }) {
  const { user, isCustomer } = useAuth();
  const customerId = isCustomer ? user?.customerId : null;
  const [items, setItems] = useState(() => loadCart(customerId));
  const [placing, setPlacing] = useState(false);

  useEffect(() => {
    setItems(loadCart(customerId));
  }, [customerId]);

  useEffect(() => {
    const sync = (e) => {
      const key = e?.detail?.key;
      if (key === STORAGE_KEYS.cart || key === "*") setItems(loadCart(customerId));
    };
    window.addEventListener("wk99:storage", sync);
    return () => window.removeEventListener("wk99:storage", sync);
  }, [customerId]);

  const commit = useCallback(
    (next) => {
      setItems(next);
      saveCart(customerId, next);
    },
    [customerId]
  );

  const addToCart = useCallback(
    (menu, quantity = 1, note = "") => {
      if (!menu || menu.stock <= 0) return { ok: false, message: "Menu sedang habis" };
      const existing = items.find((i) => i.menuId === menu.menuId);
      const currentQty = existing ? existing.quantity : 0;
      const nextQty = currentQty + quantity;
      if (nextQty > menu.stock)
        return { ok: false, message: `Stok "${menu.name}" hanya tersisa ${menu.stock}` };
      const next = existing
        ? items.map((i) =>
            i.menuId === menu.menuId
              ? {
                  ...i,
                  quantity: nextQty,
                  note: note ? note : i.note || "",
                  subTotal: calculateSubTotal(i.price, nextQty),
                }
              : i
          )
        : [
            ...items,
            {
              menuId: menu.menuId,
              menuName: menu.name,
              price: menu.price,
              emoji: menu.emoji,
              imageUrl: menu.imageUrl || "",
              note: note || "",
              quantity,
              subTotal: calculateSubTotal(menu.price, quantity),
            },
          ];
      commit(next);
      return { ok: true };
    },
    [items, commit]
  );

  const updateQuantity = useCallback(
    (menuId, quantity, maxStock = Infinity) => {
      if (quantity <= 0) {
        commit(items.filter((i) => i.menuId !== menuId));
        return { ok: true };
      }
      if (quantity > maxStock)
        return { ok: false, message: `Stok hanya tersisa ${maxStock}` };
      commit(
        items.map((i) =>
          i.menuId === menuId
            ? { ...i, quantity, subTotal: calculateSubTotal(i.price, quantity) }
            : i
        )
      );
      return { ok: true };
    },
    [items, commit]
  );

  const updateNote = useCallback(
    (menuId, note) => {
      commit(
        items.map((i) => (i.menuId === menuId ? { ...i, note } : i))
      );
    },
    [items, commit]
  );

  const removeFromCart = useCallback(
    (menuId) => commit(items.filter((i) => i.menuId !== menuId)),
    [items, commit]
  );

  // Samakan nama, harga, dan foto di keranjang dengan menu terbaru (menu bisa diedit pegawai).
  const syncMenus = useCallback(
    (menuList) => {
      let changed = false;
      const next = items.map((i) => {
        const m = menuList.find((x) => x.menuId === i.menuId);
        if (
          !m ||
          (m.name === i.menuName &&
            m.price === i.price &&
            m.emoji === i.emoji &&
            (m.imageUrl || "") === i.imageUrl)
        )
          return i;
        changed = true;
        return {
          ...i,
          menuName: m.name,
          price: m.price,
          emoji: m.emoji,
          imageUrl: m.imageUrl || "",
          subTotal: calculateSubTotal(m.price, i.quantity),
        };
      });
      if (changed) commit(next);
    },
    [items, commit]
  );

  const clearCart = useCallback(() => commit([]), [commit]);

  const totalItems = useMemo(() => items.reduce((s, i) => s + i.quantity, 0), [items]);
  const subtotalPrice = useMemo(() => items.reduce((s, i) => s + i.subTotal, 0), [items]);
  const deliveryFee = items.length > 0 ? DELIVERY_FEE : 0;
  const totalPrice = subtotalPrice + deliveryFee;

  const placeOrder = useCallback(
    async ({ deliveryAddress, paymentMethod = PAYMENT_METHOD.QRIS }) => {
      if (!user) return { ok: false, message: "Silakan login terlebih dahulu" };
      setPlacing(true);
      try {
        const res = await orderService.create({
          customer: user,
          cartItems: items,
          deliveryAddress,
          paymentMethod,
        });
        commit([]);
        return { ok: true, order: res.data, message: "Pesanan Berhasil Dibuat!" };
      } catch (e) {
        const message =
          e.code === "NETWORK_ERROR" ? "Gagal memproses pesanan" : e.message;
        return { ok: false, message, code: e.code };
      } finally {
        setPlacing(false);
      }
    },
    [user, items, commit]
  );

  const value = useMemo(
    () => ({
      items,
      totalItems,
      subtotalPrice,
      deliveryFee,
      totalPrice,
      placing,
      addToCart,
      updateQuantity,
      updateNote,
      removeFromCart,
      syncMenus,
      clearCart,
      placeOrder,
    }),
    [
      items,
      totalItems,
      subtotalPrice,
      deliveryFee,
      totalPrice,
      placing,
      addToCart,
      updateQuantity,
      updateNote,
      removeFromCart,
      syncMenus,
      clearCart,
      placeOrder,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
