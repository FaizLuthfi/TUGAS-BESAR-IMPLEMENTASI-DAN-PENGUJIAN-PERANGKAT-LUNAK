// src/components/QrPaymentModal.jsx
import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { AlertTriangle, CheckCircle2, Clock, Info, Loader2, RefreshCw } from "lucide-react";
import Modal from "./Modal";
import { orderService } from "../services/orderService";
import { formatRupiah } from "../utils/format";

const COUNTDOWN_SECONDS = 10 * 60; // 10 menit

function formatTimer(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function QrPaymentModal({ open, onClose, order, onPaid }) {
  const [secondsLeft, setSecondsLeft] = useState(COUNTDOWN_SECONDS);
  const [nonce, setNonce] = useState(1);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !order) return;
    setSecondsLeft(COUNTDOWN_SECONDS);
    setNonce((n) => n + 1);
    setError("");
  }, [open, order?.orderId]);

  useEffect(() => {
    if (!open || secondsLeft <= 0) return undefined;
    const id = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [open, secondsLeft]);

  if (!order) return null;

  const expired = secondsLeft <= 0;
  const payload = `SIMULASI-WARKOP99|${order.orderId}|${order.totalPrice}|${nonce}`;

  const regenerate = () => {
    setNonce((n) => n + 1);
    setSecondsLeft(COUNTDOWN_SECONDS);
    setError("");
  };

  const handleConfirmPaid = async () => {
    setError("");
    setPaying(true);
    try {
      const res = await orderService.markPaid(order.orderId, "customer");
      onPaid?.(res.data);
    } catch (e) {
      setError(e.message || "Gagal mengonfirmasi pembayaran.");
    } finally {
      setPaying(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !paying && onClose?.()}
      title="Simulasi QRIS"
      maxWidth="max-w-md"
      footer={
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={paying}
            onClick={onClose}
            className="rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-60"
          >
            Bayar Nanti
          </button>
          {expired ? (
            <button
              type="button"
              onClick={regenerate}
              className="flex items-center justify-center gap-2 rounded-lg bg-amber-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-800"
            >
              <RefreshCw className="h-4 w-4" />
              Buat Ulang QR
            </button>
          ) : (
            <button
              type="button"
              disabled={paying}
              onClick={handleConfirmPaid}
              className="flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {paying ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Saya Sudah Bayar (Simulasi)
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-4 text-center">
        <div
          role="note"
          className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-left text-sm text-sky-900"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <b>Ini hanya simulasi.</b> Kode QR tidak bisa dipakai untuk membayar dan tidak ada uang
            yang ditransfer. Tekan &quot;Saya Sudah Bayar (Simulasi)&quot; untuk menandai pesanan lunas.
          </span>
        </div>

        <div className="rounded-xl bg-stone-50 p-3 text-sm">
          <p className="text-xs text-stone-500">ID Pesanan</p>
          <p className="font-extrabold text-stone-900">{order.orderId}</p>
          <p className="mt-2 text-xs text-stone-500">Total Pembayaran</p>
          <p className="text-xl font-extrabold text-amber-800">
            {formatRupiah(order.totalPrice)}
          </p>
        </div>

        <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-stone-300 bg-white p-6">
          {expired ? (
            <div className="py-8">
              <AlertTriangle className="mx-auto h-12 w-12 text-red-500" />
              <p className="mt-3 text-base font-bold text-red-600">Waktu pembayaran habis</p>
              <p className="mt-1 text-xs text-stone-500">
                Silakan buat ulang kode QR untuk melanjutkan simulasi pembayaran.
              </p>
            </div>
          ) : (
            <>
              <QRCodeSVG value={payload} size={192} includeMargin level="M" />
              <p className="mt-3 break-all font-mono text-[10px] text-stone-400">{payload}</p>
            </>
          )}
        </div>

        {!expired && (
          <div className="flex items-center justify-center gap-2 text-sm font-semibold text-stone-700">
            <Clock className="h-4 w-4 text-amber-700" />
            <span>Berlaku selama</span>
            <span className="rounded-md bg-amber-100 px-2 py-0.5 font-mono font-extrabold text-amber-900">
              {formatTimer(secondsLeft)}
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-left text-sm text-red-700"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
