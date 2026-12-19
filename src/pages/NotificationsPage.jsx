// src/pages/NotificationsPage.jsx
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Bell, CheckCheck, Trash2 } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useNotifications } from "../hooks/useNotifications";
import EmptyState from "../components/EmptyState";
import { formatRelativeTime } from "../utils/format";

export default function NotificationsPage() {
  const { isEmployee } = useAuth();
  const { notifications, unreadCount, markRead, markAllRead, clearAll } = useNotifications();
  const navigate = useNavigate();

  const backTo = isEmployee ? "/pegawai" : "/menu";
  const pageBg = isEmployee ? "bg-slate-50" : "bg-amber-50";
  const accentBtn = isEmployee
    ? "border-slate-300 text-slate-700 hover:bg-slate-100"
    : "border-stone-300 text-stone-700 hover:bg-stone-100";
  const unreadBg = isEmployee ? "bg-emerald-50/70 border-emerald-200" : "bg-amber-50 border-amber-200";
  const dotColor = isEmployee ? "bg-emerald-600" : "bg-amber-600";

  const openNotif = (n) => {
    markRead(n.notifId);
    if (isEmployee) {
      navigate("/pegawai/pesanan-masuk");
    } else {
      navigate(n.orderId ? `/status?order=${encodeURIComponent(n.orderId)}` : "/status");
    }
  };

  return (
    <div className={`min-h-[calc(100vh-4rem)] pb-24 lg:pb-8 ${pageBg}`}>
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to={backTo}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
              aria-label="Kembali"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-2xl font-extrabold text-stone-900">Notifikasi</h1>
              <p className="text-xs text-stone-500">
                {unreadCount > 0 ? `${unreadCount} notifikasi belum dibaca` : "Semua sudah dibaca"}
              </p>
            </div>
          </div>

          {notifications.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={markAllRead}
                className={`flex items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold ${accentBtn}`}
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Tandai Dibaca
              </button>
              <button
                type="button"
                onClick={clearAll}
                className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus Semua
              </button>
            </div>
          )}
        </div>

        {notifications.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="Tidak ada notifikasi"
            message={
              isEmployee
                ? "Notifikasi pesanan baru dan perubahan status akan muncul di sini."
                : "Pembaruan status pesanan dan pembayaranmu akan muncul di sini."
            }
          />
        ) : (
          <ul className="space-y-3">
            {notifications.map((n) => (
              <li key={n.notifId}>
                <button
                  type="button"
                  onClick={() => openNotif(n)}
                  className={`flex w-full items-start gap-3 rounded-2xl border p-4 text-left shadow-sm transition hover:shadow-md ${
                    n.read ? "border-stone-200 bg-white" : unreadBg
                  }`}
                >
                  <span
                    className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                      n.read ? "bg-stone-300" : dotColor
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-stone-900">{n.title}</p>
                      <span className="text-xs text-stone-400">
                        {formatRelativeTime(n.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-stone-600">{n.message}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
