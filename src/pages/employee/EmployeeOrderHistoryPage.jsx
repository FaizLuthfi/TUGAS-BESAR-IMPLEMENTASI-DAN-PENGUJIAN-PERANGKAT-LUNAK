// src/pages/employee/EmployeeOrderHistoryPage.jsx
import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  History,
  Loader2,
  RefreshCw,
  Search,
  User,
  WifiOff,
} from "lucide-react";
import { orderService } from "../../services/orderService";
import { ORDER_STATUS, PAYMENT_STATUS, STORAGE_KEYS, paymentMethodLabel } from "../../models/constants";
import { getCurrentStatus } from "../../models/Order";
import { useAsync } from "../../hooks/useAsync";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import EmptyState from "../../components/EmptyState";
import PaymentStatusBadge from "../../components/PaymentStatusBadge";
import StatusBadge from "../../components/StatusBadge";
import { formatDateTime, formatRupiah } from "../../utils/format";

const FILTERS = ["Semua", ORDER_STATUS.SELESAI, ORDER_STATUS.DIBATALKAN];

export default function EmployeeOrderHistoryPage() {
  const { data, loading, error, reload } = useAsync(() => orderService.getAll(), [], {
    refreshOn: [STORAGE_KEYS.orders],
  });
  useLiveRefresh(reload, 6000);

  const [filter, setFilter] = useState("Semua");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  const historyOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data || [])
      .filter((o) =>
        [ORDER_STATUS.SELESAI, ORDER_STATUS.DIBATALKAN].includes(getCurrentStatus(o))
      )
      .filter((o) => (filter === "Semua" ? true : getCurrentStatus(o) === filter))
      .filter((o) => {
        if (!q) return true;
        return (
          String(o.orderId).toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.items.some((it) => it.menuName.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  }, [data, filter, query]);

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
      <div className="mx-auto max-w-5xl px-4 py-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Riwayat Pesanan</h1>
            <p className="text-sm text-slate-500">
              Daftar seluruh pesanan yang telah selesai atau dibatalkan.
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

        <div className="mb-4 space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nomor pesanan, customer, atau menu..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  filter === f
                    ? "bg-emerald-600 text-white"
                    : "bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {loading && !data && (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        )}

        {error && !data && (
          <EmptyState
            icon={WifiOff}
            title="Gagal memuat riwayat pesanan"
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

        {data && historyOrders.length === 0 && (
          <EmptyState
            icon={History}
            title="Belum ada riwayat pesanan"
            message="Pesanan yang sudah selesai atau dibatalkan akan tercatat di sini."
          />
        )}

        {data && historyOrders.length > 0 && (
          <ul className="space-y-3">
            {historyOrders.map((o) => {
              const st = getCurrentStatus(o);
              const unpaid =
                st === ORDER_STATUS.SELESAI &&
                o.payment.status === PAYMENT_STATUS.BELUM_BAYAR;
              return (
                <li
                  key={o.orderId}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-extrabold text-slate-900">{o.orderId}</h2>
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

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="font-semibold">{paymentMethodLabel(o.payment.method)}</span>
                      <PaymentStatusBadge status={o.payment.status} />
                    </div>
                    {unpaid && (
                      <button
                        type="button"
                        disabled={busyId === o.orderId}
                        onClick={() => handleMarkPaid(o.orderId)}
                        className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {busyId === o.orderId ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        Tandai Lunas
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
