"""
routes.py — logika bisnis Warkop99:
  Menu          : GET/POST /api/menu, GET/PUT /api/menu/<id>, PATCH /api/menu/<id>/stock, DELETE /api/menu/<id>
  Materials     : GET/POST /api/materials, PUT /api/materials/<id>, PATCH /api/materials/<id>/adjust
  Orders        : POST /api/orders, GET /api/orders, GET /api/orders/<id>, POST /api/orders/<id>/pay
                  GET /api/employee/orders, GET /api/employee/orders/<id>,
                  POST /api/employee/orders/<id>/accept, PATCH /api/employee/orders/<id>/status
  Reports       : GET /api/employee/reports/daily?date=YYYY-MM-DD
  Feedback      : POST /api/feedback, GET /api/feedback, GET /api/feedback/summary
  Notifications : GET /api/notifications, PATCH /api/notifications/<id>/read,
                  POST /api/notifications/read-all, DELETE /api/notifications

Semua route kecuali GET /api/menu wajib token. Identitas dan peran selalu diambil dari g.user
(token), bukan dari body atau query string.
"""

from datetime import datetime

import psycopg2
from flask import Blueprint, g, request
from core import err, get_conn, json_body, login_required, ok

bp = Blueprint("routes", __name__)

# ================================================================ constants
STATUSES = ("MENUNGGU", "DITERIMA", "DIPROSES", "DIKIRIM", "SELESAI", "DIBATALKAN")
FINAL_STATUSES = ("SELESAI", "DIBATALKAN")
STATUS_LABELS = {
    "MENUNGGU": "Menunggu Konfirmasi",
    "DITERIMA": "Diterima",
    "DIPROSES": "Diproses",
    "DIKIRIM": "Dikirim",
    "SELESAI": "Selesai",
    "DIBATALKAN": "Dibatalkan",
}
TRANSITIONS = {
    "MENUNGGU": ("DITERIMA", "DIBATALKAN"),
    "DITERIMA": ("DIPROSES", "DIKIRIM", "SELESAI", "DIBATALKAN"),
    "DIPROSES": ("DIKIRIM", "SELESAI", "DIBATALKAN"),
    "DIKIRIM": ("SELESAI", "DIBATALKAN"),
    "SELESAI": (),
    "DIBATALKAN": (),
}
PAYMENT_METHODS = ("QRIS", "CASH", "TUNAI")
DELIVERY_FEE = 5000
REPORT_TIMEZONE = "Asia/Jakarta"  # hari laporan dihitung dalam WIB, bukan zona waktu server
TOP_MENU_LIMIT = 5
MAX_QTY_PER_ITEM = 99


def _norm_payment_method(val):
    m = str(val or "").strip().upper()
    if m == "TUNAI":
        return "CASH"
    return m


def _create_notification(cur, target, title, message, user_id=None, order_id=None):
    cur.execute(
        """INSERT INTO notifications (target, user_id, title, message, order_id)
           VALUES (%s, %s, %s, %s, %s)""",
        (target, user_id, title, message, order_id),
    )


# available = porsi yang benar-benar bisa dipesan: dibatasi stok menu DAN bahan baku.
MENU_SELECT = """
    SELECT m.*, (m.available > 0) AS tersedia FROM (
        SELECT mi.menu_id, mi.name, mi.description, mi.price, mi.stock, mi.category, mi.emoji,
               mi.image_url, LEAST(mi.stock, COALESCE((
                   SELECT MIN(mt.quantity / mm.quantity_needed)
                   FROM menu_materials mm JOIN materials mt ON mt.material_id = mm.material_id
                   WHERE mm.menu_id = mi.menu_id
               ), mi.stock)) AS available
        FROM menu_items mi WHERE mi.is_active
    ) m
"""


def _fetch_menu_row(cur, menu_id):
    cur.execute(
        MENU_SELECT + " WHERE m.menu_id = %s",
        (menu_id,),
    )
    item = cur.fetchone()
    if not item:
        return None
    cur.execute(
        """SELECT material_id, quantity_needed FROM menu_materials
           WHERE menu_id = %s ORDER BY material_id""",
        (menu_id,),
    )
    mats = cur.fetchall()
    item["materials"] = mats
    item["material_ids"] = [m["material_id"] for m in mats]
    return item


# ================================================================ order helpers
def fetch_order(cur, order_id, customer_id=None):
    """Detail order lengkap. Jika customer_id diisi, order milik orang lain -> None."""
    cur.execute(
        """SELECT o.order_id, o.order_date, o.subtotal, o.delivery_fee, o.total_price,
                  o.delivery_address, o.status, o.customer_id,
                  u.username AS customer_username, u.nama AS customer_nama
           FROM orders o JOIN users u ON u.user_id = o.customer_id
           WHERE o.order_id = %s""",
        (order_id,),
    )
    order = cur.fetchone()
    if order is None or (customer_id is not None and order["customer_id"] != customer_id):
        return None

    cur.execute(
        """SELECT item_id, menu_id, name, quantity, unit_price, note,
                  quantity * unit_price AS subtotal
           FROM order_items WHERE order_id = %s ORDER BY item_id""",
        (order_id,),
    )
    order["items"] = cur.fetchall()

    cur.execute(
        """SELECT s.status_id, s.status, s.updated_at, COALESCE(u.nama, u.username, 'Sistem') AS updated_by
           FROM order_status s LEFT JOIN users u ON u.user_id = s.updated_by
           WHERE s.order_id = %s ORDER BY s.status_id""",
        (order_id,),
    )
    order["status_history"] = cur.fetchall()

    cur.execute(
        "SELECT payment_id, method, status, payment_date FROM payments WHERE order_id = %s",
        (order_id,),
    )
    order["payment"] = cur.fetchone()
    return order


