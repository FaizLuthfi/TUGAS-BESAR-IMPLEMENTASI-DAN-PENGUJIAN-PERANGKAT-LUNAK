// src/pages/employee/EmployeeDashboardPage.jsx
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Inbox,
  Loader2,
  PackagePlus,
  RefreshCw,
  Star,
  TrendingUp,
  UtensilsCrossed,
  Wallet,
  WifiOff,
} from "lucide-react";
import { orderService } from "../../services/orderService";
import { menuService } from "../../services/menuService";
import { materialService } from "../../services/materialService";
import { feedbackService } from "../../services/feedbackService";
import {
  ACTIVE_STATUSES,
  LOW_STOCK_THRESHOLD,
  ORDER_STATUS,
  PAYMENT_STATUS,
  STORAGE_KEYS,
  paymentMethodLabel,
} from "../../models/constants";
import { getCurrentStatus } from "../../models/Order";
import { useAsync } from "../../hooks/useAsync";
import { useAuth } from "../../hooks/useAuth";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import EmptyState from "../../components/EmptyState";
import StatusBadge from "../../components/StatusBadge";
import { formatDateTime, formatRupiah } from "../../utils/format";

function Stars({ value }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`Rating ${value} dari 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`h-3.5 w-3.5 ${
            n <= value ? "fill-amber-400 text-amber-400" : "text-stone-300"
          }`}
        />
      ))}
    </span>
  );
}

function StatCard({ label, value, hint, icon: Icon, accent, to }) {
  const card = (
    <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">{value}</p>
        </div>
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${accent}`}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
      {hint && <p className="mt-3 text-xs text-slate-500">{hint}</p>}
    </div>
  );
  return to ? <Link to={to}>{card}</Link> : card;
}

