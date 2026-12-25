// src/context/AuthContext.jsx
import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { authService } from "../services/authService";
import { USE_MOCK } from "../services/api";
import { ensureSeeded } from "../services/storage";
import { ROLES } from "../models/constants";

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  if (USE_MOCK) ensureSeeded();
  const [session, setSession] = useState(() => authService.getSession());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const sync = () => setSession(authService.getSession());
    window.addEventListener("wk99:storage", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("wk99:storage", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const run = useCallback(async (fn) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fn();
      setSession(res.data);
      return { ok: true, data: res.data };
    } catch (e) {
      setError(e.message);
      return { ok: false, message: e.message };
    } finally {
      setLoading(false);
    }
  }, []);

  const login = useCallback(
    (credentials) => run(() => authService.login(credentials)),
    [run]
  );
  const register = useCallback((payload) => run(() => authService.register(payload)), [run]);

  const logout = useCallback(async () => {
    await authService.logout();
    setSession(null);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      role: session?.role ?? null,
      isAuthenticated: !!session,
      isCustomer: session?.role === ROLES.CUSTOMER,
      isEmployee: session?.role === ROLES.EMPLOYEE,
      loading,
      error,
      login,
      register,
      logout,
      clearError,
    }),
    [session, loading, error, login, register, logout, clearError]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}