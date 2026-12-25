// src/pages/customer/CartPage.jsx
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Loader2,
  MapPin,
  Minus,
  Plus,
  QrCode,
  ShoppingCart,
  StickyNote,
  Trash2,
  XCircle,
} from "lucide-react";
import { menuService } from "../../services/menuService";
import { orderService } from "../../services/orderService";
import { PAYMENT_METHOD, STORAGE_KEYS, paymentMethodLabel } from "../../models/constants";
import { useAsync } from "../../hooks/useAsync";
import { useAuth } from "../../hooks/useAuth";
import { useCart } from "../../hooks/useCart";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import QrPaymentModal from "../../components/QrPaymentModal";
import { formatRupiah } from "../../utils/format";

export default function CartPage() {
  const { user } = useAuth();
  const cart = useCart();
  const navigate = useNavigate();

  const menus = useAsync(() => menuService.getOrderable(), [], { refreshOn: [STORAGE_KEYS.menus] });
  const orders = useAsync(() => orderService.getByCustomer(user.customerId), [user.customerId], {
    refreshOn: [STORAGE_KEYS.orders],
  });
  useLiveRefresh(menus.reload, 5000);

  const { syncMenus } = cart;
  useEffect(() => {
    if (menus.data) syncMenus(menus.data);
  }, [menus.data, syncMenus]);

  const [address, setAddress] = useState("");
  const [payment, setPayment] = useState(PAYMENT_METHOD.QRIS);
  const [openNotes, setOpenNotes] = useState({});
  const [formError, setFormError] = useState("");
  const [resultModal, setResultModal] = useState(null); // { ok: true, order } | { ok: false, message }
  const [qrOrder, setQrOrder] = useState(null);

  useEffect(() => {
    if (address || !orders.data || orders.data.length === 0) return;
    const latest = [...orders.data].sort((a, b) => b.orderDate.localeCompare(a.orderDate))[0];
    if (latest?.deliveryAddress) setAddress(latest.deliveryAddress);
  }, [orders.data, address]);

  const menuList = menus.data || [];
  const stockOf = (id) => menuList.find((m) => m.menuId === id)?.stock ?? Infinity;

  const changeQty = (item, next) => {
    setFormError("");
    const res = cart.updateQuantity(item.menuId, next, stockOf(item.menuId));
    if (!res.ok) setFormError(res.message);
  };

  const toggleNote = (menuId) => {
    setOpenNotes((prev) => ({ ...prev, [menuId]: !prev[menuId] }));
  };

  const handleCheckout = async () => {
    setFormError("");
    if (!address.trim()) {
      setFormError("Alamat pengiriman wajib diisi");
      return;
    }
    const res = await cart.placeOrder({ deliveryAddress: address, paymentMethod: payment });
    if (res.ok) {
      setResultModal({ ok: true, order: res.order });
      menus.reload(true);
      orders.reload(true);
    } else {
      setResultModal({ ok: false, message: res.message || "Gagal memproses pesanan" });
    }
  };

  const handlePaid = (updatedOrder) => {
    setQrOrder(null);
    navigate(`/status?order=${encodeURIComponent(updatedOrder.orderId)}`);
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-amber-50 pb-24 lg:pb-10">
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to="/menu"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
              aria-label="Kembali ke menu"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-2xl font-extrabold text-stone-900">Keranjang</h1>
              <p className="text-xs text-stone-500">Periksa pesanan, catatan, dan pembayaranmu.</p>
            </div>
          </div>
          <Link
            to="/menu"
            className="rounded-lg border border-amber-600 bg-white px-3.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-50"
          >
            + Tambah Menu
          </Link>
        </div>

        {cart.items.length === 0 ? (
          <EmptyState
            icon={ShoppingCart}
            title="Keranjang masih kosong"
            message="Tambahkan menu favoritmu dari daftar menu terlebih dahulu."
            action={
              <Link
                to="/menu"
                className="rounded-lg bg-amber-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-800"
              >
                Lihat Daftar Menu
              </Link>
            }
          />
        ) : (
          <div className="space-y-5">
            {/* Lokasi Pengiriman */}
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <label
                htmlFor="delivery-address"
                className="mb-2 flex items-center gap-2 text-sm font-bold text-stone-900"
              >
                <MapPin className="h-4 w-4 text-amber-700" />
                Lokasi Pengiriman
              </label>
              <textarea
                id="delivery-address"
                rows={2}
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  if (formError) setFormError("");
                }}
                placeholder="Contoh: Jl. Telekomunikasi No. 1, Bandung"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-200"
              />
            </section>

            {/* Daftar Item */}
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-stone-500">
                Item Pesanan ({cart.totalItems})
              </h2>
              <ul className="divide-y divide-stone-100">
                {cart.items.map((item) => {
                  const stock = stockOf(item.menuId);
                  const over = Number.isFinite(stock) && item.quantity > stock;
                  const noteOpen = !!openNotes[item.menuId] || !!item.note;
                  return (
                    <li key={item.menuId} className="py-4 first:pt-0 last:pb-0">
                      <div className="flex items-start gap-3">
                        <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-amber-100 text-3xl">
                          {item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt={item.menuName}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            item.emoji || "🍽️"
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-stone-900">{item.menuName}</p>
                          <p className="text-xs text-stone-500">{formatRupiah(item.price)}</p>
                          <button
                            type="button"
                            onClick={() => toggleNote(item.menuId)}
                            className="mt-2 inline-flex items-center gap-1 rounded-full border border-stone-300 px-2.5 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-50"
                          >
                            <StickyNote className="h-3 w-3" />
                            Notes
                          </button>
                        </div>

                        <div className="flex flex-col items-end gap-2">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => changeQty(item, item.quantity - 1)}
                              className="rounded-md border border-stone-300 p-1.5 hover:bg-stone-50"
                              aria-label="Kurangi"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-7 text-center text-sm font-bold">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => changeQty(item, item.quantity + 1)}
                              className="rounded-md border border-stone-300 p-1.5 hover:bg-stone-50"
                              aria-label="Tambah"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold text-amber-800">
                              {formatRupiah(item.subTotal)}
                            </span>
                            <button
                              type="button"
                              onClick={() => cart.removeFromCart(item.menuId)}
                              className="rounded-md p-1 text-red-500 hover:bg-red-50"
                              aria-label="Hapus item"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>

                      {noteOpen && (
                        <div className="mt-3 pl-0 sm:pl-[4.25rem]">
                          <input
                            type="text"
                            value={item.note || ""}
                            onChange={(e) => cart.updateNote(item.menuId, e.target.value)}
                            placeholder="Tambahkan catatan (mis. tidak pedas, sedikit es)..."
                            className="w-full rounded-lg border border-stone-300 bg-stone-50 px-3 py-2 text-xs focus:border-amber-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-200"
                          />
                        </div>
                      )}

                      {over && (
                        <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-red-600">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Stok tersisa {stock}. Kurangi jumlah pesanan.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Metode Pembayaran & Rincian Harga */}
            <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <div>
                <h2 className="mb-2 text-sm font-bold text-stone-900">Metode Pembayaran</h2>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    [PAYMENT_METHOD.QRIS, QrCode],
                    [PAYMENT_METHOD.TUNAI, Banknote],
                  ].map(([m, Icon]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPayment(m)}
                      className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold transition ${payment === m
                          ? "border-amber-600 bg-amber-50 text-amber-800"
                          : "border-stone-300 text-stone-600 hover:bg-stone-50"
                        }`}
                    >
                      <Icon className="h-4 w-4" />
                      {paymentMethodLabel(m)}
                    </button>
                  ))}
                </div>
                <p className="mt-2 rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500">
                  {payment === PAYMENT_METHOD.QRIS
                    ? "Simulasi: setelah pesanan dibuat, kode QR contoh ditampilkan dan tidak ada uang yang ditransfer. Status pembayaran mulai sebagai Belum Dibayar."
                    : "Bayar tunai langsung kepada kurir saat pesanan tiba. Status pembayaran menjadi Lunas setelah ditandai oleh pegawai."}
                </p>
              </div>

              <dl className="space-y-2 border-t border-stone-100 pt-4 text-sm">
                <div className="flex justify-between text-stone-600">
                  <dt>Harga</dt>
                  <dd className="font-semibold text-stone-900">
                    {formatRupiah(cart.subtotalPrice)}
                  </dd>
                </div>
                <div className="flex justify-between text-stone-600">
                  <dt>Ongkir</dt>
                  <dd className="font-semibold text-stone-900">
                    {formatRupiah(cart.deliveryFee)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-stone-200 pt-2 text-base font-extrabold">
                  <dt>Harga total</dt>
                  <dd className="text-amber-800">{formatRupiah(cart.totalPrice)}</dd>
                </div>
              </dl>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <button
                type="button"
                disabled={cart.placing}
                onClick={handleCheckout}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 px-4 py-3.5 text-sm font-bold text-white transition hover:bg-amber-800 disabled:opacity-60"
              >
                {cart.placing && <Loader2 className="h-4 w-4 animate-spin" />}
                {cart.placing ? "Memproses..." : "Beli dan antar sekarang"}
              </button>
            </section>
          </div>
        )}
      </div>

      {/* P003: Pop-up Hasil Pemesanan */}
      <Modal
        open={!!resultModal}
        onClose={() => setResultModal(null)}
        title={resultModal?.ok ? "Pesanan Berhasil Dibuat!" : "Gagal memproses pesanan"}
        maxWidth="max-w-md"
      >
        {resultModal?.ok ? (
          <div className="py-3 text-center">
            <CheckCircle2 className="mx-auto h-16 w-16 text-emerald-600" />
            <h3 className="mt-3 text-xl font-extrabold text-stone-900">
              Pesanan Berhasil Dibuat!
            </h3>
            <p className="mt-1.5 text-sm text-stone-600">
              Nomor pesanan <b>{resultModal.order.orderId}</b> sebesar{" "}
              <b>{formatRupiah(resultModal.order.totalPrice)}</b> telah dikirim ke pegawai.
            </p>
            <div className="mt-6 flex flex-col gap-2">
              {resultModal.order.payment.method === PAYMENT_METHOD.QRIS && (
                <button
                  type="button"
                  onClick={() => {
                    const o = resultModal.order;
                    setResultModal(null);
                    setQrOrder(o);
                  }}
                  className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
                >
                  <QrCode className="h-4 w-4" />
                  Bayar (Simulasi QRIS)
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const oid = resultModal.order.orderId;
                  setResultModal(null);
                  navigate(`/status?order=${encodeURIComponent(oid)}`);
                }}
                className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-800"
              >
                Lihat Detail Pesanan
              </button>
              <button
                type="button"
                onClick={() => {
                  setResultModal(null);
                  navigate("/menu");
                }}
                className="rounded-xl border border-stone-300 px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                Kembali ke Menu
              </button>
            </div>
          </div>
        ) : (
          <div className="py-3 text-center">
            <XCircle className="mx-auto h-16 w-16 text-red-500" />
            <h3 className="mt-3 text-xl font-extrabold text-stone-900">
              Gagal memproses pesanan
            </h3>
            <p className="mt-1.5 text-sm text-stone-600">{resultModal?.message}</p>
            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => {
                  setResultModal(null);
                  handleCheckout();
                }}
                className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-800"
              >
                Coba Lagi
              </button>
              <button
                type="button"
                onClick={() => {
                  setResultModal(null);
                  navigate("/menu");
                }}
                className="rounded-xl border border-stone-300 px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                Kembali ke Menu
              </button>
            </div>
          </div>
        )}
      </Modal>

      <QrPaymentModal
        open={!!qrOrder}
        onClose={() => {
          const oid = qrOrder?.orderId;
          setQrOrder(null);
          if (oid) navigate(`/status?order=${encodeURIComponent(oid)}`);
        }}
        order={qrOrder}
        onPaid={handlePaid}
      />
    </div>
  );
}
