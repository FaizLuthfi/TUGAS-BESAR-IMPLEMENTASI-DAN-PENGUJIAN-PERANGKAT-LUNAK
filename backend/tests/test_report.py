"""Laporan transaksi harian: batas hari WIB, aturan pendapatan, tanggal kosong, dan hak akses."""

from datetime import datetime, timedelta, timezone

import pytest

import seed

URL = "/api/employee/reports/daily"
WIB = timezone(timedelta(hours=7))
HARI = "2026-03-10"
KOPI_SUSU, INDOMIE = 1, 2  # Rp15.000 dan Rp13.000; ongkir Rp5.000


@pytest.fixture
def laporan(client, pegawai):
    def _laporan(date=None):
        res = client.get(URL, query_string={} if date is None else {"date": date}, headers=pegawai)
        assert res.status_code == 200, res.get_json()
        return res.get_json()["report"]

    return _laporan


@pytest.fixture
def transaksi(client, budi, pegawai, pesan):
    """Buat pesanan pada waktu tertentu, lalu bayar dan/atau ubah statusnya."""

    def _transaksi(waktu=f"{HARI} 12:00+07", bayar=True, status="SELESAI", method="QRIS", items=((KOPI_SUSU, 1),)):
        oid = pesan(budi, method=method, items=[{"menu_id": m, "quantity": q} for m, q in items])["order_id"]
        if bayar:
            assert client.post(f"/api/orders/{oid}/pay", headers=pegawai).status_code == 200
        alur = {"MENUNGGU": [], "SELESAI": ["DITERIMA", "SELESAI"]}.get(status, [status])
        for s in alur:
            res = client.patch(f"/api/employee/orders/{oid}/status", json={"status": s}, headers=pegawai)
            assert res.status_code == 200, res.get_json()
        jalankan_sql("UPDATE orders SET order_date = %s WHERE order_id = %s", (waktu, oid))
        return oid

    return _transaksi


def jalankan_sql(sql, params):
    conn = seed.connect()
    with conn, conn.cursor() as cur:
        cur.execute(sql, params)
    conn.close()


def test_wajib_login_dan_khusus_pegawai(client, budi, pegawai):
    assert client.get(URL).status_code == 401
    assert client.get(URL, headers={"Authorization": "Bearer palsu"}).status_code == 401
    res = client.get(URL, headers=budi)
    assert res.status_code == 403
    assert "report" not in res.get_json()
    assert client.get(URL, headers=pegawai).status_code == 200


def test_batas_hari_mengikuti_wib(transaksi, laporan):
    """23:59 dan 00:00 WIB berada di tanggal UTC yang sama, tetapi hari WIB-nya berbeda."""
    sebelum = transaksi("2026-03-09 23:59:59.999+07")
    awal = transaksi("2026-03-10 00:00:00+07")
    akhir = transaksi("2026-03-10 23:59:59.999+07")
    sesudah = transaksi("2026-03-11 00:00:00+07")

    def isi(date):
        return [t["order_id"] for t in laporan(date)["transactions"]]

    assert isi("2026-03-09") == [sebelum]
    assert isi("2026-03-10") == [awal, akhir]
    assert isi("2026-03-11") == [sesudah]


def test_tanpa_tanggal_memakai_hari_ini_wib(client, budi, pesan, laporan):
    oid = pesan(budi)["order_id"]
    for date in (None, ""):
        report = laporan(date)
        assert report["date"] == datetime.now(WIB).date().isoformat()
        assert report["timezone"] == "Asia/Jakarta"
        assert [t["order_id"] for t in report["transactions"]] == [oid]


def test_pendapatan_hanya_dari_pesanan_selesai_dan_lunas(transaksi, laporan):
    dihitung = transaksi(items=((KOPI_SUSU, 2),))  # 30.000 + 5.000
    transaksi(status="DITERIMA")  # lunas, belum selesai
    transaksi(status="MENUNGGU", bayar=False)
    transaksi(status="DIBATALKAN", bayar=False)
    transaksi(status="DIBATALKAN")  # lunas lalu batal: 20.000 dikembalikan
    lama = transaksi()  # data lama: selesai tetapi belum lunas
    jalankan_sql("UPDATE payments SET status = 'PENDING' WHERE order_id = %s", (lama,))

    report = laporan(HARI)
    assert report["summary"] == {
        "total_orders": 6,
        "completed_orders": 2,
        "cancelled_orders": 2,
        "active_orders": 2,
        "paid_orders": 1,
        "revenue": 35000,
        "menu_revenue": 30000,
        "delivery_revenue": 5000,
        "refunded_orders": 1,
        "refunded_amount": 20000,
    }
    assert [t["order_id"] for t in report["transactions"] if t["counted"]] == [dihitung]


def test_rincian_metode_dan_menu_terlaris(transaksi, laporan):
    transaksi(items=((KOPI_SUSU, 1), (INDOMIE, 2)))  # 41.000 + 5.000
    transaksi(method="CASH", items=((KOPI_SUSU, 2),))  # 30.000 + 5.000
    transaksi(status="MENUNGGU", items=((INDOMIE, 2),))  # belum selesai: tidak ikut

    report = laporan(HARI)
    assert report["payment_methods"] == [
        {"method": "QRIS", "orders": 1, "revenue": 46000},
        {"method": "CASH", "orders": 1, "revenue": 35000},
    ]
    assert report["top_menus"] == [
        {"name": "Kopi Susu", "quantity": 3, "revenue": 45000},
        {"name": "Indomie Goreng Telur", "quantity": 2, "revenue": 26000},
    ]
    assert report["summary"]["revenue"] == 81000


def test_isi_transaksi(transaksi, laporan):
    oid = transaksi("2026-03-10 08:30+07", method="CASH", items=((KOPI_SUSU, 2),))
    (t,) = laporan(HARI)["transactions"]
    assert datetime.fromisoformat(t.pop("order_date")) == datetime(2026, 3, 10, 8, 30, tzinfo=WIB)
    assert t.pop("customer_name")
    assert t == {
        "order_id": oid,
        "items": [{"name": "Kopi Susu", "quantity": 2}],
        "status": "SELESAI",
        "payment_method": "CASH",
        "payment_status": "PAID",
        "total_price": 35000,
        "counted": True,
    }


def test_harga_lama_tidak_berubah_setelah_menu_diedit(transaksi, laporan):
    transaksi()
    awal = laporan(HARI)
    jalankan_sql("UPDATE menu_items SET price = 99000, name = 'Baru' WHERE menu_id = %s", (KOPI_SUSU,))
    assert laporan(HARI) == awal


@pytest.mark.parametrize("date", ["2020-01-01", "2099-12-31"])
def test_tanggal_tanpa_transaksi(laporan, date):
    report = laporan(date)
    assert report["date"] == date
    assert set(report["summary"].values()) == {0}
    assert report["payment_methods"] == [
        {"method": "QRIS", "orders": 0, "revenue": 0},
        {"method": "CASH", "orders": 0, "revenue": 0},
    ]
    assert report["top_menus"] == report["transactions"] == []


@pytest.mark.parametrize("date", ["10-03-2026", "2026-02-30", "2026-13-01", "kemarin", "2026-03-10' OR 1=1"])
def test_tanggal_tidak_valid_ditolak(client, pegawai, date):
    res = client.get(URL, query_string={"date": date}, headers=pegawai)
    assert res.status_code == 400
    assert res.get_json()["message"] == "Format tanggal harus YYYY-MM-DD."