def _restore_order_stock(cur, order_id):
    cur.execute(
        "SELECT menu_id, quantity FROM order_items WHERE order_id = %s AND menu_id IS NOT NULL",
        (order_id,),
    )
    order_items = cur.fetchall()
    if not order_items:
        return

    menu_ids = sorted({r["menu_id"] for r in order_items})
    cur.execute(
        "SELECT menu_id FROM menu_items WHERE menu_id = ANY(%s) ORDER BY menu_id FOR UPDATE",
        (menu_ids,),
    )
    for oi in order_items:
        cur.execute(
            "UPDATE menu_items SET stock = stock + %s WHERE menu_id = %s",
            (oi["quantity"], oi["menu_id"]),
        )

    cur.execute(
        "SELECT material_id, quantity FROM order_materials WHERE order_id = %s ORDER BY material_id",
        (order_id,),
    )
    for used in cur.fetchall():
        cur.execute(
            """UPDATE materials SET quantity = quantity + %s, last_updated = now()
               WHERE material_id = %s""",
            (used["quantity"], used["material_id"]),
        )


def _consume_materials(cur, order_id, menu_map, merged_qty):
    """Kurangi bahan baku sesuai resep dan catat pemakaiannya. Kembalikan error jika bahan kurang.

    Baris menu harus sudah dikunci (FOR UPDATE), supaya resep tidak berubah di tengah transaksi.
    """
    cur.execute(
        """SELECT menu_id, material_id, quantity_needed FROM menu_materials
           WHERE menu_id = ANY(%s)""",
        (list(merged_qty),),
    )
    recipe = cur.fetchall()
    needed = {}
    for rel in recipe:
        total = rel["quantity_needed"] * merged_qty[rel["menu_id"]]
        needed[rel["material_id"]] = needed.get(rel["material_id"], 0) + total

    cur.execute(
        """SELECT material_id, quantity FROM materials
           WHERE material_id = ANY(%s) ORDER BY material_id FOR UPDATE""",
        (list(needed),),
    )
    short = {m["material_id"] for m in cur.fetchall() if m["quantity"] < needed[m["material_id"]]}
    if short:
        names = sorted({menu_map[rel["menu_id"]]["name"] for rel in recipe if rel["material_id"] in short})
        return err(f"Bahan baku tidak mencukupi untuk: {', '.join(names)}. Kurangi jumlah pesanan.", 409)

    for material_id in sorted(needed):
        cur.execute(
            "UPDATE materials SET quantity = quantity - %s, last_updated = now() WHERE material_id = %s",
            (needed[material_id], material_id),
        )
        cur.execute(
            "INSERT INTO order_materials (order_id, material_id, quantity) VALUES (%s, %s, %s)",
            (order_id, material_id, needed[material_id]),
        )
    return None


def change_status(cur, order_id, new_status, employee_id, invalid_msg=None, notif_title=None, notif_msg=None):
    """Satu-satunya pintu untuk ganti status. Wajib dipanggil di dalam transaksi aktif."""
    if new_status not in STATUSES:
        return err("Status tidak dapat diubah.", 400)

    cur.execute("SELECT status, customer_id FROM orders WHERE order_id = %s FOR UPDATE", (order_id,))
    row = cur.fetchone()
    if row is None:
        return err("Pesanan tidak ditemukan.", 404)

    current = row["status"]
    if current in FINAL_STATUSES:
        return err(invalid_msg or "Status tidak dapat diubah.", 409)
    if new_status == current:
        return err(invalid_msg or f"Status pesanan sudah {STATUS_LABELS.get(current, current)}.", 400)
    if new_status not in TRANSITIONS[current]:
        return err(invalid_msg or "Status tidak dapat diubah.", 409)

    cur.execute("SELECT status FROM payments WHERE order_id = %s", (order_id,))
    paid = cur.fetchone()["status"] == "PAID"
    if new_status == "SELESAI" and not paid:
        return err("Pesanan belum lunas. Tandai pembayaran lunas sebelum menyelesaikan pesanan.", 409)

    cur.execute(
        "UPDATE orders SET status = %s, employee_id = COALESCE(employee_id, %s) WHERE order_id = %s",
        (new_status, employee_id, order_id),
    )
    cur.execute(
        "INSERT INTO order_status (order_id, status, updated_by) VALUES (%s, %s, %s)",
        (order_id, new_status, employee_id),
    )

    label = STATUS_LABELS.get(new_status, new_status)
    message = notif_msg or f'Pesanan #{order_id} sekarang berstatus "{label}".'
    if new_status == "DIBATALKAN":
        _restore_order_stock(cur, order_id)
        # Belum dibayar -> CANCELLED; sudah lunas -> REFUNDED (simulasi pengembalian dana).
        cur.execute(
            "UPDATE payments SET status = %s WHERE order_id = %s",
            ("REFUNDED" if paid else "CANCELLED", order_id),
        )
        if paid:
            message += " Pembayaran yang sudah lunas ditandai sebagai Dana Dikembalikan."

    _create_notification(
        cur,
        target="customer",
        user_id=row["customer_id"],
        title=notif_title or "Status Pesanan Diperbarui",
        message=message,
        order_id=order_id,
    )
    return None


