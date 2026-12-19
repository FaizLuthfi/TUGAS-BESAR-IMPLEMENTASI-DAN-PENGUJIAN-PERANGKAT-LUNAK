// src/models/Payment.js
import { PAYMENT_STATUS } from "./constants";

export function createPayment({
  paymentId,
  method,
  status,
  paymentDate = null,
}) {
  // Simulasi: baik QRIS maupun Tunai mulai sebagai "Belum Dibayar"
  const finalStatus = status || PAYMENT_STATUS.BELUM_BAYAR;
  return { paymentId, paymentDate, status: finalStatus, method };
}
