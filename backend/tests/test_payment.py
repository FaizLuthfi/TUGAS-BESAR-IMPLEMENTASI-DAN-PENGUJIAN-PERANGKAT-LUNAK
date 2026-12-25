"""Aturan pembayaran: pesanan harus lunas sebelum selesai, dan dana kembali jika dibatalkan."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

import seed
from app import app as flask_app


@pytest.fixture
def ubah(client, pegawai):
    def _ubah(oid, *statuses):
        for status in statuses:
            res = client.patch(f"/api/employee/orders/{oid}/status", json={"status": status}, headers=pegawai)
        return res

    return _ubah


@pytest.fixture
def lihat(client, pegawai):
    """lihat(id) -> (status pesanan, status pembayaran)"""

    def _lihat(oid):
        order = client.get(f"/api/employee/orders/{oid}", headers=pegawai).get_json()["order"]
        return order["status"], order["payment"]["status"]

    return _lihat


def bayar(client, headers, oid):
    return client.post(f"/api/orders/{oid}/pay", headers=headers)


@pytest.mark.parametrize("method", ["QRIS", "CASH"])
@pytest.mark.parametrize("alur", [["DITERIMA"], ["DITERIMA", "DIPROSES"], ["DITERIMA", "DIPROSES", "DIKIRIM"]])
def test_belum_lunas_tidak_bisa_selesai(client, budi, pegawai, pesan, ubah, lihat, method, alur):
    oid = pesan(budi, method=method)["order_id"]
    assert ubah(oid, *alur).status_code == 200
    riwayat = client.get("/api/notifications", headers=budi).get_json()["notifications"]

    res = ubah(oid, "SELESAI")
    assert res.status_code == 409
    assert "belum lunas" in res.get_json()["message"]
    assert lihat(oid) == (alur[-1], "PENDING")
    assert client.get("/api/notifications", headers=budi).get_json()["notifications"] == riwayat

    assert bayar(client, pegawai, oid).status_code == 200
    assert ubah(oid, "SELESAI").status_code == 200
    assert lihat(oid) == ("SELESAI", "PAID")


def test_qris_dibayar_customer_bisa_selesai(client, budi, pesan, ubah, lihat):
    oid = pesan(budi)["order_id"]
    assert bayar(client, budi, oid).status_code == 200
    assert ubah(oid, "DITERIMA", "DIPROSES", "DIKIRIM", "SELESAI").status_code == 200
    assert lihat(oid) == ("SELESAI", "PAID")


@pytest.mark.parametrize("method", ["QRIS", "CASH"])
@pytest.mark.parametrize("alur", [[], ["DITERIMA", "DIPROSES"]])
def test_batal_setelah_lunas_menjadi_refund(client, budi, pegawai, pesan, ubah, lihat, method, alur):
    oid = pesan(budi, method=method)["order_id"]
    assert bayar(client, pegawai, oid).status_code == 200
    tanggal_bayar = client.get(f"/api/orders/{oid}", headers=budi).get_json()["order"]["payment"]["payment_date"]
    res = ubah(oid, *alur, "DIBATALKAN")
    assert res.status_code == 200
    payment = res.get_json()["order"]["payment"]
    assert (payment["status"], payment["payment_date"]) == ("REFUNDED", tanggal_bayar)
    notif = client.get("/api/notifications", headers=budi).get_json()["notifications"]
    assert sum("Dana Dikembalikan" in n["message"] for n in notif) == 1

    # Sudah final: tidak bisa dibayar atau diselesaikan lagi.
    assert bayar(client, budi if method == "QRIS" else pegawai, oid).status_code == 409
    assert ubah(oid, "SELESAI").status_code == 409
    assert lihat(oid) == ("DIBATALKAN", "REFUNDED")


def test_batal_sebelum_bayar_tidak_menyebut_refund(client, budi, pesan, ubah, lihat):
    oid = pesan(budi)["order_id"]
    assert ubah(oid, "DIBATALKAN").status_code == 200
    assert lihat(oid) == ("DIBATALKAN", "CANCELLED")
    notif = client.get("/api/notifications", headers=budi).get_json()["notifications"]
    assert not any("Dana Dikembalikan" in n["message"] for n in notif)
    assert bayar(client, budi, oid).status_code == 409


def test_batal_dan_bayar_bersamaan_tetap_konsisten(budi, pegawai, pesan, lihat):
    oid = pesan(budi)["order_id"]

    def kirim(aksi):
        c = flask_app.test_client()
        if aksi == "bayar":
            return bayar(c, budi, oid).status_code
        url = f"/api/employee/orders/{oid}/status"
        return c.patch(url, json={"status": "DIBATALKAN"}, headers=pegawai).status_code

    with ThreadPoolExecutor(2) as pool:
        kode_bayar, kode_batal = pool.map(kirim, ["bayar", "batal"])
    assert kode_batal == 200
    # Yang penting tidak pernah berakhir "dibatalkan tetapi lunas".
    assert lihat(oid) == ("DIBATALKAN", "REFUNDED" if kode_bayar == 200 else "CANCELLED")


def test_migrasi_database_lama(client, budi, pesan, lihat):
    lama, aktif = pesan(budi)["order_id"], pesan(budi)["order_id"]
    bayar(client, budi, lama)
    bayar(client, budi, aktif)
    schema = (Path(seed.__file__).parent / "schema.sql").read_text(encoding="utf-8")
    conn = seed.connect()
    with conn, conn.cursor() as cur:
        # Kondisi versi lama: tanpa REFUNDED, dan pesanan batal masih tercatat lunas.
        cur.execute("ALTER TABLE payments DROP CONSTRAINT payments_status_check")
        cur.execute(
            """ALTER TABLE payments ADD CONSTRAINT payments_status_check
               CHECK (status IN ('PENDING', 'PAID', 'CANCELLED'))"""
        )
        cur.execute("UPDATE orders SET status = 'DIBATALKAN' WHERE order_id = %s", (lama,))
        cur.execute(schema)
        cur.execute(schema)  # aman dijalankan berulang
    conn.close()
    assert lihat(lama) == ("DIBATALKAN", "REFUNDED")
    assert lihat(aktif) == ("MENUNGGU", "PAID")
