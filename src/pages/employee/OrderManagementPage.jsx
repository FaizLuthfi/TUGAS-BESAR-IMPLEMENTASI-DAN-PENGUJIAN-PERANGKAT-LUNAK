// src/pages/employee/OrderManagementPage.jsx
import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Loader2,
  MapPin,
  PackageCheck,
  RefreshCw,
  Search,
  Truck,
  User,
  Wallet,
  WifiOff,
  XCircle,
} from "lucide-react";
import { orderService } from "../../services/orderService";
import { ORDER_STATUS, PAYMENT_STATUS, STORAGE_KEYS, paymentMethodLabel } from "../../models/constants";
import { getCurrentStatus } from "../../models/Order";
import { useAsync } from "../../hooks/useAsync";
import { useAuth } from "../../hooks/useAuth";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import PaymentStatusBadge from "../../components/PaymentStatusBadge";
import StatusBadge from "../../components/StatusBadge";
import { formatDateTime, formatRupiah } from "../../utils/format";

const FILTER_TABS = ["Semua", ...Object.values(ORDER_STATUS)];

const NEXT_ACTION = {
  [ORDER_STATUS.MENUNGGU]: {
    label: "Terima Pesanan",
    icon: CheckCircle2,
    type: "accept",
    color: "bg-emerald-600 hover:bg-emerald-700",
  },
  [ORDER_STATUS.DITERIMA]: {
    label: "Mulai Proses",
    icon: ChefHat,
    type: "status",
    next: ORDER_STATUS.DIPROSES,
    color: "bg-indigo-600 hover:bg-indigo-700",
  },
  [ORDER_STATUS.DIPROSES]: {
    label: "Kirim Pesanan",
    icon: Truck,
    type: "status",
    next: ORDER_STATUS.DIKIRIM,
    color: "bg-purple-600 hover:bg-purple-700",
  },
  [ORDER_STATUS.DIKIRIM]: {
    label: "Tandai Selesai",
    icon: PackageCheck,
    type: "status",
    next: ORDER_STATUS.SELESAI,
    color: "bg-emerald-600 hover:bg-emerald-700",
  },
};

