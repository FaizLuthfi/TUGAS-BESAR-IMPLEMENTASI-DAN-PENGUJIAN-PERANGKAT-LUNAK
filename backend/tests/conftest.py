"""Pengujian API memakai PostgreSQL sungguhan. Database uji DIKOSONGKAN setiap test.

    TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/warkop99_test pytest backend/tests
"""

import os
import sys
from pathlib import Path

import pytest
from werkzeug.security import generate_password_hash
from psycopg2.extensions import parse_dsn

URL = os.environ.get("TEST_DATABASE_URL")
if not URL:
    pytest.exit("Atur TEST_DATABASE_URL ke database khusus pengujian.", returncode=2)
if "test" not in parse_dsn(URL).get("dbname", ""):
    pytest.exit("Nama database uji harus mengandung 'test' karena isinya akan dihapus.", returncode=2)

os.environ["DATABASE_URL"] = URL
os.environ["SECRET_KEY"] = "kunci-khusus-pengujian"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import seed  # noqa: E402
from app import app as flask_app  # noqa: E402

# Hash murah khusus pengujian: akun demo dibuat ulang di setiap test.
seed.generate_password_hash = lambda pw: generate_password_hash(pw, method="pbkdf2:sha256:1")

TABLES = (
    "notifications, feedbacks, payments, order_status, order_materials, order_items, orders, "
    "menu_materials, menu_items, materials, users"
)


@pytest.fixture(autouse=True)
def database():
    conn = seed.connect()
    with conn, conn.cursor() as cur:
        cur.execute((Path(seed.__file__).parent / "schema.sql").read_text(encoding="utf-8"))
        cur.execute(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE")
    conn.close()
    seed.main()


@pytest.fixture
def client():
    return flask_app.test_client()


@pytest.fixture
def login(client):
    def _login(username, password):
        res = client.post("/api/auth/login", json={"username": username, "password": password})
        assert res.status_code == 200, res.get_json()
        return {"Authorization": f"Bearer {res.get_json()['token']}"}

    return _login


@pytest.fixture
def pegawai(login):
    return login("pegawai", "pegawai123")


@pytest.fixture
def budi(login):
    return login("customer", "customer123")


@pytest.fixture
def sari(login):
    return login("sari", "sari123")


@pytest.fixture
def pesan(client):
    """Buat pesanan dan kembalikan datanya."""

    def _pesan(headers, method="QRIS", **extra):
        body = {
            "delivery_address": "Jl. Telekomunikasi 1",
            "payment_method": method,
            "items": [{"menu_id": 1, "quantity": 2}],
            **extra,
        }
        res = client.post("/api/orders", json=body, headers=headers)
        assert res.status_code == 201, res.get_json()
        return res.get_json()["order"]

    return _pesan
