"""
routes.py — logika bisnis Warkop99:
  Menu          : GET/POST /api/menu, GET /api/menu/<id>, PATCH /api/menu/<id>/stock, DELETE /api/menu/<id>
  Materials     : GET/POST /api/materials, PUT /api/materials/<id>, PATCH /api/materials/<id>/adjust
  Orders        : POST /api/orders, GET /api/orders, GET /api/orders/<id>, POST /api/orders/<id>/pay
                  GET /api/employee/orders, GET /api/employee/orders/<id>,
                  POST /api/employee/orders/<id>/accept, PATCH /api/employee/orders/<id>/status
  Feedback      : POST /api/feedback, GET /api/feedback, GET /api/feedback/summary
  Notifications : GET /api/notifications, PATCH /api/notifications/<id>/read,
                  POST /api/notifications/read-all, DELETE /api/notifications
"""

import psycopg2
from flask import Blueprint, request
from app import get_conn, ok, err, json_body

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


def _fetch_menu_row(cur, menu_id):
    cur.execute(
        """SELECT menu_id, name, description, price, stock, category, emoji, image_url,
                  (stock > 0) AS tersedia
           FROM menu_items WHERE menu_id = %s AND is_active""",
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
            """SELECT material_id, quantity_needed FROM menu_materials
               WHERE menu_id = %s ORDER BY material_id""",
            (oi["menu_id"],),
        )
        for rel in cur.fetchall():
            cur.execute(
                """UPDATE materials
                   SET quantity = quantity + %s, last_updated = now()
                   WHERE material_id = %s""",
                (rel["quantity_needed"] * oi["quantity"], rel["material_id"]),
            )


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

    cur.execute(
        "UPDATE orders SET status = %s, employee_id = COALESCE(employee_id, %s) WHERE order_id = %s",
        (new_status, employee_id, order_id),
    )
    cur.execute(
        "INSERT INTO order_status (order_id, status, updated_by) VALUES (%s, %s, %s)",
        (order_id, new_status, employee_id),
    )

    if new_status == "DIBATALKAN":
        _restore_order_stock(cur, order_id)
        cur.execute(
            "UPDATE payments SET status = 'CANCELLED' WHERE order_id = %s AND status = 'PENDING'",
            (order_id,),
        )

    label = STATUS_LABELS.get(new_status, new_status)
    _create_notification(
        cur,
        target="customer",
        user_id=row["customer_id"],
        title=notif_title or "Status Pesanan Diperbarui",
        message=notif_msg or f'Pesanan #{order_id} sekarang berstatus "{label}".',
        order_id=order_id,
    )
    return None


# ================================================================ MENU
@bp.get("/api/menu")
def list_menu():
    with get_conn().cursor() as cur:
        cur.execute(
            """SELECT menu_id, name, description, price, stock, category, emoji, image_url,
                      (stock > 0) AS tersedia
               FROM menu_items WHERE is_active ORDER BY menu_id"""
        )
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


