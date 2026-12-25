// src/services/api.js
import { STORAGE_KEYS } from "../models/constants";
import { ApiError } from "./network";
import { readJSON, removeKey } from "./storage";

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

// Default: terhubung ke backend Flask.
// Set VITE_USE_MOCK=true di file .env hanya untuk mencoba tampilan tanpa backend (data di localStorage).
export const USE_MOCK = String(import.meta.env.VITE_USE_MOCK ?? "false").toLowerCase() === "true";

export function emitRefresh(key = "*") {
  window.dispatchEvent(new CustomEvent("wk99:storage", { detail: { key } }));
}

export async function apiRequest(path, options = {}) {
  const { method = "GET", body, headers = {} } = options;
  const token = readJSON(STORAGE_KEYS.session, null)?.token;

  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      "Koneksi terputus. Server tidak dapat dihubungi.",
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

  // Token ditolak server: hapus sesi supaya pengguna diarahkan ke halaman login.
  if (res.status === 401 && token && readJSON(STORAGE_KEYS.session, null)?.token === token) {
    removeKey(STORAGE_KEYS.session);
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
