import subprocess
import sys
from pathlib import Path

import pytest

import core
from app import app as flask_app

PUBLIC = {
    ("GET", "/api/health"),
    ("GET", "/api/menu"),
    ("GET", "/api/menu/<int:menu_id>"),
    ("POST", "/api/auth/login"),
    ("POST", "/api/auth/register"),
    ("POST", "/api/auth/logout"),
}
EMPLOYEE_ONLY = [
    ("POST", "/api/menu"),
    ("PUT", "/api/menu/1"),
    ("PATCH", "/api/menu/1/stock"),
    ("DELETE", "/api/menu/1"),
    ("GET", "/api/materials"),
    ("POST", "/api/materials"),
    ("PUT", "/api/materials/1"),
    ("PATCH", "/api/materials/1/adjust"),
    ("GET", "/api/employee/orders"),
    ("GET", "/api/employee/orders/1"),
    ("POST", "/api/employee/orders/1/accept"),
    ("PATCH", "/api/employee/orders/1/status"),
    ("GET", "/api/employee/reports/daily"),
    ("GET", "/api/feedback/summary"),
]


def test_app_py_bisa_dijalankan_langsung():
    """Regresi: `python backend/app.py` dulu gagal dengan ImportError (circular import)."""
    app_py = Path(core.__file__).with_name("app.py")
    code = (
        "import flask, runpy, sys; flask.Flask.run = lambda *a, **k: print('SERVER JALAN');"
        f"sys.path.insert(0, {str(app_py.parent)!r}); runpy.run_path({str(app_py)!r}, run_name='__main__')"
    )
    res = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=30)
    assert "SERVER JALAN" in res.stdout, res.stderr


def test_semua_route_non_publik_wajib_login(client):
    checked = 0
    for rule in flask_app.url_map.iter_rules():
        if not rule.rule.startswith("/api/"):
            continue
        for method in rule.methods - {"HEAD", "OPTIONS"}:
            if (method, rule.rule) in PUBLIC:
                continue
            url = rule.rule
            for arg in rule.arguments:
                url = url.replace(f"<int:{arg}>", "1")
            res = client.open(url, method=method, json={})
            assert res.status_code == 401, f"{method} {url} -> {res.status_code}"
            checked += 1
    assert checked >= 20


@pytest.mark.parametrize("method,url", EMPLOYEE_ONLY)
def test_customer_ditolak_di_fitur_pegawai(client, budi, method, url):
    assert client.open(url, method=method, json={}, headers=budi).status_code == 403


def test_pegawai_dapat_membuka_fitur_pegawai(client, pegawai):
    for url in ("/api/materials", "/api/employee/orders", "/api/feedback/summary"):
        assert client.get(url, headers=pegawai).status_code == 200


def test_login_salah_password(client):
    res = client.post("/api/auth/login", json={"username": "pegawai", "password": "salah"})
    assert res.status_code == 401
    assert "token" not in res.get_json()


def test_login_peran_tidak_sesuai(client):
    body = {"username": "customer", "password": "customer123", "role": "employee"}
    assert client.post("/api/auth/login", json=body).status_code == 403


def test_register_selalu_menjadi_customer(client):
    body = {"username": "baru", "email": "b@mail.com", "phone": "08", "password": "rahasia", "role": "pegawai"}
    data = client.post("/api/auth/register", json=body).get_json()
    assert data["user"]["role"] == "customer"
    headers = {"Authorization": f"Bearer {data['token']}"}
    assert client.get("/api/orders", headers=headers).status_code == 200
    assert client.get("/api/materials", headers=headers).status_code == 403


def test_token_diubah_ditolak(client, budi):
    head, _, tail = budi["Authorization"].rpartition(".")
    for value in (f"{head}.x{tail}", "Bearer ngawur", "Bearer", "Basic abc"):
        assert client.get("/api/orders", headers={"Authorization": value}).status_code == 401


def test_token_kedaluwarsa_ditolak(client, budi, monkeypatch):
    monkeypatch.setattr(core, "TOKEN_MAX_AGE", -1)
    assert client.get("/api/orders", headers=budi).status_code == 401


def test_reset_password_publik_sudah_ditutup(client, login):
    """Regresi: password pegawai dulu bisa direset hanya dengan username + nama."""
    body = {"username": "pegawai", "nama": "Pak Joko", "new_password": "Baru#12345"}
    assert client.post("/api/auth/forgot-password", json=body).status_code == 404
    login("pegawai", "pegawai123")


def test_ganti_password_menghanguskan_token_lama(client, budi, login):
    url = "/api/users/3/password"
    salah = {"old_password": "salah", "new_password": "Baru#12345"}
    assert client.put(url, json=salah, headers=budi).status_code == 400
    res = client.put(url, json={**salah, "old_password": "customer123"}, headers=budi)
    assert res.status_code == 200
    assert client.get("/api/orders", headers=budi).status_code == 401
    baru = {"Authorization": f"Bearer {res.get_json()['token']}"}
    assert client.get("/api/orders", headers=baru).status_code == 200
    login("customer", "Baru#12345")


def test_akun_orang_lain_tidak_bisa_diakses(client, budi):
    assert client.get("/api/users/3", headers=budi).status_code == 200
    assert client.get("/api/users/1", headers=budi).status_code == 403
    body = {"old_password": "pegawai123", "new_password": "Baru#12345"}
    assert client.put("/api/users/1/password", json=body, headers=budi).status_code == 403
    assert client.put("/api/users/1/profile-image", json={"profile_url": "x"}, headers=budi).status_code == 403