@bp.post("/api/menu")
def create_menu():
    body, e = json_body()
    if e:
        return e

    name = str(body.get("name", "")).strip()
    description = str(body.get("description", "")).strip()
    category = str(body.get("category", "Makanan")).strip() or "Makanan"
    emoji = str(body.get("emoji", "")).strip() or ("🥤" if category == "Minuman" else "🍽️")
    image_url = body.get("image_url") or None
    raw_price = body.get("price")
    raw_stock = body.get("stock", 0)
    raw_materials = body.get("materials")
    raw_material_ids = body.get("material_ids")

    # Normalisasi daftar bahan + kuantitas
    parsed_mats = []
    if isinstance(raw_materials, list) and raw_materials:
        for m in raw_materials:
            if not isinstance(m, dict):
                return err("Format bahan baku tidak valid.")
            mid = m.get("material_id")
            qty = m.get("quantity_needed", m.get("quantity", 1))
            try:
                mid = int(mid)
                qty = int(qty)
            except (TypeError, ValueError):
                return err("Data belum lengkap")
            if qty < 1:
                return err("Jumlah bahan per porsi minimal 1.")
            parsed_mats.append((mid, qty))
    elif isinstance(raw_material_ids, list) and raw_material_ids:
        for mid in raw_material_ids:
            try:
                parsed_mats.append((int(mid), 1))
            except (TypeError, ValueError):
                return err("Data belum lengkap")

    if not name or not description or raw_price in (None, "") or raw_stock in (None, "") or not parsed_mats:
        return err("Data belum lengkap")

    try:
        price = int(raw_price)
        stock = int(raw_stock)
    except (TypeError, ValueError):
        return err("Harga dan stok harus berupa angka.")

    if price <= 0:
        return err("Harga harus berupa angka lebih dari 0")
    if stock < 0:
        return err("Stok awal tidak valid")

    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "SELECT 1 FROM menu_items WHERE LOWER(name) = LOWER(%s) AND is_active",
                (name,),
            )
            if cur.fetchone():
                return err("Nama menu sudah ada", 409)

            cur.execute(
                """INSERT INTO menu_items (name, description, price, stock, category, emoji, image_url)
                   VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING menu_id""",
                (name, description, price, stock, category, emoji, image_url),
            )
            menu_id = cur.fetchone()["menu_id"]

            for mid, qty in parsed_mats:
                cur.execute(
                    """INSERT INTO menu_materials (menu_id, material_id, quantity_needed)
                       VALUES (%s, %s, %s)
                       ON CONFLICT (menu_id, material_id)
                       DO UPDATE SET quantity_needed = EXCLUDED.quantity_needed""",
                    (menu_id, mid, qty),
                )
            item = _fetch_menu_row(cur, menu_id)
    except psycopg2.Error:
        return err("Gagal menyimpan menu baru.", 500)

    return ok({"item": item}, message="Menu berhasil ditambahkan."), 201


@bp.patch("/api/menu/<int:menu_id>/stock")
@bp.put("/api/menu/<int:menu_id>/stock")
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
def list_materials():
    with get_conn().cursor() as cur:
        cur.execute(
            """SELECT material_id, material_name, quantity, unit, last_updated
               FROM materials ORDER BY material_id"""
        )
        items = cur.fetchall()
    return ok({"materials": items})


@bp.post("/api/materials")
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

    customer_id = body.get("customer_id")
    address = str(body.get("delivery_address", "")).strip()
    method = _norm_payment_method(body.get("payment_method"))

    if not isinstance(customer_id, int):
        return err("customer_id wajib diisi.")
    if not address:
        return err("Alamat pengiriman wajib diisi")
    if method not in ("QRIS", "CASH"):
        return err("Metode pembayaran tidak valid")

    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("SELECT username FROM users WHERE user_id = %s", (customer_id,))
            cust = cur.fetchone()
            if not cust:
                return err("Akun customer tidak ditemukan.", 404)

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
                cur.execute(
                    "SELECT material_id, quantity_needed FROM menu_materials WHERE menu_id = %s",
                    (i,),
                )
                for rel in cur.fetchall():
                    cur.execute(
                        """UPDATE materials
                           SET quantity = GREATEST(0, quantity - %s), last_updated = now()
                           WHERE material_id = %s""",
                        (rel["quantity_needed"] * merged_qty[i], rel["material_id"]),
                    )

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
                message=f"Pesanan #{order_id} dari {cust['username']} menunggu konfirmasi.",
                order_id=order_id,
            )
            order = fetch_order(cur, order_id)
    except psycopg2.Error:
        return err("Gagal memproses pesanan", 500)

    return ok({"order": order}, message="Pesanan Berhasil Dibuat!"), 201


@bp.get("/api/orders")
def list_my_orders():
    """?customer_id=<id>&active=true|false"""
    customer_id = request.args.get("customer_id", type=int)
    if not customer_id:
        return err("customer_id wajib disertakan.")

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
def get_my_order(order_id):
    customer_id = request.args.get("customer_id", type=int)
    with get_conn().cursor() as cur:
        order = fetch_order(cur, order_id, customer_id=customer_id)
    if order is None:
        return err("Pesanan tidak ditemukan.", 404)
    return ok({"order": order})


