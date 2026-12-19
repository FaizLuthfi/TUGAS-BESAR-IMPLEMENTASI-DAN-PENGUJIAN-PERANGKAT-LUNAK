// src/services/authService.js
import { STORAGE_KEYS, ROLES } from "../models/constants";
import { createCustomer } from "../models/RegisteredCustomer";
import { readJSON, writeJSON, removeKey, genId } from "./storage";
import { mockRequest, ApiError } from "./network";
import { USE_MOCK, apiRequest } from "./api";

const DEMO_CREDS = {
  [ROLES.CUSTOMER]: { username: "customer", password: "customer123" },
  [ROLES.EMPLOYEE]: { username: "pegawai", password: "pegawai123" },
};

function normalizeUser(u, fallbackRole = ROLES.CUSTOMER) {
  const role = u.role === "pegawai" || u.role === "employee" ? ROLES.EMPLOYEE : fallbackRole;
  if (role === ROLES.EMPLOYEE) {
    return {
      role,
      user: {
        id: u.user_id,
        userId: u.user_id,
        name: u.nama || u.username,
        username: u.username,
        email: u.email || "",
        phone: u.phone || "",
        jobRole: u.job_role || "Kasir",
        profileUrl: u.profile_url || "",
      },
    };
  }
  return {
    role,
    user: {
      customerId: u.user_id,
      userId: u.user_id,
      name: u.nama || u.username,
      username: u.username,
      email: u.email || "",
      phone: u.phone || "",
      profileUrl: u.profile_url || "",
    },
  };
}

export const authService = {
  async login({ username, password, role }) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (!username?.trim() || !password?.trim())
          throw new ApiError("Username dan password wajib diisi", 400);
        const list =
          role === ROLES.EMPLOYEE
            ? readJSON(STORAGE_KEYS.employees, [])
            : readJSON(STORAGE_KEYS.customers, []);
        const user = list.find(
          (u) => u.username === username.trim() && u.password === password
        );
        if (!user) throw new ApiError("Username atau password salah", 401);
        const { password: _pw, ...safe } = user;
        const session = { role, user: safe };
        writeJSON(STORAGE_KEYS.session, session);
        return session;
      }, { skipNetworkCheck: true });
    }

    if (!username?.trim() || !password?.trim())
      throw new ApiError("Username dan password wajib diisi", 400);
    const payload = await apiRequest("/api/auth/login", {
      method: "POST",
      body: { username: username.trim(), password, role },
      skipNetworkCheck: true,
    });
    const session = normalizeUser(payload.user, role);
    writeJSON(STORAGE_KEYS.session, session);
    return { status: 200, ok: true, data: session };
  },

  async quickLogin(role) {
    if (USE_MOCK) {
      return mockRequest(() => {
        const list =
          role === ROLES.EMPLOYEE
            ? readJSON(STORAGE_KEYS.employees, [])
            : readJSON(STORAGE_KEYS.customers, []);
        const user = list[0];
        if (!user) throw new ApiError("Data pengguna tidak ditemukan", 404);
        const { password: _pw, ...safe } = user;
        const session = { role, user: safe };
        writeJSON(STORAGE_KEYS.session, session);
        return session;
      }, { skipNetworkCheck: true });
    }

    const creds = DEMO_CREDS[role] || DEMO_CREDS[ROLES.CUSTOMER];
    return this.login({ ...creds, role });
  },

  async register({ username, email, phone, password }) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (![username, email, phone, password].every((v) => v?.trim()))
          throw new ApiError("Data belum lengkap", 400);
        if (password.length < 6)
          throw new ApiError("Password minimal 6 karakter", 400);
        const customers = readJSON(STORAGE_KEYS.customers, []);
        if (customers.some((c) => c.username === username.trim()))
          throw new ApiError("Username sudah digunakan", 409);
        const customer = createCustomer({
          customerId: genId("CUS"),
          username: username.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
        });
        writeJSON(STORAGE_KEYS.customers, [...customers, customer]);
        const { password: _pw, ...safe } = customer;
        const session = { role: ROLES.CUSTOMER, user: safe };
        writeJSON(STORAGE_KEYS.session, session);
        return session;
      }, { skipNetworkCheck: true });
    }

    if (![username, email, phone, password].every((v) => v?.trim()))
      throw new ApiError("Data belum lengkap", 400);
    const payload = await apiRequest("/api/auth/register", {
      method: "POST",
      body: {
        username: username.trim(),
        nama: username.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
      },
      skipNetworkCheck: true,
    });
    const session = normalizeUser(payload.user, ROLES.CUSTOMER);
    writeJSON(STORAGE_KEYS.session, session);
    return { status: 201, ok: true, data: session };
  },

  async forgotPassword({ username, nama, newPassword }) {
    if (USE_MOCK) {
      return mockRequest(() => {
        if (!username?.trim() || !nama?.trim())
          throw new ApiError("Username dan nama lengkap wajib diisi.", 400);
        throw new ApiError("Fitur reset password memerlukan koneksi backend Flask.", 501);
      }, { skipNetworkCheck: true });
    }
    const payload = await apiRequest("/api/auth/forgot-password", {
      method: "POST",
      body: { username, nama, new_password: newPassword || "" },
      skipNetworkCheck: true,
    });
    return { status: 200, ok: true, data: payload };
  },

  async logout() {
    if (!USE_MOCK) {
      try {
        await apiRequest("/api/auth/logout", { method: "POST", skipNetworkCheck: true });
      } catch {
        // tetap hapus sesi lokal
      }
    }
    return mockRequest(() => {
      removeKey(STORAGE_KEYS.session);
      return true;
    }, { skipNetworkCheck: true });
  },

  getSession() {
    return readJSON(STORAGE_KEYS.session, null);
  },

  switchRole(role) {
    return this.quickLogin(role);
  },
};