# ================================================================ MENU
@bp.get("/api/menu")
def list_menu():
    with get_conn().cursor() as cur:
        cur.execute(MENU_SELECT + " ORDER BY m.menu_id")
        items = cur.fetchall()
        cur.execute("SELECT menu_id, material_id, quantity_needed FROM menu_materials ORDER BY menu_id, material_id")
        rel_map = {}
        for r in cur.fetchall():
            rel_map.setdefault(r["menu_id"], []).append(
                {"material_id": r["material_id"], "quantity_needed": r["quantity_needed"]}
            )
        for it in items:
            mats = rel_map.get(it["menu_id"], [])
            it["materials"] = mats
            it["material_ids"] = [m["material_id"] for m in mats]
    return ok({"items": items})


@bp.get("/api/menu/<int:menu_id>")
def get_menu(menu_id):
    with get_conn().cursor() as cur:
        item = _fetch_menu_row(cur, menu_id)
    if not item:
        return err("Menu tidak ditemukan", 404)
    return ok({"item": item})


def _parse_menu_form(body, with_stock):
    """Validasi form tambah/edit menu. Returns (data, None) atau (None, error_response)."""
    name = str(body.get("name", "")).strip()
    description = str(body.get("description", "")).strip()
    category = str(body.get("category", "Makanan")).strip() or "Makanan"
    emoji = str(body.get("emoji", "")).strip() or ("🥤" if category == "Minuman" else "🍽️")
    image_url = body.get("image_url") or None
    raw_price = body.get("price")
    raw_stock = body.get("stock", 0) if with_stock else 0
    raw_materials = body.get("materials")
    raw_material_ids = body.get("material_ids")

    # Normalisasi daftar bahan + kuantitas
    parsed_mats = []
    if isinstance(raw_materials, list) and raw_materials:
        for m in raw_materials:
            if not isinstance(m, dict):
                return None, err("Format bahan baku tidak valid.")
            mid = m.get("material_id")
            qty = m.get("quantity_needed", m.get("quantity", 1))
            try:
                mid = int(mid)
                qty = int(qty)
            except (TypeError, ValueError):
                return None, err("Data belum lengkap")
            if qty < 1:
                return None, err("Jumlah bahan per porsi minimal 1.")
            parsed_mats.append((mid, qty))
    elif isinstance(raw_material_ids, list) and raw_material_ids:
        for mid in raw_material_ids:
            try:
                parsed_mats.append((int(mid), 1))
            except (TypeError, ValueError):
                return None, err("Data belum lengkap")

    if not name or not description or raw_price in (None, "") or raw_stock in (None, "") or not parsed_mats:
        return None, err("Data belum lengkap")

    try:
        price = int(raw_price)
        stock = int(raw_stock)
    except (TypeError, ValueError):
        return None, err("Harga dan stok harus berupa angka.")

    if price <= 0:
        return None, err("Harga harus berupa angka lebih dari 0")
    if stock < 0:
        return None, err("Stok awal tidak valid")

    return {
        "name": name,
        "description": description,
        "category": category,
        "emoji": emoji,
        "image_url": image_url,
        "price": price,
        "stock": stock,
        "materials": dict(parsed_mats),
    }, None


def _check_menu_conflict(cur, data, menu_id=None):
    """Nama harus unik di antara menu aktif, dan semua bahan harus terdaftar."""
    cur.execute(
        """SELECT 1 FROM menu_items
           WHERE LOWER(name) = LOWER(%s) AND is_active AND menu_id IS DISTINCT FROM %s""",
        (data["name"], menu_id),
    )
    if cur.fetchone():
        return err("Nama menu sudah ada", 409)
    cur.execute(
        "SELECT COUNT(*) AS n FROM materials WHERE material_id = ANY(%s)",
        (list(data["materials"]),),
    )
    if cur.fetchone()["n"] != len(data["materials"]):
        return err("Bahan baku tidak ditemukan.", 404)
    return None


def _save_recipe(cur, menu_id, materials):
    cur.execute("DELETE FROM menu_materials WHERE menu_id = %s", (menu_id,))
    for material_id in sorted(materials):
        cur.execute(
            "INSERT INTO menu_materials (menu_id, material_id, quantity_needed) VALUES (%s, %s, %s)",
            (menu_id, material_id, materials[material_id]),
        )


