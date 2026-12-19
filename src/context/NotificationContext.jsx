// src/context/NotificationContext.jsx
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { STORAGE_KEYS, NOTIF_TARGET } from "../models/constants";
import { notificationService } from "../services/notificationService";
import { USE_MOCK } from "../services/api";
import { useAuth } from "../hooks/useAuth";

export const NotificationContext = createContext(null);

export function NotificationProvider({ children }) {
  const { user, role, isAuthenticated } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [toasts, setToasts] = useState([]);
  const seenIds = useRef(new Set());
  const initialized = useRef(false);

  const target = role === "employee" ? NOTIF_TARGET.EMPLOYEE : NOTIF_TARGET.CUSTOMER;
  const userId = role === "employee" ? null : user?.customerId ?? null;

  const dismissToast = useCallback((notifId) => {
    setToasts((t) => t.filter((x) => x.notifId !== notifId));
  }, []);

  const refresh = useCallback(async () => {
    if (!isAuthenticated) {
      setNotifications([]);
      return [];
    }
    try {
      const list = await notificationService.listFor({ target, userId });
      setNotifications(list);
      return list;
    } catch {
      return [];
    }
  }, [isAuthenticated, target, userId]);

  useEffect(() => {
    let active = true;
    initialized.current = false;
    seenIds.current = new Set();

    (async () => {
      const list = await refresh();
      if (!active) return;
      list.forEach((n) => seenIds.current.add(n.notifId));
      initialized.current = true;
    })();

    return () => {
      active = false;
    };
  }, [refresh]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    const checkForNew = async () => {
      const list = await refresh();
      if (!initialized.current) return;
      const fresh = list.filter((n) => !seenIds.current.has(n.notifId));
      fresh.forEach((n) => {
        seenIds.current.add(n.notifId);
        setToasts((t) => [...t, n]);
        setTimeout(() => dismissToast(n.notifId), 5000);
      });
    };

    const onChange = (e) => {
      const key = e?.detail?.key;
      if (key && key !== STORAGE_KEYS.notifications && key !== "*") return;
      checkForNew();
    };
    const onNativeStorage = (e) => {
      if (e.key === STORAGE_KEYS.notifications) checkForNew();
    };

    window.addEventListener("wk99:storage", onChange);
    window.addEventListener("storage", onNativeStorage);

    // Poll backend periodically when using Flask API
    const pollId = USE_MOCK
      ? null
      : setInterval(() => {
          if (document.visibilityState === "visible") checkForNew();
        }, 5000);

    return () => {
      window.removeEventListener("wk99:storage", onChange);
      window.removeEventListener("storage", onNativeStorage);
      if (pollId) clearInterval(pollId);
    };
  }, [isAuthenticated, refresh, dismissToast]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const markAllRead = useCallback(async () => {
    await notificationService.markAllRead({ target, userId });
    await refresh();
  }, [target, userId, refresh]);

  const markRead = useCallback(
    async (notifId) => {
      await notificationService.markRead(notifId);
      await refresh();
    },
    [refresh]
  );

  const clearAll = useCallback(async () => {
    await notificationService.clearFor({ target, userId });
    await refresh();
  }, [target, userId, refresh]);

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      toasts,
      dismissToast,
      markAllRead,
      markRead,
      clearAll,
      refresh,
    }),
    [notifications, unreadCount, toasts, dismissToast, markAllRead, markRead, clearAll, refresh]
  );

  return (
    <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>
  );
}
