// src/pages/employee/IncomingOrdersPage.jsx
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Inbox,
  Loader2,
  MapPin,
  RefreshCw,
  User,
  Wallet,
  WifiOff,
  XCircle,
} from "lucide-react";
import { orderService } from "../../services/orderService";
import { ORDER_STATUS, PAYMENT_STATUS, STORAGE_KEYS, paymentMethodLabel } from "../../models/constants";
import { useAsync } from "../../hooks/useAsync";
import { useAuth } from "../../hooks/useAuth";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import PaymentStatusBadge from "../../components/PaymentStatusBadge";
import StatusBadge from "../../components/StatusBadge";
import { formatDateTime, formatRupiah } from "../../utils/format";

export default function IncomingOrdersPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(
    () => orderService.getIncoming(),
    [],
    { refreshOn: [STORAGE_KEYS.orders] }
  );
  useLiveRefresh(reload, 4000);

  const [busyId, setBusyId] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const list = data
    ? [...data].sort((a, b) => a.orderDate.localeCompare(b.orderDate))
    : [];

  const handleAccept = async (orderId) => {
    setBusyId(orderId);
    setNotice(null);
    try {
      await orderService.accept(orderId, user);
      setNotice({ type: "success", text: `Pesanan ${orderId} diterima & dipindahkan ke antrian proses.` });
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

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    const orderId = cancelTarget.orderId;
    setBusyId(orderId);
    setNotice(null);
    try {
      await orderService.updateStatus(orderId, ORDER_STATUS.DIBATALKAN, user);
      setCancelTarget(null);
      setNotice({ type: "success", text: `Pesanan ${orderId} dibatalkan dan stok dikembalikan.` });
      reload(true);
    } catch (e) {
      setNotice({ type: "error", text: e.message });
      setCancelTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 pb-24 lg:pb-8">
      <div className="mx-auto max-w-5xl px-4 py-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Pesanan Masuk</h1>
            <p className="flex items-center gap-1.5 text-sm text-slate-500">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              Antrian FIFO — pesanan terlama ditampilkan di paling atas.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => reload()}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              <RefreshCw className="h-4 w-4" />
              Muat Ulang
            </button>
            <Link
              to="/pegawai/pesanan"
              className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <ClipboardList className="h-4 w-4" />
              Semua Pesanan
            </Link>
          </div>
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
          <div className="space-y-4">
            {[0, 1].map((i) => (
              <div key={i} className="h-44 animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        )}

        {error && !data && (
          <EmptyState
            icon={WifiOff}
            title="Gagal memuat pesanan masuk"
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

        {data && list.length === 0 && (
          <EmptyState
            icon={Inbox}
            title="Belum ada pesanan baru"
            message="Semua pesanan yang masuk sudah dikonfirmasi. Pesanan baru akan tampil otomatis."
            action={
              <Link
                to="/pegawai/pesanan"
                className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
              >
                Lihat Daftar Pesanan
              </Link>
            }
          />
        )}

        {data && list.length > 0 && (
          <ul className="space-y-4">
            {list.map((o, idx) => {
              const isBusy = busyId === o.orderId;
              return (
                <li
                  key={o.orderId}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">
                          #{idx + 1}
                        </span>
                        <h2 className="text-lg font-extrabold text-slate-900">{o.orderId}</h2>
                        <StatusBadge status={ORDER_STATUS.MENUNGGU} />
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                          <User className="h-3.5 w-3.5" />
                          {o.customerName}
                        </span>
                        <span>{formatDateTime(o.orderDate)}</span>
                      </p>
                    </div>
                    <p className="text-lg font-extrabold text-emerald-700">
                      {formatRupiah(o.totalPrice)}
                    </p>
                  </div>

                  <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70">
                    {o.items.map((it) => (
                      <li
                        key={it.itemId}
                        className="flex items-start justify-between px-4 py-2 text-sm"
                      >
                        <div>
                          <span className="text-slate-800">
                            {it.menuName}{" "}
                            <span className="font-semibold text-slate-500">× {it.quantity}</span>
                          </span>
                          {it.note && (
                            <p className="text-xs italic text-slate-500">Catatan: {it.note}</p>
                          )}
                        </div>
                        <span className="font-semibold text-slate-900">
                          {formatRupiah(it.subTotal)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-sm">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <div>
                        <p className="text-xs font-semibold uppercase text-slate-500">Alamat</p>
                        <p className="text-slate-800">{o.deliveryAddress}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-sm">
                      <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <div>
                        <p className="text-xs font-semibold uppercase text-slate-500">Pembayaran</p>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-800">{paymentMethodLabel(o.payment.method)}</span>
                          <PaymentStatusBadge status={o.payment.status} />
                          {o.payment.status === "Belum Dibayar" && (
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

                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setCancelTarget(o)}
                      className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-4 py-2.5 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-60"
                    >
                      <XCircle className="h-4 w-4" />
                      Tolak / Batalkan
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAccept(o.orderId)}
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {isBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      Terima Pesanan
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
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
            Apakah kamu yakin ingin membatalkan pesanan{" "}
            <b className="text-slate-900">{cancelTarget.orderId}</b> milik{" "}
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
