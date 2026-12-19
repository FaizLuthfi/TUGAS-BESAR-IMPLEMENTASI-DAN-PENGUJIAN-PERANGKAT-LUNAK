// src/pages/employee/StockManagementPage.jsx
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  Edit3,
  Loader2,
  Minus,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UtensilsCrossed,
  WifiOff,
} from "lucide-react";
import { materialService } from "../../services/materialService";
import { menuService } from "../../services/menuService";
import { LOW_STOCK_THRESHOLD, STORAGE_KEYS } from "../../models/constants";
import { useAsync } from "../../hooks/useAsync";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import { formatDateTime, formatRupiah } from "../../utils/format";

function QtyBadge({ qty, unit }) {
  if (qty <= 0) {
    return (
      <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-700">
        Habis
      </span>
    );
  }
  if (qty <= LOW_STOCK_THRESHOLD) {
    return (
      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
        Menipis · {qty} {unit || ""}
      </span>
    );
  }
  return (
    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
      Aman · {qty} {unit || ""}
    </span>
  );
}

export default function StockManagementPage() {
  const materials = useAsync(() => materialService.getAll(), [], {
    refreshOn: [STORAGE_KEYS.materials],
  });
  const menus = useAsync(() => menuService.getAll(), [], {
    refreshOn: [STORAGE_KEYS.menus],
  });
  useLiveRefresh(materials.reload, 8000);
  useLiveRefresh(menus.reload, 8000);

  const [tab, setTab] = useState("materials");
  const [query, setQuery] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [busyKey, setBusyKey] = useState(null);
  const [notice, setNotice] = useState(null);

  // Edit exact stock modal
  const [editTarget, setEditTarget] = useState(null); // { kind: 'material'|'menu', item }
  const [editValue, setEditValue] = useState("");
  const [editError, setEditError] = useState("");

  // Add new material modal
  const [addOpen, setAddOpen] = useState(false);
  const [newMat, setNewMat] = useState({ materialName: "", quantity: "", unit: "porsi" });
  const [addError, setAddError] = useState("");

  // Delete menu modal
  const [deleteTarget, setDeleteTarget] = useState(null);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  const matMap = useMemo(() => {
    const map = {};
    (materials.data || []).forEach((m) => {
      map[m.id] = m.materialName;
    });
    return map;
  }, [materials.data]);

  const filteredMaterials = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (materials.data || []).filter((m) => {
      if (onlyLow && m.quantity > LOW_STOCK_THRESHOLD) return false;
      if (!q) return true;
      return m.materialName.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
    });
  }, [materials.data, query, onlyLow]);

  const filteredMenus = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (menus.data || []).filter((m) => {
      if (onlyLow && m.stock > LOW_STOCK_THRESHOLD) return false;
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
    });
  }, [menus.data, query, onlyLow]);

  const adjustMaterial = async (item, delta) => {
    setBusyKey(item.id);
    setNotice(null);
    try {
      await materialService.adjustQuantity(item.id, delta);
      materials.reload(true);
      setNotice({
        type: "success",
        text: "Stok berhasil diperbarui",
      });
    } catch (e) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setBusyKey(null);
    }
  };

  const adjustMenu = async (item, delta) => {
    const next = item.stock + delta;
    if (next < 0) {
      setNotice({ type: "error", text: "Stok menu tidak boleh negatif." });
      return;
    }
    setBusyKey(item.menuId);
    setNotice(null);
    try {
      await menuService.updateStock(item.menuId, next);
      menus.reload(true);
      setNotice({ type: "success", text: "Stok berhasil diperbarui" });
    } catch (e) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setBusyKey(null);
    }
  };

  const openEdit = (kind, item) => {
    setEditTarget({ kind, item });
    setEditValue(String(kind === "material" ? item.quantity : item.stock));
    setEditError("");
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    setEditError("");
    setBusyKey("edit");
    try {
      if (editTarget.kind === "material") {
        await materialService.setQuantity(editTarget.item.id, editValue);
        materials.reload(true);
        setNotice({ type: "success", text: "Stok berhasil diperbarui" });
      } else {
        await menuService.updateStock(editTarget.item.menuId, editValue);
        menus.reload(true);
        setNotice({ type: "success", text: "Stok berhasil diperbarui" });
      }
      setEditTarget(null);
    } catch (e) {
      setEditError(e.message);
    } finally {
      setBusyKey(null);
    }
  };

  const submitNewMaterial = async (e) => {
    e.preventDefault();
    setAddError("");
    setBusyKey("add-mat");
    try {
      await materialService.create(newMat);
      materials.reload(true);
      setAddOpen(false);
      setNewMat({ materialName: "", quantity: "", unit: "porsi" });
      setNotice({ type: "success", text: "Bahan baku baru berhasil ditambahkan." });
    } catch (err) {
      setAddError(err.message);
    } finally {
      setBusyKey(null);
    }
  };

  const confirmDeleteMenu = async () => {
    if (!deleteTarget) return;
    setBusyKey("del-menu");
    try {
      await menuService.remove(deleteTarget.menuId);
      menus.reload(true);
      setNotice({ type: "success", text: `Menu "${deleteTarget.name}" dihapus.` });
      setDeleteTarget(null);
    } catch (e) {
      setNotice({ type: "error", text: e.message });
      setDeleteTarget(null);
    } finally {
      setBusyKey(null);
    }
  };

  const activeData = tab === "materials" ? materials : menus;

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 pb-24 lg:pb-8">
      <div className="mx-auto max-w-6xl px-4 py-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Manajemen Stok</h1>
            <p className="text-sm text-slate-500">
              Kelola ketersediaan bahan baku dan stok porsi menu Warkop99.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {tab === "materials" ? (
              <button
                type="button"
                onClick={() => {
                  setAddError("");
                  setAddOpen(true);
                }}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
              >
                <Plus className="h-4 w-4" />
                Tambah Bahan Baku
              </button>
            ) : (
              <Link
                to="/pegawai/menu-baru"
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
              >
                <PackagePlus className="h-4 w-4" />
                Tambah Menu Baru
              </Link>
            )}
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

        <div className="mb-4 grid w-full max-w-md grid-cols-2 rounded-xl bg-slate-200/70 p-1 text-sm font-semibold">
          <button
            type="button"
            onClick={() => setTab("materials")}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 transition ${
              tab === "materials" ? "bg-white text-emerald-700 shadow-sm" : "text-slate-600"
            }`}
          >
            <Boxes className="h-4 w-4" />
            Bahan Baku ({(materials.data || []).length})
          </button>
          <button
            type="button"
            onClick={() => setTab("menus")}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 transition ${
              tab === "menus" ? "bg-white text-emerald-700 shadow-sm" : "text-slate-600"
            }`}
          >
            <UtensilsCrossed className="h-4 w-4" />
            Stok Menu ({(menus.data || []).length})
          </button>
        </div>

        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tab === "materials" ? "Cari bahan baku..." : "Cari menu..."}
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
            <input
              type="checkbox"
              checked={onlyLow}
              onChange={(e) => setOnlyLow(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            Hanya stok menipis (≤ {LOW_STOCK_THRESHOLD})
          </label>
        </div>

        {activeData.error && activeData.data && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            <WifiOff className="h-4 w-4" />
            Koneksi terputus. Menampilkan data terakhir yang berhasil dimuat.
          </div>
        )}

        {activeData.loading && !activeData.data && (
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        )}

        {activeData.error && !activeData.data && (
          <EmptyState
            icon={WifiOff}
            title="Data stock tidak dapat ditampilkan silahkan cek ulang koneksi"
            message={activeData.error.message}
            action={
              <button
                type="button"
                onClick={() => activeData.reload()}
                className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <RefreshCw className="h-4 w-4" />
                Coba Lagi
              </button>
            }
          />
        )}

        {tab === "materials" && materials.data && (
          filteredMaterials.length === 0 ? (
            <EmptyState
              icon={Boxes}
              title="Tidak ada bahan baku"
              message="Tidak ada bahan baku yang cocok dengan pencarian atau filter."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Bahan Baku</th>
                      <th className="px-4 py-3">Status Stok</th>
                      <th className="px-4 py-3">Diperbarui</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMaterials.map((m) => {
                      const isBusy = busyKey === m.id;
                      return (
                        <tr key={m.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <p className="font-bold text-slate-900">{m.materialName}</p>
                            <p className="text-xs text-slate-400">{m.id}</p>
                          </td>
                          <td className="px-4 py-3">
                            <QtyBadge qty={m.quantity} unit={m.unit} />
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {formatDateTime(m.lastUpdated)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy || m.quantity <= 0}
                                onClick={() => adjustMaterial(m, -1)}
                                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                                title="Kurangi 1"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => adjustMaterial(m, 1)}
                                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                                title="Tambah 1"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => adjustMaterial(m, 5)}
                                className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
                              >
                                +5
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openEdit("material", m)}
                                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
                                title="Ubah jumlah"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        )}

        {tab === "menus" && menus.data && (
          filteredMenus.length === 0 ? (
            <EmptyState
              icon={UtensilsCrossed}
              title="Tidak ada menu"
              message="Tidak ada menu yang cocok dengan pencarian atau filter."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredMenus.map((m) => {
                const isBusy = busyKey === m.menuId;
                return (
                  <div
                    key={m.menuId}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-2xl">
                        {m.emoji}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="font-bold text-slate-900">{m.name}</h3>
                            <p className="text-xs text-slate-500">
                              {m.category} · {formatRupiah(m.price)}
                            </p>
                          </div>
                          <QtyBadge qty={m.stock} unit="porsi" />
                        </div>
                        <p className="mt-2 text-xs text-slate-500">
                          Bahan:{" "}
                          {m.materialIds?.length
                            ? m.materialIds.map((id) => matMap[id] || id).join(", ")
                            : "-"}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy || m.stock <= 0}
                          onClick={() => adjustMenu(m, -1)}
                          className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                          title="Kurangi 1"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-8 text-center text-sm font-bold text-slate-800">
                          {m.stock}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => adjustMenu(m, 1)}
                          className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                          title="Tambah 1"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => adjustMenu(m, 5)}
                          className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
                        >
                          +5
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {m.stock > 0 && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => adjustMenu(m, -m.stock)}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-40"
                          >
                            Tandai Habis
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEdit("menu", m)}
                          className="flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Atur
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setDeleteTarget(m)}
                          className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                          title="Hapus menu"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>

      {/* Edit exact quantity modal */}
      <Modal
        open={!!editTarget}
        onClose={() => busyKey !== "edit" && setEditTarget(null)}
        title={
          editTarget?.kind === "material"
            ? `Atur Stok — ${editTarget.item.materialName}`
            : `Atur Stok — ${editTarget?.item?.name || ""}`
        }
        maxWidth="max-w-sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busyKey === "edit"}
              onClick={saveEdit}
              className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busyKey === "edit" && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-slate-700" htmlFor="edit-qty">
            Jumlah Stok Baru{" "}
            {editTarget?.kind === "material" ? `(${editTarget.item.unit})` : "(porsi)"}
          </label>
          <input
            id="edit-qty"
            type="text"
            inputMode="numeric"
            value={editValue}
            onChange={(e) => {
              setEditValue(e.target.value);
              if (editError) setEditError("");
            }}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
          />
          {editError && (
            <p className="text-xs font-semibold text-red-600" role="alert">
              {editError}
            </p>
          )}
        </div>
      </Modal>

      {/* Add new material modal */}
      <Modal
        open={addOpen}
        onClose={() => busyKey !== "add-mat" && setAddOpen(false)}
        title="Tambah Bahan Baku Baru"
        maxWidth="max-w-md"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="submit"
              form="add-material-form"
              disabled={busyKey === "add-mat"}
              className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busyKey === "add-mat" && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan Bahan
            </button>
          </div>
        }
      >
        <form id="add-material-form" onSubmit={submitNewMaterial} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="mat-name">
              Nama Bahan Baku
            </label>
            <input
              id="mat-name"
              value={newMat.materialName}
              onChange={(e) => setNewMat((p) => ({ ...p, materialName: e.target.value }))}
              placeholder="Contoh: Keju Cheddar"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="mat-qty">
                Stok Awal
              </label>
              <input
                id="mat-qty"
                type="number"
                min="0"
                value={newMat.quantity}
                onChange={(e) => setNewMat((p) => ({ ...p, quantity: e.target.value }))}
                placeholder="0"
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="mat-unit">
                Satuan
              </label>
              <input
                id="mat-unit"
                value={newMat.unit}
                onChange={(e) => setNewMat((p) => ({ ...p, unit: e.target.value }))}
                placeholder="porsi / gram / butir"
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200"
              />
            </div>
          </div>
          {addError && (
            <p className="text-xs font-semibold text-red-600" role="alert">
              {addError}
            </p>
          )}
        </form>
      </Modal>

      {/* Delete menu confirm modal */}
      <Modal
        open={!!deleteTarget}
        onClose={() => busyKey !== "del-menu" && setDeleteTarget(null)}
        title="Hapus Menu"
        maxWidth="max-w-sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busyKey === "del-menu"}
              onClick={confirmDeleteMenu}
              className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {busyKey === "del-menu" && <Loader2 className="h-4 w-4 animate-spin" />}
              Hapus
            </button>
          </div>
        }
      >
        {deleteTarget && (
          <p className="text-sm text-slate-600">
            Hapus menu <b className="text-slate-900">{deleteTarget.name}</b> dari katalog? Tindakan
            ini tidak dapat dibatalkan.
          </p>
        )}
      </Modal>
    </div>
  );
}
