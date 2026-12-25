// src/pages/employee/MenuManagementPage.jsx
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  PackagePlus,
  Pencil,
  RefreshCw,
  Trash2,
  UtensilsCrossed,
  WifiOff,
} from "lucide-react";
import { menuService } from "../../services/menuService";
import { LOW_STOCK_THRESHOLD, STORAGE_KEYS } from "../../models/constants";
import { useAsync } from "../../hooks/useAsync";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import { formatRupiah } from "../../utils/format";

export default function MenuManagementPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const menus = useAsync(() => menuService.getAll(), [], {
    refreshOn: [STORAGE_KEYS.menus],
  });
  useLiveRefresh(menus.reload, 8000);

  const [mode, setMode] = useState("choice"); // "choice" | "delete"
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  // Pesan sukses yang dibawa dari halaman edit menu.
  const [notice, setNotice] = useState(
    location.state?.notice ? { type: "success", text: location.state.notice } : null
  );

  useEffect(() => {
    if (location.state?.notice) navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setNotice(null);
    try {
      await menuService.remove(deleteTarget.menuId);
      setNotice({ type: "success", text: `Menu "${deleteTarget.name}" berhasil dihapus.` });
      setDeleteTarget(null);
      menus.reload(true);
    } catch (e) {
      setNotice({ type: "error", text: e.message });
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const menuList = menus.data || [];

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 pb-24 lg:pb-8">
      <div className="mx-auto max-w-5xl px-4 py-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to="/pegawai"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              aria-label="Kembali ke dashboard"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900">Manajemen Menu</h1>
              <p className="text-xs text-slate-500">Tambah, edit, atau hapus menu Warkop99.</p>
            </div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className={`mb-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold ${
              notice.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {notice.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Pilihan Edit: Tambah Menu / Hapus Menu */}
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => navigate("/pegawai/menu-baru")}
            className="flex items-center gap-4 rounded-2xl border-2 border-emerald-200 bg-white p-5 text-left shadow-sm transition hover:border-emerald-500 hover:shadow-md"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <PackagePlus className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Tambah Menu</h2>
              <p className="text-xs text-slate-500">
                Tambahkan menu baru lengkap dengan foto, harga, deskripsi, dan bahan baku.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setMode("delete")}
            className={`flex items-center gap-4 rounded-2xl border-2 bg-white p-5 text-left shadow-sm transition hover:shadow-md ${
              mode === "delete"
                ? "border-red-500 ring-2 ring-red-100"
                : "border-red-200 hover:border-red-400"
            }`}
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
              <Trash2 className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Hapus Menu</h2>
              <p className="text-xs text-slate-500">
                Pilih menu yang ingin dihapus dari katalog customer.
              </p>
            </div>
          </button>
        </div>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-extrabold text-slate-900">
              Daftar Menu Saat Ini ({menuList.length})
            </h2>
            {mode === "delete" && (
              <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-700">
                Mode Hapus Aktif
              </span>
            )}
          </div>

          {menus.loading && !menus.data && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-44 animate-pulse rounded-2xl bg-slate-200" />
              ))}
            </div>
          )}

          {menus.error && !menus.data && (
            <EmptyState
              icon={WifiOff}
              title="Gagal memuat daftar menu"
              message={menus.error.message}
              action={
                <button
                  type="button"
                  onClick={() => menus.reload()}
                  className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <RefreshCw className="h-4 w-4" />
                  Coba Lagi
                </button>
              }
            />
          )}

          {menus.data && menuList.length === 0 && (
            <EmptyState
              icon={UtensilsCrossed}
              title="Belum ada menu"
              message="Tekan 'Tambah Menu' untuk mulai menambahkan menu."
            />
          )}

          {menus.data && menuList.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {menuList.map((m) => (
                <article
                  key={m.menuId}
                  className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="flex h-28 items-center justify-center overflow-hidden bg-gradient-to-br from-amber-100 to-orange-100 text-5xl">
                    {m.imageUrl ? (
                      <img src={m.imageUrl} alt={m.name} className="h-full w-full object-cover" />
                    ) : (
                      m.emoji
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-slate-900">{m.name}</h3>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          m.stock <= 0
                            ? "bg-red-100 text-red-700"
                            : m.stock <= LOW_STOCK_THRESHOLD
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        {m.stock <= 0 ? "Habis" : `Stok ${m.stock}`}
                      </span>
                    </div>
                    <p className="mt-1 flex-1 text-xs text-slate-500">{m.description}</p>
                    {m.available < m.stock && (
                      <p className="mt-2 text-[11px] font-semibold text-amber-700">
                        {m.available > 0
                          ? `Bahan baku hanya cukup untuk ${m.available} porsi`
                          : "Bahan baku habis: tampil Habis di customer"}
                      </p>
                    )}
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-emerald-700">
                        {formatRupiah(m.price)}
                      </span>
                      <Link
                        to={`/pegawai/menu/${m.menuId}/edit`}
                        className="ml-auto inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Link>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(m)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <Modal
        open={!!deleteTarget}
        onClose={() => !busy && setDeleteTarget(null)}
        title="Konfirmasi Hapus Menu"
        maxWidth="max-w-sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeleteTarget(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={confirmDelete}
              className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Ya, Hapus
            </button>
          </div>
        }
      >
        {deleteTarget && (
          <p className="text-sm text-slate-600">
            Apakah kamu yakin ingin menghapus menu{" "}
            <b className="text-slate-900">{deleteTarget.name}</b> dari katalog? Tindakan ini tidak
            dapat dibatalkan.
          </p>
        )}
      </Modal>
    </div>
  );
}
