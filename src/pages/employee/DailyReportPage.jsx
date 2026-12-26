// src/pages/employee/DailyReportPage.jsx
import { useEffect, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Printer,
  ReceiptText,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import EmptyState from "../../components/EmptyState";
import PaymentStatusBadge from "../../components/PaymentStatusBadge";
import StatusBadge from "../../components/StatusBadge";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { paymentMethodLabel } from "../../models/constants";
import { reportService } from "../../services/reportService";
import {
  addDays,
  formatDateTime,
  formatLongDate,
  formatRupiah,
  formatWibTime,
  toWibDate,
} from "../../utils/format";

const button =
  "flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50";
const card = "report-block rounded-2xl border border-slate-200 bg-white shadow-sm";

function Stat({ label, value, hint }) {
  return (
    <div className={`${card} p-4`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-extrabold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

function ReportBody({ report }) {
  const { summary: s, paymentMethods, topMenus, transactions } = report;
  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4">
        <Stat
          label="Pendapatan"
          value={formatRupiah(s.revenue)}
          hint={`Dari ${s.paidOrders} pesanan selesai dan lunas`}
        />
        <Stat
          label="Total Pesanan"
          value={s.totalOrders}
          hint={`${s.activeOrders} masih berjalan`}
        />
        <Stat
          label="Selesai / Dibatalkan"
          value={`${s.completedOrders} / ${s.cancelledOrders}`}
          hint="Status pesanan saat ini"
        />
        <Stat
          label="Dana Dikembalikan"
          value={formatRupiah(s.refundedAmount)}
          hint={`${s.refundedOrders} pesanan, tidak termasuk pendapatan`}
        />
      </section>

      <div className="grid gap-5 md:grid-cols-2 print:grid-cols-2">
        <section className={`${card} p-5`}>
          <h2 className="mb-3 font-bold text-slate-900">Rincian Pendapatan</h2>
          <dl className="space-y-2 text-sm">
            {paymentMethods.map((p) => (
              <div key={p.method} className="flex justify-between gap-3">
                <dt className="text-slate-600">
                  {paymentMethodLabel(p.method)} ({p.orders} pesanan)
                </dt>
                <dd className="font-semibold text-slate-900">{formatRupiah(p.revenue)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 font-extrabold text-slate-900">
              <dt>Total</dt>
              <dd>{formatRupiah(s.revenue)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-slate-500">
            Terdiri dari penjualan menu {formatRupiah(s.menuRevenue)} dan ongkir{" "}
            {formatRupiah(s.deliveryRevenue)}.
          </p>
        </section>

        <section className={`${card} p-5`}>
          <h2 className="mb-3 font-bold text-slate-900">Menu Terlaris</h2>
          {topMenus.length === 0 ? (
            <p className="text-sm text-slate-500">Belum ada penjualan yang selesai dan lunas.</p>
          ) : (
            <ol className="space-y-2 text-sm">
              {topMenus.map((m, i) => (
                <li key={m.name} className="flex justify-between gap-3">
                  <span className="text-slate-600">
                    {i + 1}. {m.name} ({m.quantity} porsi)
                  </span>
                  <span className="font-semibold text-slate-900">{formatRupiah(m.revenue)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <section className={`${card} report-table overflow-hidden`}>
        <h2 className="px-5 py-4 font-bold text-slate-900">
          Daftar Transaksi ({transactions.length})
        </h2>
        <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[44rem] text-left text-sm print:min-w-0 print:text-xs">
            <thead className="bg-slate-100 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-4 py-2">Jam</th>
                <th className="px-4 py-2">No.</th>
                <th className="px-4 py-2">Customer</th>
                <th className="px-4 py-2">Pesanan</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Pembayaran</th>
                <th className="px-4 py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {transactions.map((t) => (
                <tr key={t.orderId} className="align-top">
                  <td className="whitespace-nowrap px-4 py-2.5">{formatWibTime(t.orderDate)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-bold">{t.orderId}</td>
                  <td className="px-4 py-2.5">{t.customerName}</td>
                  <td className="px-4 py-2.5">
                    {t.items.map((i) => `${i.name} ×${i.quantity}`).join(", ")}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="mr-2">{paymentMethodLabel(t.paymentMethod)}</span>
                    <PaymentStatusBadge status={t.paymentStatus} />
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-2.5 text-right font-semibold ${
                      t.counted ? "text-slate-900" : "text-slate-400"
                    }`}
                  >
                    {formatRupiah(t.totalPrice)}
                    {!t.counted && "*"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {transactions.some((t) => !t.counted) && (
          <p className="border-t border-slate-200 px-5 py-3 text-xs text-slate-500">
            * Tidak dihitung sebagai pendapatan karena belum selesai, belum lunas, atau dibatalkan.
          </p>
        )}
      </section>
    </div>
  );
}

export default function DailyReportPage() {
  const today = toWibDate();
  const [date, setDate] = useState(today);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  useLiveRefresh(() => setRefreshKey((k) => k + 1), 15000);

  useEffect(() => {
    if (!date) return undefined;
    // Abaikan jawaban lama kalau tanggal sudah diganti sebelum jawabannya datang.
    let active = true;
    reportService
      .getDaily(date)
      .then(({ data }) => {
        if (!active) return;
        setReport(data);
        setError(null);
      })
      .catch((e) => active && setError(e));
    return () => {
      active = false;
    };
  }, [date, refreshKey]);

  // Judul dokumen menjadi nama file bawaan saat disimpan sebagai PDF.
  useEffect(() => {
    if (!date) return undefined;
    const previous = document.title;
    document.title = `Laporan Warkop99 ${date}`;
    return () => {
      document.title = previous;
    };
  }, [date]);

  const current = date && report?.date === date ? report : null;
  const changeDate = (value) => {
    setDate(value);
    setError(null);
  };

  return (
    <div className="report-page min-h-[calc(100vh-4rem)] bg-slate-50 pb-24 lg:pb-8">
      <div className="mx-auto max-w-6xl px-4 py-6 print:max-w-none print:p-0">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              <span className="hidden print:inline">Warkop99 — </span>Laporan Transaksi Harian
            </h1>
            <p className="text-sm text-slate-500">
              {date ? `${formatLongDate(date)} (WIB)` : "Pilih tanggal laporan"}
            </p>
            <p className="hidden text-xs text-slate-500 print:block">
              Dicetak {formatDateTime(new Date())}
            </p>
          </div>
          <button
            type="button"
            disabled={!current}
            onClick={() => window.print()}
            className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 print:hidden"
          >
            <Printer className="h-4 w-4" />
            Cetak / Simpan PDF
          </button>
        </div>

        <div className="mb-5 flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            aria-label="Hari sebelumnya"
            disabled={!date}
            onClick={() => changeDate(addDays(date, -1))}
            className={button}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <input
            type="date"
            aria-label="Tanggal laporan"
            value={date}
            max={today}
            onChange={(e) => changeDate(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
          />
          <button
            type="button"
            aria-label="Hari berikutnya"
            disabled={!date || date >= today}
            onClick={() => changeDate(addDays(date, 1))}
            className={button}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
          <button
            type="button"
            disabled={date === today}
            onClick={() => changeDate(today)}
            className={button}
          >
            Hari Ini
          </button>
          <button
            type="button"
            disabled={!date}
            onClick={() => setRefreshKey((k) => k + 1)}
            className={button}
          >
            <RefreshCw className="h-4 w-4" />
            Muat Ulang
          </button>
        </div>

        {error && current && (
          <p
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
          >
            {error.message} Menampilkan data terakhir yang berhasil dimuat.
          </p>
        )}

        {!date ? (
          <EmptyState
            icon={CalendarDays}
            title="Tanggal belum dipilih"
            message="Pilih tanggal di atas untuk melihat laporan transaksi."
          />
        ) : error && !current ? (
          <EmptyState icon={WifiOff} title="Gagal memuat laporan" message={error.message} />
        ) : !current ? (
          <div className="flex justify-center py-16" role="status" aria-label="Memuat laporan">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
          </div>
        ) : current.transactions.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title="Tidak ada transaksi"
            message={`Belum ada pesanan pada ${formatLongDate(date)}. Pendapatan ${formatRupiah(0)}.`}
          />
        ) : (
          <ReportBody report={current} />
        )}
      </div>
    </div>
  );
}