@bp.post("/api/menu")
@login_required("employee")
def create_menu():
    body, e = json_body()
    if e:
        return e
    data, e = _parse_menu_form(body, with_stock=True)
    if e:
        return e

    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            conflict = _check_menu_conflict(cur, data)
            if conflict:
                return conflict
            cur.execute(
                """INSERT INTO menu_items (name, description, price, stock, category, emoji, image_url)
                   VALUES (%(name)s, %(description)s, %(price)s, %(stock)s, %(category)s, %(emoji)s,
                           %(image_url)s)
                   RETURNING menu_id""",
                data,
            )
            menu_id = cur.fetchone()["menu_id"]
            _save_recipe(cur, menu_id, data["materials"])
            item = _fetch_menu_row(cur, menu_id)
    except psycopg2.Error:
        return err("Gagal menyimpan menu baru.", 500)

    return ok({"item": item}, message="Menu berhasil ditambahkan."), 201


@bp.put("/api/menu/<int:menu_id>")
@login_required("employee")
def update_menu(menu_id):
    """Edit detail menu. Stok sengaja tidak diubah di sini (lihat PATCH .../stock) supaya form
    yang lama terbuka tidak menimpa stok yang sudah berkurang karena pesanan masuk."""
    body, e = json_body()
    if e:
        return e
    data, e = _parse_menu_form(body, with_stock=False)
    if e:
        return e

    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "SELECT 1 FROM menu_items WHERE menu_id = %s AND is_active FOR UPDATE", (menu_id,)
            )
            if not cur.fetchone():
                return err("Menu tidak ditemukan", 404)
            conflict = _check_menu_conflict(cur, data, menu_id)
            if conflict:
                return conflict
            cur.execute(
                """UPDATE menu_items
                   SET name = %(name)s, description = %(description)s, price = %(price)s,
                       category = %(category)s, emoji = %(emoji)s, image_url = %(image_url)s
                   WHERE menu_id = %(menu_id)s""",
                {**data, "menu_id": menu_id},
            )
            _save_recipe(cur, menu_id, data["materials"])
            item = _fetch_menu_row(cur, menu_id)
    except psycopg2.Error:
        return err("Gagal menyimpan perubahan menu.", 500)

    return ok({"item": item}, message="Menu berhasil diperbarui.")


@bp.patch("/api/menu/<int:menu_id>/stock")
@bp.put("/api/menu/<int:menu_id>/stock")
@login_required("employee")
def update_menu_stock(menu_id):
    body, e = json_body()
    if e:
        return e
    raw_stock = body.get("stock")
    if raw_stock in (None, ""):
        return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")
    try:
        new_stock = int(raw_stock)
    except (TypeError, ValueError):
        return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")
    if isinstance(raw_stock, bool) or new_stock < 0 or str(raw_stock).strip() != str(new_stock):
        try:
            if float(raw_stock) != new_stock or new_stock < 0:
                return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")
        except (TypeError, ValueError):
            return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")

    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute(
            "UPDATE menu_items SET stock = %s WHERE menu_id = %s AND is_active RETURNING menu_id",
            (new_stock, menu_id),
        )
        if not cur.fetchone():
            return err("Menu tidak ditemukan", 404)
        item = _fetch_menu_row(cur, menu_id)
    return ok({"item": item}, message="Stok berhasil diperbarui")


@bp.delete("/api/menu/<int:menu_id>")
@login_required("employee")
def delete_menu(menu_id):
    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute(
            "UPDATE menu_items SET is_active = FALSE WHERE menu_id = %s AND is_active RETURNING menu_id",
            (menu_id,),
        )
        if not cur.fetchone():
            return err("Menu tidak ditemukan", 404)
    return ok(message="Menu berhasil dihapus.")


# ================================================================ MATERIALS
@bp.get("/api/materials")
@login_required("employee")
def list_materials():
    with get_conn().cursor() as cur:
        cur.execute(
            """SELECT material_id, material_name, quantity, unit, last_updated
               FROM materials ORDER BY material_id"""
        )
        items = cur.fetchall()
    return ok({"materials": items})


@bp.post("/api/materials")
@login_required("employee")
def create_material():
    body, e = json_body()
    if e:
        return e
    name = str(body.get("material_name", "")).strip()
    unit = str(body.get("unit", "porsi")).strip() or "porsi"
    raw_qty = body.get("quantity")
    if not name or raw_qty in (None, ""):
        return err("Data belum lengkap")
    try:
        qty = int(raw_qty)
        if float(raw_qty) != qty or qty < 0:
            raise ValueError()
    except (TypeError, ValueError):
        return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")

    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                """INSERT INTO materials (material_name, quantity, unit)
                   VALUES (%s, %s, %s)
                   RETURNING material_id, material_name, quantity, unit, last_updated""",
                (name, qty, unit),
            )
            item = cur.fetchone()
    except psycopg2.errors.UniqueViolation:
        return err("Nama bahan baku sudah ada.", 409)
    return ok({"material": item}, message="Bahan baku berhasil ditambahkan."), 201


@bp.put("/api/materials/<int:material_id>")
@login_required("employee")
def set_material_quantity(material_id):
    body, e = json_body()
    if e:
        return e
    raw_qty = body.get("quantity")
    if raw_qty in (None, "") or isinstance(raw_qty, bool):
        return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")
    try:
        qty = int(raw_qty)
        if float(raw_qty) != qty or qty < 0:
            raise ValueError()
    except (TypeError, ValueError):
        return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")

    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute(
            """UPDATE materials SET quantity = %s, last_updated = now()
               WHERE material_id = %s
               RETURNING material_id, material_name, quantity, unit, last_updated""",
            (qty, material_id),
        )
        item = cur.fetchone()
    if not item:
        return err("Bahan baku tidak ditemukan", 404)
    return ok({"material": item}, message="Stok berhasil diperbarui")