export default function OrderManagementPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(
    () => orderService.getAll(),
    [],
    { refreshOn: [STORAGE_KEYS.orders] }
  );
  useLiveRefresh(reload, 5000);

  const [filter, setFilter] = useState("Semua");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [draftStatus, setDraftStatus] = useState({});
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const allOrders = useMemo(
    () => (data ? [...data].sort((a, b) => b.orderDate.localeCompare(a.orderDate)) : []),
    [data]
  );

  const counts = useMemo(() => {
    const map = { Semua: allOrders.length };
    Object.values(ORDER_STATUS).forEach((s) => {
      map[s] = 0;
    });
    allOrders.forEach((o) => {
      const st = getCurrentStatus(o);
      if (st in map) map[st] += 1;
    });
    return map;
  }, [allOrders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allOrders.filter((o) => {
      if (filter !== "Semua" && getCurrentStatus(o) !== filter) return false;
      if (!q) return true;
      return (
        o.orderId.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.items.some((it) => it.menuName.toLowerCase().includes(q))
      );
    });
  }, [allOrders, filter, query]);

  const handleAction = async (order, action) => {
    setBusyId(order.orderId);
    setNotice(null);
    try {
      if (action.type === "accept") {
        await orderService.accept(order.orderId, user);
        setNotice({ type: "success", text: `Pesanan ${order.orderId} diterima.` });
      } else {
        await orderService.updateStatus(order.orderId, action.next, user);
        setNotice({
          type: "success",
          text: `Status pesanan ${order.orderId} diubah menjadi "${action.next}".`,
        });
      }
      reload(true);
    } catch (e) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setBusyId(null);
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    const id = cancelTarget.orderId;
    setBusyId(id);
    setNotice(null);
    try {
      await orderService.updateStatus(id, ORDER_STATUS.DIBATALKAN, user);
      setCancelTarget(null);
      setNotice({ type: "success", text: `Pesanan ${id} dibatalkan dan stok dikembalikan.` });
      reload(true);
    } catch (e) {
      setNotice({ type: "error", text: e.message });
      setCancelTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveStatus = async (order) => {
    const chosen = draftStatus[order.orderId] || getCurrentStatus(order);
    if (chosen === ORDER_STATUS.DIBATALKAN) {
      setCancelTarget(order);
      return;
    }
    setBusyId(order.orderId);
    setNotice(null);
    try {
      if (chosen === ORDER_STATUS.DITERIMA) {
        await orderService.accept(order.orderId, user);
        setNotice({ type: "success", text: `Pesanan ${order.orderId} diterima.` });
      } else {
        await orderService.updateStatus(order.orderId, chosen, user);
        setNotice({
          type: "success",
          text: `Status pesanan ${order.orderId} diubah menjadi "${chosen}".`,
        });
      }
      reload(true);
    } catch (e) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkPaid = async (orderId) => {
    setBusyId(orderId);
    setNotice(null);
    try {
      await orderService.markPaid(orderId, "employee");
      setNotice({ type: "success", text: `Pembayaran pesanan ${orderId} ditandai Lunas.` });
      reload(true);
    } catch (e) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 pb-24 lg:pb-8">
      <div className="mx-auto max-w-6xl px-4 py-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Daftar & Kelola Pesanan</h1>
            <p className="text-sm text-slate-500">
              Pantau seluruh pesanan dan perbarui status pengerjaan secara bertahap.
            </p>
          </div>
          <button
            type="button"
            onClick={() => reload()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-4 w-4" />
            Muat Ulang
          </button>
        </div>

        {notice && (
          <div
            role="status"
            className={`mb-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold ${
              notice.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {notice.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {error && data && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            <WifiOff className="h-4 w-4" />
            Koneksi terputus. Menampilkan data terakhir yang berhasil dimuat.
          </div>
        )}

        {loading && !data && (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-32 animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        )}

        {error && !data && (
          <EmptyState
            icon={WifiOff}
            title="Gagal memuat daftar pesanan"
            message={error.message}
            action={
              <button
                type="button"
                onClick={() => reload()}
                className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <RefreshCw className="h-4 w-4" />
                Coba Lagi
              </button>
            }
          />
        )}

        {data && (
          <>
            <div className="mb-4 space-y-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari nomor pesanan, nama customer, atau menu..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {FILTER_TABS.map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilter(tab)}
                    className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      filter === tab
                        ? "bg-emerald-600 text-white"
                        : "bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <span>{tab}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        filter === tab ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {counts[tab] ?? 0}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                icon={ClipboardList}
                title="Tidak ada pesanan ditemukan"
                message="Coba ubah filter status atau kata kunci pencarian."
              />
            ) : (
              <ul className="space-y-4">
                {filtered.map((o) => {
                  const st = getCurrentStatus(o);
                  const action = NEXT_ACTION[st];
                  const canCancel =
                    st !== ORDER_STATUS.SELESAI &&
                    st !== ORDER_STATUS.DIBATALKAN &&
                    st !== ORDER_STATUS.DIKIRIM;
                  const isOpen = !!expanded[o.orderId];
                  const isBusy = busyId === o.orderId;
                  const ActionIcon = action?.icon;
                  // Pesanan hanya boleh selesai setelah pembayarannya lunas (juga dicek di backend).
                  const unpaid = o.payment.status !== PAYMENT_STATUS.LUNAS;
                  const blockedByPayment = unpaid && action?.next === ORDER_STATUS.SELESAI;

                  return (
                    <li
                      key={o.orderId}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-extrabold text-slate-900">
                              {o.orderId}
                            </h2>
                            <StatusBadge status={st} />
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
                            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                              <User className="h-3.5 w-3.5" />
                              {o.customerName}
                            </span>
                            <span>{formatDateTime(o.orderDate)}</span>
                          </p>
                        </div>
                        <p className="text-base font-extrabold text-emerald-700">
                          {formatRupiah(o.totalPrice)}
                        </p>
                      </div>

                      <p className="mt-2 text-sm text-slate-600">
                        {o.items.map((it) => `${it.menuName} ×${it.quantity}`).join(", ")}
                      </p>

                      {isOpen && (
                        <div className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                          <ul className="divide-y divide-slate-200">
                            {o.items.map((it) => (
                              <li key={it.itemId} className="flex justify-between py-1.5">
                                <span>
                                  {it.menuName} × {it.quantity}
                                </span>
                                <span className="font-semibold text-slate-900">
                                  {formatRupiah(it.subTotal)}
                                </span>
                              </li>
                            ))}
                          </ul>

                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="flex items-start gap-2 rounded-lg bg-white p-3 ring-1 ring-slate-200">
                              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                              <div>
                                <p className="text-[11px] font-bold uppercase text-slate-500">
                                  Alamat
                                </p>
                                <p className="text-slate-800">{o.deliveryAddress}</p>
                              </div>
                            </div>
                            <div className="flex items-start gap-2 rounded-lg bg-white p-3 ring-1 ring-slate-200">
                              <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                              <div>
                                <p className="text-[11px] font-bold uppercase text-slate-500">
                                  Pembayaran
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-slate-800">{paymentMethodLabel(o.payment.method)}</span>
                                  <PaymentStatusBadge status={o.payment.status} />
                                  {st !== ORDER_STATUS.DIBATALKAN &&
                                    o.payment.status === PAYMENT_STATUS.BELUM_BAYAR && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleMarkPaid(o.orderId)}
                                        className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-200"
                                      >
                                        Tandai Lunas
                                      </button>
                                    )}
                                </div>
                              </div>
                            </div>
                          </div>

                          <div>
                            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                              Riwayat Status
                            </p>
                            <ol className="relative space-y-3 border-l-2 border-slate-300 pl-4">
                              {[...o.statusHistory].reverse().map((h, i) => (
                                <li key={h.statusId} className="relative">
                                  <span
                                    className={`absolute -left-[1.32rem] top-1 h-2.5 w-2.5 rounded-full border-2 border-white ${
                                      i === 0 ? "bg-emerald-600 ring-2 ring-emerald-200" : "bg-slate-400"
                                    }`}
                                  />
                                  <p className="text-xs font-bold text-slate-800">{h.status}</p>
                                  <p className="text-[11px] text-slate-500">
                                    {formatDateTime(h.updatedAt)} · oleh {h.updatedBy}
                                  </p>
                                </li>
                              ))}
                            </ol>
                          </div>
                        </div>
                      )}

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpanded((prev) => ({ ...prev, [o.orderId]: !prev[o.orderId] }))
                          }
                          className="flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800"
                        >
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                          {isOpen ? "Sembunyikan detail" : "Lihat detail & riwayat"}
                        </button>

                        <div className="flex flex-wrap items-center gap-2">
                          <PaymentStatusBadge status={o.payment.status} />
                          {st !== ORDER_STATUS.DIBATALKAN &&
                            o.payment.status === PAYMENT_STATUS.BELUM_BAYAR && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleMarkPaid(o.orderId)}
                                className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                              >
                                Tandai Lunas
                              </button>
                            )}
                          <select
                            aria-label={`Status ${o.orderId}`}
                            value={draftStatus[o.orderId] || st}
                            onChange={(e) =>
                              setDraftStatus((prev) => ({
                                ...prev,
                                [o.orderId]: e.target.value,
                              }))
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-600 focus:outline-none"
                          >
                            <option value={ORDER_STATUS.DIPROSES}>Diproses</option>
                            <option value={ORDER_STATUS.DIKIRIM}>Dikirim</option>
                            <option value={ORDER_STATUS.SELESAI} disabled={unpaid}>
                              {unpaid ? "Selesai (belum lunas)" : "Selesai"}
                            </option>
                            <option value={ORDER_STATUS.DIBATALKAN}>Dibatalkan</option>
                          </select>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSaveStatus(o)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                          >
                            Simpan Perubahan
                          </button>
                          {canCancel && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setCancelTarget(o)}
                              className="flex items-center gap-1.5 rounded-lg border border-red-300 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60"
                            >
                              <XCircle className="h-4 w-4" />
                              Batalkan
                            </button>
                          )}
                          {action && (
                            <button
                              type="button"
                              disabled={isBusy || blockedByPayment}
                              title={blockedByPayment ? "Tandai pembayaran lunas dulu" : undefined}
                              onClick={() => handleAction(o, action)}
                              className={`flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white transition disabled:opacity-60 ${action.color}`}
                            >
                              {isBusy ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <ActionIcon className="h-4 w-4" />
                              )}
                              {action.label}
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>

      <Modal
        open={!!cancelTarget}
        onClose={() => !busyId && setCancelTarget(null)}
        title="Konfirmasi Pembatalan Pesanan"
        maxWidth="max-w-md"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={!!busyId}
              onClick={() => setCancelTarget(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
            >
              Kembali
            </button>
            <button
              type="button"
              disabled={!!busyId}
              onClick={confirmCancel}
              className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {busyId && <Loader2 className="h-4 w-4 animate-spin" />}
              Ya, Batalkan
            </button>
          </div>
        }
      >
        {cancelTarget && (
          <p className="text-sm text-slate-600">
            Batalkan pesanan <b className="text-slate-900">{cancelTarget.orderId}</b> milik{" "}
            <b className="text-slate-900">{cancelTarget.customerName}</b>? Stok menu dan bahan baku
            terkait akan dikembalikan otomatis.
            {cancelTarget.payment.status === PAYMENT_STATUS.LUNAS &&
              " Pesanan ini sudah lunas, sehingga pembayarannya akan ditandai Dana Dikembalikan."}
          </p>
        )}
      </Modal>
    </div>
  );
}
