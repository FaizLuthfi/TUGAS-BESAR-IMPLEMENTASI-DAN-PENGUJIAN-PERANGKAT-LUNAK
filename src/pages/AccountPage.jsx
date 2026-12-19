// src/pages/AccountPage.jsx
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Briefcase,
  LogOut,
  Mail,
  Phone,
  Shield,
  User,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth";

export default function AccountPage() {
  const { user, isEmployee, logout } = useAuth();
  const navigate = useNavigate();

  const backTo = isEmployee ? "/pegawai" : "/menu";
  const pageBg = isEmployee ? "bg-slate-50" : "bg-amber-50";
  const headerGrad = isEmployee
    ? "from-slate-900 to-emerald-800"
    : "from-stone-900 to-amber-800";
  const iconAccent = isEmployee ? "text-emerald-700" : "text-amber-700";

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const roleLabel = isEmployee ? `Pegawai${user?.jobRole || user?.role ? ` · ${user.jobRole || user.role}` : ""}` : "Customer";

  return (
    <div className={`min-h-[calc(100vh-4rem)] pb-24 lg:pb-8 ${pageBg}`}>
      <div className="mx-auto max-w-2xl px-4 py-6">
        <div className="mb-5 flex items-center gap-3">
          <Link
            to={backTo}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
            aria-label="Kembali"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <h1 className="text-2xl font-extrabold text-stone-900">Akun Saya</h1>
        </div>

        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <div className={`bg-gradient-to-r ${headerGrad} px-6 py-8 text-white`}>
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white/20 backdrop-blur">
                {isEmployee ? <Briefcase className="h-8 w-8" /> : <User className="h-8 w-8" />}
              </div>
              <div>
                <h2 className="text-xl font-extrabold">
                  {user?.name || user?.username || "Pengguna"}
                </h2>
                <p className="text-sm text-white/80">@{user?.username}</p>
              </div>
            </div>
          </div>

          <dl className="divide-y divide-stone-100 px-6 py-2 text-sm">
            <div className="flex items-center gap-3 py-4">
              <User className={`h-5 w-5 shrink-0 ${iconAccent}`} />
              <div>
                <dt className="text-xs font-semibold uppercase text-stone-400">Username</dt>
                <dd className="font-semibold text-stone-900">{user?.username || "-"}</dd>
              </div>
            </div>
            <div className="flex items-center gap-3 py-4">
              <Mail className={`h-5 w-5 shrink-0 ${iconAccent}`} />
              <div>
                <dt className="text-xs font-semibold uppercase text-stone-400">Email</dt>
                <dd className="font-semibold text-stone-900">{user?.email || "-"}</dd>
              </div>
            </div>
            <div className="flex items-center gap-3 py-4">
              <Phone className={`h-5 w-5 shrink-0 ${iconAccent}`} />
              <div>
                <dt className="text-xs font-semibold uppercase text-stone-400">No. Telepon</dt>
                <dd className="font-semibold text-stone-900">{user?.phone || "-"}</dd>
              </div>
            </div>
            <div className="flex items-center gap-3 py-4">
              <Shield className={`h-5 w-5 shrink-0 ${iconAccent}`} />
              <div>
                <dt className="text-xs font-semibold uppercase text-stone-400">Peran</dt>
                <dd className="font-semibold text-stone-900">{roleLabel}</dd>
              </div>
            </div>
          </dl>

          <div className="border-t border-stone-100 bg-stone-50 px-6 py-4">
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-red-700"
            >
              <LogOut className="h-4 w-4" />
              Keluar dari Akun
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