@bp.patch("/api/materials/<int:material_id>/adjust")
@login_required("employee")
def adjust_material_quantity(material_id):
    body, e = json_body()
    if e:
        return e
    raw_delta = body.get("delta")
    if raw_delta in (None, "") or isinstance(raw_delta, bool):
        return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")
    try:
        delta = int(raw_delta)
        if float(raw_delta) != delta:
            raise ValueError()
    except (TypeError, ValueError):
        return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")

    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute("SELECT quantity FROM materials WHERE material_id = %s FOR UPDATE", (material_id,))
        row = cur.fetchone()
        if not row:
            return err("Bahan baku tidak ditemukan", 404)
        next_qty = row["quantity"] + delta
        if next_qty < 0:
            return err("Terjadi Kesalahan Tolong Masukan Data yang Valid.")
        cur.execute(
            """UPDATE materials SET quantity = %s, last_updated = now()
               WHERE material_id = %s
               RETURNING material_id, material_name, quantity, unit, last_updated""",
            (next_qty, material_id),
        )
        item = cur.fetchone()
    return ok({"material": item}, message="Stok berhasil diperbarui")


# ================================================================ ORDERS (Customer)
@bp.post("/api/orders")
@login_required("customer")
def create_order():
    body, e = json_body()
    if e:
        return e

    raw = body.get("items")
    if not isinstance(raw, list) or not raw:
        return err("Pilih minimal satu item menu.")

    merged_qty = {}
    notes_by_menu = {}
    for it in raw:
        if not isinstance(it, dict):
            return err("Format item tidak valid.")
        menu_id, qty = it.get("menu_id"), it.get("quantity")
        if not all(isinstance(v, int) and not isinstance(v, bool) for v in (menu_id, qty)) or qty < 1:
            return err("menu_id dan quantity harus bilangan bulat, quantity minimal 1.")
        merged_qty[menu_id] = merged_qty.get(menu_id, 0) + qty
        if merged_qty[menu_id] > MAX_QTY_PER_ITEM:
            return err(f"Maksimal {MAX_QTY_PER_ITEM} porsi per item.")
        note = str(it.get("note", "")).strip()
        if note:
            prev = notes_by_menu.get(menu_id, "")
            notes_by_menu[menu_id] = f"{prev}; {note}".strip("; ") if prev else note

    customer_id = g.user["user_id"]
    address = str(body.get("delivery_address", "")).strip()
    method = _norm_payment_method(body.get("payment_method"))

    if not address:
        return err("Alamat pengiriman wajib diisi")
    if method not in ("QRIS", "CASH"):
        return err("Metode pembayaran tidak valid")

    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            ids = sorted(merged_qty)
            cur.execute(
                """SELECT menu_id, name, price, stock FROM menu_items
                   WHERE menu_id = ANY(%s) AND is_active ORDER BY menu_id FOR UPDATE""",
                (ids,),
            )
            menu_map = {r["menu_id"]: r for r in cur.fetchall()}

            missing = [i for i in ids if i not in menu_map]
            if missing:
                return err("Ada menu yang tidak ditemukan.", 404, menu_ids=missing)

            short = [
                {"menu_id": i, "name": menu_map[i]["name"], "stok_tersedia": menu_map[i]["stock"]}
                for i in ids
                if menu_map[i]["stock"] < merged_qty[i]
            ]
            if short:
                return err("Stok tidak mencukupi.", 409, items=short)

            subtotal = sum(menu_map[i]["price"] * merged_qty[i] for i in ids)
            total = subtotal + DELIVERY_FEE

            cur.execute(
                """INSERT INTO orders (customer_id, subtotal, delivery_fee, total_price, delivery_address, status)
                   VALUES (%s, %s, %s, %s, %s, 'MENUNGGU') RETURNING order_id""",
                (customer_id, subtotal, DELIVERY_FEE, total, address),
            )
            order_id = cur.fetchone()["order_id"]

            for i in ids:
                cur.execute(
                    """INSERT INTO order_items (order_id, menu_id, name, quantity, unit_price, note)
                       VALUES (%s, %s, %s, %s, %s, %s)""",
                    (order_id, i, menu_map[i]["name"], merged_qty[i], menu_map[i]["price"], notes_by_menu.get(i, "")),
                )
                cur.execute(
                    "UPDATE menu_items SET stock = stock - %s WHERE menu_id = %s",
                    (merged_qty[i], i),
                )

            shortage = _consume_materials(cur, order_id, menu_map, merged_qty)
            if shortage:
                conn.rollback()  # batalkan order & pengurangan stok menu di atas
                return shortage

            cur.execute(
                "INSERT INTO order_status (order_id, status, updated_by) VALUES (%s, 'MENUNGGU', %s)",
                (order_id, customer_id),
            )
            # Simulasi: QRIS & Tunai keduanya mulai sebagai PENDING ("Belum Dibayar")
            cur.execute(
                "INSERT INTO payments (order_id, method, status) VALUES (%s, %s, 'PENDING')",
                (order_id, method),
            )
            _create_notification(
                cur,
                target="employee",
                title="Pesanan Baru Masuk",
                message=f"Pesanan #{order_id} dari {g.user['username']} menunggu konfirmasi.",
                order_id=order_id,
            )
            order = fetch_order(cur, order_id)
    except psycopg2.Error:
        return err("Gagal memproses pesanan", 500)

    return ok({"order": order}, message="Pesanan Berhasil Dibuat!"), 201


