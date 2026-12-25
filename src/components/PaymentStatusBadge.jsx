// src/components/PaymentStatusBadge.jsx
import { PAYMENT_STATUS } from "../models/constants";

const STYLES = {
  [PAYMENT_STATUS.LUNAS]: "bg-emerald-100 text-emerald-800 ring-emerald-200",
  [PAYMENT_STATUS.BELUM_BAYAR]: "bg-amber-100 text-amber-800 ring-amber-200",
  [PAYMENT_STATUS.DIBATALKAN]: "bg-red-100 text-red-700 ring-red-200",
  [PAYMENT_STATUS.DIKEMBALIKAN]: "bg-sky-100 text-sky-800 ring-sky-200",
};

export default function PaymentStatusBadge({ status, className = "" }) {
  const label = status || PAYMENT_STATUS.BELUM_BAYAR;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        STYLES[label] || "bg-stone-100 text-stone-700 ring-stone-200"
      } ${className}`}
    >
      {label}
    </span>
  );
}