export default function EmployeeDashboardPage() {
  const { user } = useAuth();

  const orders = useAsync(() => orderService.getAll(), [], {
    refreshOn: [STORAGE_KEYS.orders],
  });
  const menus = useAsync(() => menuService.getAll(), [], {
    refreshOn: [STORAGE_KEYS.menus],
  });
  const materials = useAsync(() => materialService.getAll(), [], {
    refreshOn: [STORAGE_KEYS.materials],
  });
  const feedback = useAsync(() => feedbackService.getSummary(), [], {
    refreshOn: [STORAGE_KEYS.feedbacks],
  });

  useLiveRefresh(orders.reload, 5000);
  useLiveRefresh(menus.reload, 10000);
  useLiveRefresh(materials.reload, 10000);
  useLiveRefresh(feedback.reload, 12000);

  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  const stats = useMemo(() => {
    const allOrders = orders.data || [];
    const incoming = allOrders
      .filter((o) => getCurrentStatus(o) === ORDER_STATUS.MENUNGGU)
      .sort((a, b) => a.orderDate.localeCompare(b.orderDate));
    const active = allOrders.filter(
      (o) =>
        ACTIVE_STATUSES.includes(getCurrentStatus(o)) &&
        getCurrentStatus(o) !== ORDER_STATUS.MENUNGGU
    );
    const completed = allOrders.filter((o) => getCurrentStatus(o) === ORDER_STATUS.SELESAI);
    const paid = completed.filter((o) => o.payment.status === PAYMENT_STATUS.LUNAS);
    const revenue = paid.reduce((sum, o) => sum + Number(o.totalPrice || 0), 0);
    const lowMenus = (menus.data || []).filter((m) => m.stock <= LOW_STOCK_THRESHOLD);
    const lowMaterials = (materials.data || []).filter((m) => m.quantity <= LOW_STOCK_THRESHOLD);
    return { incoming, active, paid, revenue, lowMenus, lowMaterials };
  }, [orders.data, menus.data, materials.data]);

  const handleAccept = async (orderId) => {
    setBusyId(orderId);
    setNotice(null);
    try {
      await orderService.accept(orderId, user);
      setNotice({ type: "success", text: `Pesanan ${orderId} berhasil diterima.` });
      orders.reload(true);
    } catch (e) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setBusyId(null);
    }
  };

  const retryAll = () => {
    orders.reload();
    menus.reload();
    materials.reload();
    feedback.reload();
  };

  const initialLoading = orders.loading && !orders.data;
  const fatalError = orders.error && !orders.data;
  const offlineWithData =
    (orders.error && orders.data) ||
    (menus.error && menus.data) ||
    (materials.error && materials.data) ||
    (feedback.error && feedback.data);

  const fbSummary = feedback.data || { total: 0, average: 0, distribution: [], latest: [] };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 pb-24 lg:pb-8">
      <div className="mx-auto max-w-6xl px-4 py-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
              Panel Staff · {user?.name || user?.username}
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900">DASHBOARD PEGAWAI</h1>
            <p className="text-sm text-slate-500">
              Ringkasan pesanan masuk, stok menipis, menu, dan ulasan pelanggan Warkop99.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/pegawai/stok"
              className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Boxes className="h-4 w-4" />
              Kelola Stok
            </Link>
            <Link
              to="/pegawai/menu"
              className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
            >
              <PackagePlus className="h-4 w-4" />
              Edit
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
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">Daftar Menu Warkop99</h2>
                  <p className="text-xs text-slate-500">Klik Edit untuk menambah atau menghapus menu.</p>
                </div>
                <Link
                  to="/pegawai/menu"
                  className="rounded-lg border border-emerald-600 px-3.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                >
                  Edit
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {(menus.data || []).map((m) => (
                  <div
                    key={m.menuId}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-amber-100 text-xl">
                      {m.imageUrl ? (
                        <img src={m.imageUrl} alt={m.name} className="h-full w-full object-cover" />
                      ) : (
                        m.emoji
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">{m.name}</p>
                      <p className="text-xs font-semibold text-emerald-700">
                        {formatRupiah(m.price)}
                      </p>
                      <p className={`text-[11px] font-semibold ${m.stock <= 0 ? "text-red-600" : "text-slate-500"}`}>
                        {m.stock <= 0 ? "Habis" : `Stok: ${m.stock}`}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {offlineWithData && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            <WifiOff className="h-4 w-4" />
            Koneksi terputus. Menampilkan data terakhir yang berhasil dimuat.
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">Daftar Menu Warkop99</h2>
                  <p className="text-xs text-slate-500">Klik Edit untuk menambah atau menghapus menu.</p>
                </div>
                <Link
                  to="/pegawai/menu"
                  className="rounded-lg border border-emerald-600 px-3.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                >
                  Edit
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {(menus.data || []).map((m) => (
                  <div
                    key={m.menuId}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-amber-100 text-xl">
                      {m.imageUrl ? (
                        <img src={m.imageUrl} alt={m.name} className="h-full w-full object-cover" />
                      ) : (
                        m.emoji
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">{m.name}</p>
                      <p className="text-xs font-semibold text-emerald-700">
                        {formatRupiah(m.price)}
                      </p>
                      <p className={`text-[11px] font-semibold ${m.stock <= 0 ? "text-red-600" : "text-slate-500"}`}>
                        {m.stock <= 0 ? "Habis" : `Stok: ${m.stock}`}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {initialLoading && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-200" />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-slate-200" />
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">Daftar Menu Warkop99</h2>
                  <p className="text-xs text-slate-500">Klik Edit untuk menambah atau menghapus menu.</p>
                </div>
                <Link
                  to="/pegawai/menu"
                  className="rounded-lg border border-emerald-600 px-3.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                >
                  Edit
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {(menus.data || []).map((m) => (
                  <div
                    key={m.menuId}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-amber-100 text-xl">
                      {m.imageUrl ? (
                        <img src={m.imageUrl} alt={m.name} className="h-full w-full object-cover" />
                      ) : (
                        m.emoji
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">{m.name}</p>
                      <p className="text-xs font-semibold text-emerald-700">
                        {formatRupiah(m.price)}
                      </p>
                      <p className={`text-[11px] font-semibold ${m.stock <= 0 ? "text-red-600" : "text-slate-500"}`}>
                        {m.stock <= 0 ? "Habis" : `Stok: ${m.stock}`}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {fatalError && (
          <EmptyState
            icon={WifiOff}
            title="Gagal memuat dashboard"
            message={orders.error.message}
            action={
              <button
                type="button"
                onClick={retryAll}
                className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <RefreshCw className="h-4 w-4" />
                Coba Lagi
              </button>
            }
          />
        )}

        {!initialLoading && !fatalError && (
          <div className="space-y-6">
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Pesanan Masuk"
                value={stats.incoming.length}
                hint="Menunggu konfirmasi pegawai"
                icon={Inbox}
                accent="bg-yellow-100 text-yellow-700"
                to="/pegawai/pesanan-masuk"
              />
              <StatCard
                label="Sedang Berjalan"
                value={stats.active.length}
                hint="Diterima, diproses, atau dikirim"
                icon={ClipboardList}
                accent="bg-sky-100 text-sky-700"
                to="/pegawai/pesanan"
              />
              <StatCard
                label="Pendapatan Selesai"
                value={formatRupiah(stats.revenue)}
                hint={`Dari ${stats.paid.length} pesanan selesai dan lunas · Lihat laporan harian`}
                icon={Wallet}
                accent="bg-emerald-100 text-emerald-700"
                to="/pegawai/laporan"
              />
              <StatCard
                label="Rata-rata Rating"
                value={fbSummary.total > 0 ? `${fbSummary.average} / 5` : "—"}
                hint={`Berdasarkan ${fbSummary.total} ulasan pelanggan`}
                icon={Star}
                accent="bg-amber-100 text-amber-700"
              />
            </section>

            {(stats.lowMenus.length > 0 || stats.lowMaterials.length > 0) && (
              <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber-900">
                    <AlertTriangle className="h-5 w-5 text-amber-600" />
                    <h2 className="text-base font-bold">Peringatan Stok Menipis</h2>
                  </div>
                  <Link
                    to="/pegawai/stok"
                    className="flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline"
                  >
                    Perbarui stok <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {stats.lowMaterials.length > 0 && (
                    <div className="rounded-xl bg-white/80 p-3 ring-1 ring-amber-200">
                      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                        Bahan Baku (≤ {LOW_STOCK_THRESHOLD})
                      </p>
                      <ul className="space-y-1.5 text-sm">
                        {stats.lowMaterials.map((m) => (
                          <li key={m.id} className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-800">{m.materialName}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                                m.quantity === 0
                                  ? "bg-red-100 text-red-700"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {m.quantity === 0 ? "Habis" : `${m.quantity} ${m.unit}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {stats.lowMenus.length > 0 && (
                    <div className="rounded-xl bg-white/80 p-3 ring-1 ring-amber-200">
                      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                        Menu (≤ {LOW_STOCK_THRESHOLD})
                      </p>
                      <ul className="space-y-1.5 text-sm">
                        {stats.lowMenus.map((m) => (
                          <li key={m.menuId} className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-800">
                              {m.emoji} {m.name}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                                m.stock === 0
                                  ? "bg-red-100 text-red-700"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {m.stock === 0 ? "Habis" : `Sisa ${m.stock}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </section>
            )}

            <div className="grid gap-6 lg:grid-cols-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Antrian Pesanan Masuk
                    </h2>
                    <p className="text-xs text-slate-500">
                      Diurutkan dari yang paling lama menunggu (FIFO)
                    </p>
                  </div>
                  <Link
                    to="/pegawai/pesanan-masuk"
                    className="flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                  >
                    Lihat semua <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {stats.incoming.length === 0 ? (
                  <EmptyState
                    icon={Inbox}
                    title="Belum ada pesanan baru"
                    message="Pesanan customer yang baru dibuat akan langsung muncul di sini."
                  />
                ) : (
                  <ul className="space-y-3">
                    {stats.incoming.slice(0, 5).map((o) => (
                      <li
                        key={o.orderId}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-slate-900">{o.orderId}</span>
                              <StatusBadge status={ORDER_STATUS.MENUNGGU} />
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {o.customerName} · {formatDateTime(o.orderDate)}
                            </p>
                          </div>
                          <span className="text-sm font-extrabold text-emerald-700">
                            {formatRupiah(o.totalPrice)}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-slate-600">
                          {o.items.map((it) => `${it.menuName} ×${it.quantity}`).join(", ")}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-slate-500">
                            {paymentMethodLabel(o.payment.method)} · {o.payment.status}
                          </span>
                          <button
                            type="button"
                            disabled={busyId === o.orderId}
                            onClick={() => handleAccept(o.orderId)}
                            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {busyId === o.orderId ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            Terima Pesanan
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="space-y-6 lg:col-span-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-3 flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-emerald-600" />
                    <h2 className="text-base font-extrabold text-slate-900">Ringkasan Menu</h2>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Total Menu</p>
                      <p className="mt-1 flex items-center gap-1.5 text-lg font-extrabold text-slate-900">
                        <UtensilsCrossed className="h-4 w-4 text-emerald-600" />
                        {(menus.data || []).length}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Bahan Baku</p>
                      <p className="mt-1 flex items-center gap-1.5 text-lg font-extrabold text-slate-900">
                        <Boxes className="h-4 w-4 text-emerald-600" />
                        {(materials.data || []).length}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-slate-900">Ulasan Pelanggan</h2>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {fbSummary.average || 0}
                    </span>
                  </div>

                  {fbSummary.total === 0 ? (
                    <p className="py-4 text-center text-sm text-slate-500">
                      Belum ada ulasan dari pelanggan.
                    </p>
                  ) : (
                    <>
                      <div className="mb-4 space-y-1.5">
                        {fbSummary.distribution.map((row) => {
                          const pct = fbSummary.total
                            ? Math.round((row.count / fbSummary.total) * 100)
                            : 0;
                          return (
                            <div key={row.star} className="flex items-center gap-2 text-xs">
                              <span className="w-8 font-semibold text-slate-600">
                                {row.star} ★
                              </span>
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-amber-400 transition-all"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="w-6 text-right text-slate-500">{row.count}</span>
                            </div>
                          );
                        })}
                      </div>

                      <ul className="space-y-2.5 border-t border-slate-100 pt-3">
                        {fbSummary.latest.slice(0, 4).map((fb) => (
                          <li key={fb.feedbackId} className="rounded-xl bg-slate-50 p-3 text-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {fb.customerName}
                              </span>
                              <Stars value={fb.rating} />
                            </div>
                            <p className="mt-1 text-xs text-slate-600">{fb.message}</p>
                            <p className="mt-1 text-[11px] text-slate-400">
                              {fb.orderId} · {formatDateTime(fb.createdAt)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </section>
            </div>
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">Daftar Menu Warkop99</h2>
                  <p className="text-xs text-slate-500">Klik Edit untuk menambah atau menghapus menu.</p>
                </div>
                <Link
                  to="/pegawai/menu"
                  className="rounded-lg border border-emerald-600 px-3.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                >
                  Edit
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {(menus.data || []).map((m) => (
                  <div
                    key={m.menuId}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-amber-100 text-xl">
                      {m.imageUrl ? (
                        <img src={m.imageUrl} alt={m.name} className="h-full w-full object-cover" />
                      ) : (
                        m.emoji
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">{m.name}</p>
                      <p className="text-xs font-semibold text-emerald-700">
                        {formatRupiah(m.price)}
                      </p>
                      <p className={`text-[11px] font-semibold ${m.stock <= 0 ? "text-red-600" : "text-slate-500"}`}>
                        {m.stock <= 0 ? "Habis" : `Stok: ${m.stock}`}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