@bp.get("/api/orders")
@login_required("customer")
def list_my_orders():
    """?active=true|false — hanya pesanan milik customer yang login."""
    customer_id = g.user["user_id"]

    active_param = request.args.get("active", "").lower()
    sql = "SELECT order_id FROM orders WHERE customer_id = %s"
    params = [customer_id]
    if active_param in ("1", "true", "yes"):
        sql += " AND status <> ALL(%s)"
        params.append(list(FINAL_STATUSES))
    elif active_param in ("0", "false", "no"):
        sql += " AND status = ANY(%s)"
        params.append(list(FINAL_STATUSES))
    sql += " ORDER BY order_id DESC"

    with get_conn().cursor() as cur:
        cur.execute(sql, params)
        ids = [r["order_id"] for r in cur.fetchall()]
        orders = [fetch_order(cur, oid, customer_id=customer_id) for oid in ids]

    message = None
    if not orders:
        message = (
            "Tidak ada pesanan yang sedang diproses"
            if active_param in ("1", "true", "yes")
            else "Belum ada riwayat pesanan"
        )
    return ok({"orders": orders}, message=message)


@bp.get("/api/orders/<int:order_id>")
@login_required("customer")
def get_my_order(order_id):
    with get_conn().cursor() as cur:
        order = fetch_order(cur, order_id, customer_id=g.user["user_id"])
    if order is None:
        return err("Pesanan tidak ditemukan.", 404)
    return ok({"order": order})


@bp.post("/api/orders/<int:order_id>/pay")
@login_required()
def mark_order_paid(order_id):
    is_customer = g.user["role"] == "customer"

    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute(
            """SELECT o.order_id, o.customer_id, o.status, p.method, p.status AS pay_status
               FROM orders o JOIN payments p ON p.order_id = o.order_id
               WHERE o.order_id = %s FOR UPDATE""",
            (order_id,),
        )
        row = cur.fetchone()
        if not row or (is_customer and row["customer_id"] != g.user["user_id"]):
            return err("Pesanan tidak ditemukan.", 404)
        if is_customer and row["method"] != "QRIS":
            return err("Pembayaran tunai hanya dapat ditandai lunas oleh pegawai.", 403)
        if row["status"] == "DIBATALKAN":
            return err("Pembayaran tidak dapat diproses untuk pesanan yang dibatalkan.", 409)
        if row["pay_status"] == "PAID":
            order = fetch_order(cur, order_id)
            return ok({"order": order}, message="Pembayaran sudah lunas.")

        cur.execute(
            "UPDATE payments SET status = 'PAID', payment_date = now() WHERE order_id = %s",
            (order_id,),
        )
        msg = (
            f"Pembayaran simulasi QRIS untuk pesanan #{order_id} telah dikonfirmasi lunas."
            if is_customer
            else f"Pembayaran untuk pesanan #{order_id} telah ditandai lunas oleh pegawai."
        )
        _create_notification(
            cur,
            target="customer",
            user_id=row["customer_id"],
            title="Pembayaran Dikonfirmasi",
            message=msg,
            order_id=order_id,
        )
        order = fetch_order(cur, order_id)
    return ok({"order": order}, message="Pembayaran berhasil ditandai Lunas.")


# ================================================================ ORDERS (Employee)
@bp.get("/api/employee/orders")
@login_required("employee")
def list_orders():
    """?status=ALL (default) | MENUNGGU | DITERIMA | DIPROSES | DIKIRIM | SELESAI | DIBATALKAN"""
    status = request.args.get("status", "ALL").upper()
    if status != "ALL" and status not in STATUSES:
        return err(f"status harus ALL atau salah satu dari: {', '.join(STATUSES)}.")

    sql = "SELECT order_id FROM orders"
    params = []
    if status != "ALL":
        sql += " WHERE status = %s"
        params.append(status)
    sql += " ORDER BY order_id " + ("ASC" if status == "MENUNGGU" else "DESC") + " LIMIT 200"

    with get_conn().cursor() as cur:
        cur.execute(sql, params)
        ids = [r["order_id"] for r in cur.fetchall()]
        orders = [fetch_order(cur, oid) for oid in ids]

    message = "Belum ada pesanan baru." if (not orders and status == "MENUNGGU") else None
    return ok({"orders": orders}, message=message)


@bp.get("/api/employee/orders/<int:order_id>")
@login_required("employee")
def get_order(order_id):
    with get_conn().cursor() as cur:
        order = fetch_order(cur, order_id)
    if order is None:
        return err("Pesanan tidak ditemukan.", 404)
    return ok({"order": order})


