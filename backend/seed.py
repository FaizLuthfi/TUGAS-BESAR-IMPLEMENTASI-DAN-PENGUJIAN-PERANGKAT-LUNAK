# Jalankan: python backend/seed.py
# Membuat tabel (schema.sql) + akun demo + bahan baku + menu contoh secara idempotent.
from pathlib import Path
import os
import psycopg2
from dotenv import load_dotenv
from werkzeug.security import generate_password_hash

load_dotenv(Path(__file__).parent / ".env")

DATABASE_URL = os.environ.get("DATABASE_URL")
DB_HOST = os.environ.get("DB_HOST", "localhost")
DB_PORT = int(os.environ.get("DB_PORT", "5432"))
DB_NAME = os.environ.get("DB_NAME", "warkop99")
DB_USER = os.environ.get("DB_USER", "postgres")
DB_PASS = os.environ.get("DB_PASS", "postgres")


def connect():
    if DATABASE_URL:
        return psycopg2.connect(DATABASE_URL)
    return psycopg2.connect(
        host=DB_HOST, port=DB_PORT, database=DB_NAME, user=DB_USER, password=DB_PASS
    )


def main():
    schema_sql = (Path(__file__).parent / "schema.sql").read_text(encoding="utf-8")
    conn = connect()
    with conn, conn.cursor() as cur:
        cur.execute(schema_sql)

        # Akun demo
        users = [
            ("Pak Joko", "pegawai", "pegawai@warkop99.id", "081111111111", "pegawai123", "pegawai", "Kasir"),
            ("Mbak Rina", "rina", "rina@warkop99.id", "081222222222", "rina123", "pegawai", "Barista"),
            ("Budi", "customer", "budi@mail.com", "081234567890", "customer123", "customer", "Customer"),
            ("Sari", "sari", "sari@mail.com", "081298765432", "sari123", "customer", "Customer"),
        ]
        for nama, username, email, phone, raw_pw, role, job_role in users:
            cur.execute(
                """INSERT INTO users (nama, username, email, phone, password_hash, role, job_role)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)
                   ON CONFLICT (username) DO NOTHING""",
                (nama, username, email, phone, generate_password_hash(raw_pw), role, job_role),
            )

        # Bahan baku contoh
        materials = [
            ("Biji Kopi", 40, "porsi"),
            ("Susu Cair", 30, "porsi"),
            ("Mie Instan", 25, "bungkus"),
            ("Telur", 4, "butir"),
            ("Roti Tawar", 20, "lembar"),
            ("Teh Celup", 35, "kantong"),
            ("Nasi Putih", 3, "porsi"),
            ("Cokelat Bubuk", 15, "porsi"),
        ]
        mat_ids = {}
        for mname, qty, unit in materials:
            cur.execute(
                """INSERT INTO materials (material_name, quantity, unit)
                   VALUES (%s, %s, %s)
                   ON CONFLICT (material_name) DO UPDATE SET material_name = EXCLUDED.material_name
                   RETURNING material_id""",
                (mname, qty, unit),
            )
            mat_ids[mname] = cur.fetchone()[0]

        # Menu contoh (hanya jika kosong)
        cur.execute("SELECT COUNT(*) FROM menu_items")
        if cur.fetchone()[0] == 0:
            menus = [
                ("Kopi Susu", "Kopi robusta dengan susu segar dan gula aren.", 15000, 30, "Minuman", "☕", ["Biji Kopi", "Susu Cair"]),
                ("Indomie Goreng Telur", "Indomie goreng dengan telur mata sapi.", 13000, 20, "Makanan", "🍜", ["Mie Instan", "Telur"]),
                ("Roti Bakar Cokelat", "Roti bakar tebal dengan selai cokelat dan keju.", 12000, 15, "Makanan", "🍞", ["Roti Tawar", "Cokelat Bubuk"]),
                ("Teh Tarik", "Teh pekat dengan susu, ditarik hingga berbusa.", 10000, 25, "Minuman", "🫖", ["Teh Celup", "Susu Cair"]),
                ("Nasi Goreng Warkop", "Nasi goreng bumbu khas dengan telur dan kerupuk.", 18000, 3, "Makanan", "🍛", ["Nasi Putih", "Telur"]),
                ("Kopi Hitam", "Kopi tubruk tanpa gula, pahit mantap.", 8000, 40, "Minuman", "🫘", ["Biji Kopi"]),
                ("Es Cokelat", "Cokelat dingin dengan susu dan es batu.", 14000, 0, "Minuman", "🧋", ["Cokelat Bubuk", "Susu Cair"]),
            ]
            for name, desc, price, stock, cat, emoji, mat_names in menus:
                cur.execute(
                    """INSERT INTO menu_items (name, description, price, stock, category, emoji)
                       VALUES (%s, %s, %s, %s, %s, %s) RETURNING menu_id""",
                    (name, desc, price, stock, cat, emoji),
                )
                mid = cur.fetchone()[0]
                for mn in mat_names:
                    cur.execute(
                        """INSERT INTO menu_materials (menu_id, material_id, quantity_needed)
                           VALUES (%s, %s, 1) ON CONFLICT DO NOTHING""",
                        (mid, mat_ids[mn]),
                    )

    conn.close()
    print("Seed selesai. Akun demo: customer/customer123 & pegawai/pegawai123")


if __name__ == "__main__":
    main()
