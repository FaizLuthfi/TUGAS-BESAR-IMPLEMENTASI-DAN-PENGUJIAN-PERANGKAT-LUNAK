// src/pages/employee/AddMenuPage.jsx
// Dipakai untuk tambah menu (/pegawai/menu-baru) dan edit menu (/pegawai/menu/:menuId/edit).
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  ImagePlus,
  Loader2,
  PackagePlus,
  Plus,
  X,
} from "lucide-react";
import { menuService } from "../../services/menuService";
import { materialService } from "../../services/materialService";
import { LOW_STOCK_THRESHOLD, STORAGE_KEYS } from "../../models/constants";
import { useAsync } from "../../hooks/useAsync";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { formatRupiah } from "../../utils/format";

const CATEGORIES = ["Makanan", "Minuman", "Snack"];
const EMOJIS = ["☕", "🫖", "🧋", "🥤", "🍜", "🍛", "🍞", "🍳", "🍟", "🥐", "🍰", "🫘"];

const INITIAL = {
  name: "",
  description: "",
  price: "",
  stock: "",
  category: "Makanan",
  emoji: "🍜",
  imageUrl: "",
  selectedMaterials: {}, // { [materialId]: qty }
};

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("File bukan gambar yang valid."));
      img.onload = () => {
        const maxSide = 480;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export default function AddMenuPage() {
  const navigate = useNavigate();
  const { menuId } = useParams();
  const isEdit = Boolean(menuId);
  const materials = useAsync(() => materialService.getAll(), [], {
    refreshOn: [STORAGE_KEYS.materials],
  });
  useLiveRefresh(materials.reload, 10000);

  const [form, setForm] = useState(INITIAL);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(null);

  const [loadingMenu, setLoadingMenu] = useState(isEdit);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!menuId) return undefined;
    let active = true;
    menuService
      .getById(menuId)
      .then(({ data: m }) => {
        if (!active) return;
        setForm({
          name: m.name,
          description: m.description,
          price: String(m.price),
          stock: String(m.stock),
          category: m.category,
          emoji: m.emoji,
          imageUrl: m.imageUrl || "",
          selectedMaterials: Object.fromEntries(
            m.materials.map((x) => [x.materialId, x.quantityNeeded])
          ),
        });
      })
      .catch((e) => active && setLoadError(e.message))
      .finally(() => active && setLoadingMenu(false));
    return () => {
      active = false;
    };
  }, [menuId]);

  const matList = materials.data || [];
  const categories = CATEGORIES.includes(form.category)
    ? CATEGORIES
    : [...CATEGORIES, form.category];
  const emojis = EMOJIS.includes(form.emoji) ? EMOJIS : [form.emoji, ...EMOJIS];

  const setField = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (error) setError("");
  };

  const toggleMaterial = (id) => {
    setForm((f) => {
      const next = { ...f.selectedMaterials };
      if (id in next) delete next[id];
      else next[id] = 1;
      return { ...f, selectedMaterials: next };
    });
    if (error) setError("");
  };

  const setMaterialQty = (id, value) => {
    setForm((f) => ({
      ...f,
      selectedMaterials: {
        ...f.selectedMaterials,
        [id]: value === "" ? "" : Math.max(1, Number(value) || 1),
      },
    }));
  };

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("Ukuran gambar maksimal 5MB.");
      return;
    }
    try {
      const dataUrl = await compressImage(file);
      setForm((f) => ({ ...f, imageUrl: dataUrl }));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setCreated(null);

    const selectedEntries = Object.entries(form.selectedMaterials);
    if (
      !form.name.trim() ||
      !form.description.trim() ||
      form.price === "" ||
      (!isEdit && form.stock === "") ||
      selectedEntries.length === 0
    ) {
      setError("Data belum lengkap");
      return;
    }

    const materialPayload = selectedEntries.map(([id, qty]) => {
      const matched = matList.find((m) => String(m.id) === String(id));
      return {
        materialId: matched ? matched.id : id,
        quantityNeeded: Math.max(1, Number(qty) || 1),
      };
    });

    setSubmitting(true);
    try {
      const payload = {
        name: form.name,
        description: form.description,
        price: form.price,
        stock: form.stock,
        category: form.category,
        emoji: form.emoji,
        imageUrl: form.imageUrl,
        materials: materialPayload,
        materialIds: materialPayload.map((m) => m.materialId),
      };
      if (isEdit) {
        const { data } = await menuService.update(menuId, payload);
        navigate("/pegawai/menu", {
          state: { notice: `Menu "${data.name}" berhasil diperbarui.` },
        });
        return;
      }
      const res = await menuService.create(payload);
      setCreated(res.data);
      setForm(INITIAL);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const input =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200";

  const previewStock = Number(form.stock || 0);
  const selectedCount = Object.keys(form.selectedMaterials).length;

  if (loadingMenu || loadError) {
    return (
      <div className="flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center gap-3 bg-slate-50 px-4 text-sm text-slate-600">
        {loadError ? (
          <>
            <p role="alert" className="font-semibold text-red-700">
              {loadError}
            </p>
            <Link to="/pegawai/menu" className="font-bold text-emerald-700 underline">
              Kembali ke Manajemen Menu
            </Link>
          </>
        ) : (
          <Loader2 className="h-6 w-6 animate-spin text-emerald-600" aria-label="Memuat menu" />
        )}
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 pb-24 lg:pb-8">
      <div className="mx-auto max-w-5xl px-4 py-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              {isEdit ? "Edit Menu" : "Tambah Menu Baru"}
            </h1>
            <p className="text-sm text-slate-500">
              {isEdit
                ? "Perubahan langsung tampil di katalog customer. Pesanan yang sudah dibuat tidak berubah."
                : "Menu baru akan langsung muncul di katalog customer beserta stok awalnya."}
            </p>
          </div>
          <Link
            to="/pegawai/stok"
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Boxes className="h-4 w-4" />
            Kelola Stok
          </Link>
        </div>

        {created && (
          <div
            role="status"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            <div className="flex items-center gap-2.5 font-semibold">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>
                Menu <b>{created.name}</b> ({formatRupiah(created.price)}) berhasil ditambahkan!
              </span>
            </div>
            <Link
              to="/pegawai/menu"
              className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Lihat Daftar Menu
            </Link>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-5">
          <form
            onSubmit={submit}
            className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-3"
          >
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="name">
                Nama Menu
              </label>
              <input
                id="name"
                className={input}
                value={form.name}
                onChange={setField("name")}
                placeholder="Contoh: Kopi Pandan Latte"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="cat">
                  Kategori
                </label>
                <select
                  id="cat"
                  className={input}
                  value={form.category}
                  onChange={setField("category")}
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className="mb-1 block text-sm font-semibold text-slate-700">Ikon Menu</span>
                <div className="flex flex-wrap gap-1.5">
                  {emojis.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, emoji: em }))}
                      className={`flex h-9 w-9 items-center justify-center rounded-lg border text-lg transition ${
                        form.emoji === em
                          ? "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-200"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Unggah Foto Menu */}
            <div>
              <span className="mb-1 block text-sm font-semibold text-slate-700">
                Unggah Foto Menu (opsional)
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                  <ImagePlus className="h-4 w-4 text-emerald-600" />
                  Pilih Gambar
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoChange}
                    className="hidden"
                  />
                </label>
                {form.imageUrl && (
                  <div className="relative flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-1.5 pr-3 text-xs text-slate-600">
                    <img
                      src={form.imageUrl}
                      alt="Pratinjau"
                      className="h-10 w-10 rounded-md object-cover"
                    />
                    <span>Foto siap</span>
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, imageUrl: "" }))}
                      className="rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                      aria-label="Hapus foto"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="desc">
                Deskripsi
              </label>
              <textarea
                id="desc"
                rows={3}
                className={input}
                value={form.description}
                onChange={setField("description")}
                placeholder="Jelaskan rasa, bahan utama, atau porsi menu..."
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="price">
                  Harga (Rp)
                </label>
                <input
                  id="price"
                  type="number"
                  min="1"
                  className={input}
                  value={form.price}
                  onChange={setField("price")}
                  placeholder="15000"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="stock">
                  {isEdit ? "Stok (ubah di Kelola Stok)" : "Stok Awal (porsi)"}
                </label>
                <input
                  id="stock"
                  type="number"
                  min="0"
                  disabled={isEdit}
                  className={`${input} disabled:bg-slate-100 disabled:text-slate-500`}
                  value={form.stock}
                  onChange={setField("stock")}
                  placeholder="20"
                />
              </div>
            </div>

            {/* Checklist Bahan Baku + Jumlah per Bahan */}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-700">
                  Bahan Baku & Jumlah per Porsi <span className="text-red-500">*</span>
                </span>
                <span className="text-xs text-slate-400">{selectedCount} dipilih</span>
              </div>
              {matList.length === 0 ? (
                <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                  Belum ada data bahan baku. Tambahkan dulu di halaman{" "}
                  <Link to="/pegawai/stok" className="font-bold text-emerald-700 underline">
                    Stok Bahan
                  </Link>
                  .
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {matList.map((m) => {
                    const checked = m.id in form.selectedMaterials;
                    return (
                      <div
                        key={m.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                          checked
                            ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                            : "border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <label className="flex flex-1 cursor-pointer items-center gap-2 font-medium">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMaterial(m.id)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <span className="truncate">{m.materialName}</span>
                        </label>
                        {checked && (
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="1"
                              value={form.selectedMaterials[m.id]}
                              onChange={(e) => setMaterialQty(m.id, e.target.value)}
                              aria-label={`Jumlah ${m.materialName}`}
                              className="w-14 rounded-md border border-emerald-300 bg-white px-2 py-1 text-center text-xs font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                            />
                            <span className="text-[10px] text-slate-500">{m.unit}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={submitting}
                onClick={() => navigate("/pegawai/menu")}
                className="rounded-lg border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PackagePlus className="h-4 w-4" />
                )}
                {submitting ? "Menyimpan..." : isEdit ? "Simpan Perubahan" : "Simpan"}
              </button>
            </div>
          </form>

          <aside className="lg:col-span-2">
            <div className="sticky top-24">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                Pratinjau Tampilan Customer
              </p>
              <article className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
                <div className="flex h-32 items-center justify-center overflow-hidden bg-gradient-to-br from-amber-100 to-orange-100 text-6xl">
                  {form.imageUrl ? (
                    <img
                      src={form.imageUrl}
                      alt={form.name || "Pratinjau"}
                      className={`h-full w-full object-cover ${previewStock <= 0 ? "grayscale" : ""}`}
                    />
                  ) : (
                    <span aria-hidden="true" className={previewStock <= 0 ? "grayscale" : ""}>
                      {form.emoji}
                    </span>
                  )}
                </div>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-stone-900">
                      {form.name.trim() || "Nama Menu Baru"}
                    </h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        previewStock <= 0
                          ? "bg-red-100 text-red-700"
                          : "bg-green-100 text-green-700"
                      }`}
                    >
                      {previewStock <= 0
                        ? "Habis"
                        : `Tersedia${previewStock <= LOW_STOCK_THRESHOLD ? ` · sisa ${previewStock}` : ""}`}
                    </span>
                  </div>
                  <p className="mt-1 min-h-[2.5rem] text-sm text-stone-500">
                    {form.description.trim() || "Deskripsi menu akan muncul di sini."}
                  </p>
                  <div className="mt-4 flex items-center justify-between">
                    <span className="text-base font-extrabold text-amber-800">
                      {formatRupiah(form.price || 0)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-2 text-sm font-semibold text-white opacity-90">
                      <Plus className="h-4 w-4" />
                      Tambah
                    </span>
                  </div>
                </div>
              </article>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