@bp.post("/api/employee/orders/<int:order_id>/accept")
@login_required("employee")
def accept_order(order_id):
    employee_id = g.user["user_id"]

    conn = get_conn()
    with conn, conn.cursor() as cur:
        e_status = change_status(
            cur,
            order_id,
            "DITERIMA",
            employee_id,
            invalid_msg="Pesanan sudah diproses.",
            notif_title="Pesanan Diterima",
            notif_msg=f"Pesanan #{order_id} telah diterima oleh warkop.",
        )
        if e_status:
            return e_status
        order = fetch_order(cur, order_id)
    return ok({"order": order}, message="Pesanan diterima.")


@bp.patch("/api/employee/orders/<int:order_id>/status")
@login_required("employee")
def update_status(order_id):
    body, e = json_body()
    if e:
        return e
    new_status = str(body.get("status", "")).strip().upper()
    employee_id = g.user["user_id"]

    conn = get_conn()
    with conn, conn.cursor() as cur:
        e_status = change_status(cur, order_id, new_status, employee_id)
        if e_status:
            return e_status
        order = fetch_order(cur, order_id)
    return ok({"order": order}, message="Status pesanan berhasil diperbarui.")


# ================================================================ REPORTS (Employee)
@bp.get("/api/employee/reports/daily")
@login_required("employee")
def daily_report():
    """Laporan transaksi satu hari (WIB) berdasarkan tanggal pesanan dibuat. Default: hari ini.

    Pendapatan hanya dihitung dari pesanan yang SELESAI dan pembayarannya PAID.
    """
    raw_date = request.args.get("date", "").strip()
    day = None
    if raw_date:
        try:
            day = datetime.strptime(raw_date, "%Y-%m-%d").date()
        except ValueError:
            return err("Format tanggal harus YYYY-MM-DD.")

    with get_conn().cursor() as cur:
        if day is None:
            cur.execute("SELECT (now() AT TIME ZONE %s)::date AS today", (REPORT_TIMEZONE,))
            day = cur.fetchone()["today"]
        cur.execute(
            """SELECT o.order_id, o.order_date, o.status, o.subtotal, o.delivery_fee, o.total_price,
                      u.nama AS customer_nama, p.method, p.status AS payment_status
               FROM orders o
               JOIN users u ON u.user_id = o.customer_id
               JOIN payments p ON p.order_id = o.order_id
               WHERE o.order_date >= %(day)s::date::timestamp AT TIME ZONE %(tz)s
                 AND o.order_date < (%(day)s::date + 1)::timestamp AT TIME ZONE %(tz)s
               ORDER BY o.order_date, o.order_id""",
            {"day": day, "tz": REPORT_TIMEZONE},
        )
        orders = cur.fetchall()
        cur.execute(
            """SELECT order_id, name, quantity, quantity * unit_price AS subtotal
               FROM order_items WHERE order_id = ANY(%s) ORDER BY item_id""",
            ([o["order_id"] for o in orders],),
        )
        items = cur.fetchall()

    items_by_order = {}
    for item in items:
        items_by_order.setdefault(item["order_id"], []).append(item)

    summary = {
        "total_orders": len(orders),
        "completed_orders": sum(o["status"] == "SELESAI" for o in orders),
        "cancelled_orders": sum(o["status"] == "DIBATALKAN" for o in orders),
        "active_orders": sum(o["status"] not in FINAL_STATUSES for o in orders),
        "paid_orders": 0,  # pesanan yang dihitung sebagai pendapatan
        "revenue": 0,
        "menu_revenue": 0,
        "delivery_revenue": 0,
        "refunded_orders": sum(o["payment_status"] == "REFUNDED" for o in orders),
        "refunded_amount": sum(o["total_price"] for o in orders if o["payment_status"] == "REFUNDED"),
    }
    methods = {m: {"method": m, "orders": 0, "revenue": 0} for m in ("QRIS", "CASH")}
    menus = {}
    transactions = []
    for o in orders:
        order_items = items_by_order.get(o["order_id"], [])
        counted = o["status"] == "SELESAI" and o["payment_status"] == "PAID"
        if counted:
            summary["paid_orders"] += 1
            summary["revenue"] += o["total_price"]
            summary["menu_revenue"] += o["subtotal"]
            summary["delivery_revenue"] += o["delivery_fee"]
            methods[o["method"]]["orders"] += 1
            methods[o["method"]]["revenue"] += o["total_price"]
            for item in order_items:
                menu = menus.setdefault(item["name"], {"name": item["name"], "quantity": 0, "revenue": 0})
                menu["quantity"] += item["quantity"]
                menu["revenue"] += item["subtotal"]
        transactions.append(
            {
                "order_id": o["order_id"],
                "order_date": o["order_date"].isoformat(),
                "customer_name": o["customer_nama"],
                "items": [{"name": i["name"], "quantity": i["quantity"]} for i in order_items],
                "status": o["status"],
                "payment_method": o["method"],
                "payment_status": o["payment_status"],
                "total_price": o["total_price"],
                "counted": counted,
            }
        )

    top_menus = sorted(menus.values(), key=lambda m: (-m["quantity"], -m["revenue"], m["name"]))
    return ok(
        {
            "report": {
                "date": day.isoformat(),
                "timezone": REPORT_TIMEZONE,
                "summary": summary,
                "payment_methods": list(methods.values()),
                "top_menus": top_menus[:TOP_MENU_LIMIT],
                "transactions": transactions,
            }
        }
    )


