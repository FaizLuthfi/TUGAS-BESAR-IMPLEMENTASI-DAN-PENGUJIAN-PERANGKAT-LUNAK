// src/services/api.js
import { ApiError, isNetworkFailing } from "./network";

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

// Default true -> mode mock localStorage (tanpa backend, langsung jalan dengan `npm run dev`).
// Set VITE_USE_MOCK=false di file .env untuk terhubung ke backend Flask.
export const USE_MOCK = String(import.meta.env.VITE_USE_MOCK ?? "true").toLowerCase() !== "false";

export function emitRefresh(key = "*") {
  window.dispatchEvent(new CustomEvent("wk99:storage", { detail: { key } }));
}

export async function apiRequest(path, options = {}) {
  const { skipNetworkCheck = false, method = "GET", body, headers = {} } = options;

  if (!skipNetworkCheck && isNetworkFailing()) {
    throw new ApiError("Koneksi terputus", 503, "NETWORK_ERROR");
  }

  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      `Koneksi terputus. Backend tidak dapat dihubungi di ${API_BASE_URL}. Jalankan backend Flask, atau set VITE_USE_MOCK=true di .env`,
      503,
      "NETWORK_ERROR"
    );
  }

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok || payload?.status === "error") {
    throw new ApiError(
      payload?.message || `Permintaan gagal (${res.status})`,
      res.status,
      res.status >= 500 ? "SERVER_ERROR" : "API_ERROR"
    );
  }

  return payload ?? {};
}
