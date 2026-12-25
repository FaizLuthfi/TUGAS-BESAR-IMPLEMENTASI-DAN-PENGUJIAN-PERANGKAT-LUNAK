"""Stok bahan & menu. Data seed: Telur 4, Nasi 3, Mie 25; Indomie (menu 2) = Mie + Telur,
Nasi Goreng (menu 5) = Nasi + Telur."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

import seed
from app import app as flask_app

INDOMIE, NASGOR = 2, 5


@pytest.fixture
def stok(client, pegawai):
    """stok() -> ({nama bahan: jumlah}, {menu_id: stok menu})"""

    def _stok():
        mats = client.get("/api/materials", headers=pegawai).get_json()["materials"]
        menus = client.get("/api/menu").get_json()["items"]
        return {m["material_name"]: m["quantity"] for m in mats}, {m["menu_id"]: m["stock"] for m in menus}

    return _stok


def order(client, headers, *items):
    body = {
        "delivery_address": "Jl. Uji",
        "payment_method": "CASH",
        "items": [{"menu_id": m, "quantity": q} for m, q in items],
    }
    return client.post("/api/orders", json=body, headers=headers)


def ubah_status(client, pegawai, oid, status):
    return client.patch(f"/api/employee/orders/{oid}/status", json={"status": status}, headers=pegawai)


def resep(client, pegawai, menu_id, materials):
    item = client.get(f"/api/menu/{menu_id}").get_json()["item"]
    body = {k: item[k] for k in ("name", "description", "price", "category", "emoji", "image_url")}
    body["materials"] = [{"material_id": i, "quantity_needed": q} for i, q in materials]
    res = client.put(f"/api/menu/{menu_id}", json=body, headers=pegawai)
    assert res.status_code == 200, res.get_json()


def test_pesanan_mengurangi_bahan_dan_stok_menu(client, budi, stok):
    assert order(client, budi, (INDOMIE, 2), (NASGOR, 1)).status_code == 201
    bahan, menu = stok()
    assert (bahan["Telur"], bahan["Mie Instan"], bahan["Nasi Putih"]) == (1, 23, 2)
    assert (menu[INDOMIE], menu[NASGOR]) == (18, 2)


def test_bahan_kurang_ditolak_tanpa_mengubah_apa_pun(client, budi, pegawai, stok):
    """Regresi: dulu pesanan tetap diterima dan stok bahan dipotong menjadi 0."""
    awal = stok()
    res = order(client, budi, (INDOMIE, 5))
    assert res.status_code == 409
    assert "Indomie Goreng Telur" in res.get_json()["message"]
    assert stok() == awal
    assert client.get("/api/orders", headers=budi).get_json()["orders"] == []
    assert client.get("/api/notifications", headers=pegawai).get_json()["notifications"] == []


def test_bahan_yang_dipakai_dua_menu_dijumlahkan(client, budi, stok):
    awal = stok()
    # Masing-masing cukup (telur 4), tetapi totalnya 5.
    assert order(client, budi, (INDOMIE, 3), (NASGOR, 2)).status_code == 409
    assert stok() == awal
    assert order(client, budi, (INDOMIE, 2), (NASGOR, 2)).status_code == 201
    assert stok()[0]["Telur"] == 0


@pytest.mark.parametrize("alur", [[], ["DITERIMA"], ["DITERIMA", "DIPROSES"]])
def test_pembatalan_mengembalikan_stok_persis(client, budi, pegawai, stok, alur):
    awal = stok()
    oid = order(client, budi, (INDOMIE, 3), (NASGOR, 1)).get_json()["order"]["order_id"]
    for status in alur:
        assert ubah_status(client, pegawai, oid, status).status_code == 200
    assert ubah_status(client, pegawai, oid, "DIBATALKAN").status_code == 200
    assert stok() == awal
    # Pembatalan kedua ditolak dan tidak menggandakan stok.
    assert ubah_status(client, pegawai, oid, "DIBATALKAN").status_code == 409
    assert stok() == awal


def test_pembatalan_memakai_resep_saat_pesanan_dibuat(client, budi, pegawai, stok):
    awal, _ = stok()
    oid = order(client, budi, (INDOMIE, 2)).get_json()["order"]["order_id"]
    resep(client, pegawai, INDOMIE, [(3, 5), (1, 1)])  # resep baru: 5 mie + 1 kopi, tanpa telur
    assert ubah_status(client, pegawai, oid, "DIBATALKAN").status_code == 200
    assert stok()[0] == awal


def test_pesanan_selesai_tidak_mengembalikan_stok(client, budi, pegawai, stok):
    oid = order(client, budi, (INDOMIE, 1)).get_json()["order"]["order_id"]
    assert client.post(f"/api/orders/{oid}/pay", headers=pegawai).status_code == 200
    for status in ("DITERIMA", "SELESAI"):
        assert ubah_status(client, pegawai, oid, status).status_code == 200
    assert ubah_status(client, pegawai, oid, "DIBATALKAN").status_code == 409
    assert stok()[0]["Telur"] == 3


def test_ketersediaan_menu_mengikuti_bahan(client, budi, pegawai):
    def menu(menu_id):
        return client.get(f"/api/menu/{menu_id}").get_json()["item"]

    assert (menu(INDOMIE)["stock"], menu(INDOMIE)["available"]) == (20, 4)
    resep(client, pegawai, INDOMIE, [(3, 1), (4, 3)])  # butuh 3 telur per porsi
    assert menu(INDOMIE)["available"] == 1
    assert order(client, budi, (NASGOR, 2)).status_code == 201
    assert (menu(INDOMIE)["available"], menu(INDOMIE)["tersedia"]) == (0, False)
    daftar = {m["menu_id"]: m["available"] for m in client.get("/api/menu").get_json()["items"]}
    assert daftar[INDOMIE] == 0


def test_pesanan_bersamaan_tidak_melebihi_bahan(budi, sari, stok):
    def kirim(headers):
        return order(flask_app.test_client(), headers, (INDOMIE, 3)).status_code

    with ThreadPoolExecutor(2) as pool:
        hasil = sorted(pool.map(kirim, [budi, sari]))
    assert hasil == [201, 409]
    assert stok()[0]["Telur"] == 1


def test_pesanan_aktif_versi_lama_mendapat_catatan_bahan(client, budi, pegawai, stok):
    awal = stok()
    oid = order(client, budi, (INDOMIE, 2)).get_json()["order"]["order_id"]
    schema = (Path(seed.__file__).parent / "schema.sql").read_text(encoding="utf-8")
    conn = seed.connect()
    with conn, conn.cursor() as cur:
        cur.execute("DELETE FROM order_materials")  # seperti pesanan sebelum tabel ini ada
        cur.execute(schema)
        cur.execute(schema)  # aman dijalankan berulang
    conn.close()
    assert ubah_status(client, pegawai, oid, "DIBATALKAN").status_code == 200
    assert stok() == awal