# ================================================================ FEEDBACK
@bp.post("/api/feedback")
@login_required("customer")
def create_feedback():
    body, e = json_body()
    if e:
        return e
    order_id = body.get("order_id")
    customer_id = g.user["user_id"]
    message = str(body.get("message", "")).strip()
    raw_rating = body.get("rating")

    if not message:
        return err("Ulasan tidak boleh kosong.")
    try:
        rating = int(raw_rating)
    except (TypeError, ValueError):
        return err("Rating harus 1 sampai 5")
    if rating < 1 or rating > 5:
        return err("Rating harus 1 sampai 5")
    if not isinstance(order_id, int):
        return err("Data pesanan tidak valid.")

    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                """SELECT o.status, o.customer_id, u.username
                   FROM orders o JOIN users u ON u.user_id = o.customer_id
                   WHERE o.order_id = %s""",
                (order_id,),
            )
            order = cur.fetchone()
            if not order:
                return err("Pesanan tidak ditemukan", 404)
            if order["customer_id"] != customer_id:
                return err("Anda tidak berhak mengulas pesanan ini.", 403)
            if order["status"] != "SELESAI":
                return err("Ulasan hanya untuk pesanan yang sudah selesai", 409)

            cur.execute(
                """INSERT INTO feedbacks (order_id, customer_id, customer_name, rating, message)
                   VALUES (%s, %s, %s, %s, %s)
                   RETURNING feedback_id, order_id, customer_id, customer_name, rating, message, created_at""",
                (order_id, customer_id, order["username"], rating, message),
            )
            fb = cur.fetchone()
    except psycopg2.errors.UniqueViolation:
        return err("Pesanan ini sudah diberi ulasan", 409)

    return ok({"feedback": fb}, message="Terima kasih atas ulasannya."), 201


@bp.get("/api/feedback")
@login_required()
def list_feedback():
    """Customer hanya melihat ulasannya sendiri; pegawai melihat semua (opsional ?customer_id=)."""
    if g.user["role"] == "customer":
        customer_id = g.user["user_id"]
    else:
        customer_id = request.args.get("customer_id", type=int)
    sql = """SELECT feedback_id, order_id, customer_id, customer_name, rating, message, created_at
             FROM feedbacks"""
    params = []
    if customer_id:
        sql += " WHERE customer_id = %s"
        params.append(customer_id)
    sql += " ORDER BY feedback_id DESC"
    with get_conn().cursor() as cur:
        cur.execute(sql, params)
        rows = cur.fetchall()
    return ok({"feedbacks": rows})


@bp.get("/api/feedback/summary")
@login_required("employee")
def feedback_summary():
    with get_conn().cursor() as cur:
        cur.execute(
            """SELECT feedback_id, order_id, customer_id, customer_name, rating, message, created_at
               FROM feedbacks ORDER BY feedback_id DESC"""
        )
        rows = cur.fetchall()
    total = len(rows)
    average = round(sum(r["rating"] for r in rows) / total, 1) if total else 0
    distribution = [
        {"star": star, "count": sum(1 for r in rows if r["rating"] == star)}
        for star in (5, 4, 3, 2, 1)
    ]
    return ok({"total": total, "average": average, "distribution": distribution, "latest": rows[:10]})


# ================================================================ NOTIFICATIONS
def _notification_scope():
    """Filter SQL + parameter: pegawai berbagi satu kotak masuk, customer hanya miliknya."""
    if g.user["role"] == "employee":
        return "target = 'employee'", ()
    return "target = 'customer' AND user_id = %s", (g.user["user_id"],)


@bp.get("/api/notifications")
@login_required()
def list_notifications():
    scope, params = _notification_scope()
    with get_conn().cursor() as cur:
        cur.execute(
            f"""SELECT notif_id, target, user_id, title, message, order_id, is_read, created_at
                FROM notifications WHERE {scope} ORDER BY notif_id DESC LIMIT 100""",
            params,
        )
        rows = cur.fetchall()
    return ok({"notifications": rows})


@bp.patch("/api/notifications/<int:notif_id>/read")
@login_required()
def mark_notification_read(notif_id):
    scope, params = _notification_scope()
    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute(
            f"UPDATE notifications SET is_read = TRUE WHERE notif_id = %s AND {scope}",
            (notif_id, *params),
        )
        if cur.rowcount == 0:
            return err("Notifikasi tidak ditemukan.", 404)
    return ok(message="Notifikasi ditandai dibaca.")


@bp.post("/api/notifications/read-all")
@login_required()
def mark_all_notifications_read():
    scope, params = _notification_scope()
    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute(f"UPDATE notifications SET is_read = TRUE WHERE {scope}", params)
    return ok(message="Semua notifikasi ditandai dibaca.")


@bp.delete("/api/notifications")
@login_required()
def clear_notifications():
    scope, params = _notification_scope()
    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute(f"DELETE FROM notifications WHERE {scope}", params)
    return ok(message="Notifikasi berhasil dihapus.")