@bp.post("/api/orders/<int:order_id>/pay")
def mark_order_paid(order_id):
    body, _ = json_body()
    actor = str((body or {}).get("actor", "customer")).lower()

    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute(
            """SELECT o.order_id, o.customer_id, o.status, p.method, p.status AS pay_status
               FROM orders o JOIN payments p ON p.order_id = o.order_id
               WHERE o.order_id = %s FOR UPDATE""",
            (order_id,),
        )
        row = cur.fetchone()
        if not row:
            return err("Pesanan tidak ditemukan.", 404)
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
            if actor == "customer"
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
def get_order(order_id):
    with get_conn().cursor() as cur:
        order = fetch_order(cur, order_id)
    if order is None:
        return err("Pesanan tidak ditemukan.", 404)
    return ok({"order": order})


@bp.post("/api/employee/orders/<int:order_id>/accept")
def accept_order(order_id):
    body, e = json_body()
    if e:
        return e
    employee_id = body.get("employee_id")
    if not isinstance(employee_id, int):
        return err("employee_id wajib diisi.")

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
def update_status(order_id):
    body, e = json_body()
    if e:
        return e
    new_status = str(body.get("status", "")).strip().upper()
    employee_id = body.get("employee_id")
    if not isinstance(employee_id, int):
        return err("employee_id wajib diisi.")

    conn = get_conn()
    with conn, conn.cursor() as cur:
        e_status = change_status(cur, order_id, new_status, employee_id)
        if e_status:
            return e_status
        order = fetch_order(cur, order_id)
    return ok({"order": order}, message="Status pesanan berhasil diperbarui.")


# ================================================================ FEEDBACK
@bp.post("/api/feedback")
def create_feedback():
    body, e = json_body()
    if e:
        return e
    order_id = body.get("order_id")
    customer_id = body.get("customer_id")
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
    if not isinstance(order_id, int) or not isinstance(customer_id, int):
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
def list_feedback():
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
@bp.get("/api/notifications")
def list_notifications():
    target = str(request.args.get("target", "customer")).lower()
    user_id = request.args.get("user_id", type=int)
    if target not in ("customer", "employee"):
        return err("target harus customer atau employee.")

    if target == "employee":
        sql = """SELECT notif_id, target, user_id, title, message, order_id, is_read, created_at
                 FROM notifications WHERE target = 'employee'
                 ORDER BY notif_id DESC LIMIT 100"""
        params = []
    else:
        sql = """SELECT notif_id, target, user_id, title, message, order_id, is_read, created_at
                 FROM notifications WHERE target = 'customer' AND (user_id IS NULL OR user_id = %s)
                 ORDER BY notif_id DESC LIMIT 100"""
        params = [user_id]

    with get_conn().cursor() as cur:
        cur.execute(sql, params)
        rows = cur.fetchall()
    return ok({"notifications": rows})


@bp.patch("/api/notifications/<int:notif_id>/read")
def mark_notification_read(notif_id):
    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute("UPDATE notifications SET is_read = TRUE WHERE notif_id = %s", (notif_id,))
    return ok(message="Notifikasi ditandai dibaca.")


@bp.post("/api/notifications/read-all")
def mark_all_notifications_read():
    body, e = json_body()
    if e:
        return e
    target = str(body.get("target", "customer")).lower()
    user_id = body.get("user_id")
    conn = get_conn()
    with conn, conn.cursor() as cur:
        if target == "employee":
            cur.execute("UPDATE notifications SET is_read = TRUE WHERE target = 'employee'")
        else:
            cur.execute(
                "UPDATE notifications SET is_read = TRUE WHERE target = 'customer' AND (user_id IS NULL OR user_id = %s)",
                (user_id,),
            )
    return ok(message="Semua notifikasi ditandai dibaca.")


@bp.delete("/api/notifications")
def clear_notifications():
    target = str(request.args.get("target", "customer")).lower()
    user_id = request.args.get("user_id", type=int)
    conn = get_conn()
    with conn, conn.cursor() as cur:
        if target == "employee":
            cur.execute("DELETE FROM notifications WHERE target = 'employee'")
        else:
            cur.execute(
                "DELETE FROM notifications WHERE target = 'customer' AND (user_id IS NULL OR user_id = %s)",
                (user_id,),
            )
    return ok(message="Notifikasi berhasil dihapus.")
