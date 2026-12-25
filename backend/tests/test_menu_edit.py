import pytest

URL = "/api/menu/1"  # Kopi Susu, stok 30
BARU = {
    "name": "Kopi Susu Gula Aren",
    "description": "Resep baru",
    "price": 17000,
    "category": "Minuman",
    "emoji": "🧋",
    "image_url": "data:image/jpeg;base64,AAAA",
    "materials": [{"material_id": 1, "quantity_needed": 2}, {"material_id": 8, "quantity_needed": 1}],
}


def test_edit_menu_menyimpan_semua_detail(client, pegawai):
    res = client.put(URL, json=BARU, headers=pegawai)
    assert res.status_code == 200
    assert res.get_json()["message"] == "Menu berhasil diperbarui."
    item = client.get(URL).get_json()["item"]
    for key, value in BARU.items():
        assert item[key] == value
    assert len(client.get("/api/menu").get_json()["items"]) == 7


def test_edit_menu_tidak_mengubah_stok(client, budi, pegawai, pesan):
    pesan(budi)  # 2 Kopi Susu
    client.put(URL, json={**BARU, "stock": 999}, headers=pegawai)
    assert client.get(URL).get_json()["item"]["stock"] == 28


def test_foto_bisa_dihapus(client, pegawai):
    client.put(URL, json=BARU, headers=pegawai)
    client.put(URL, json={**BARU, "image_url": None}, headers=pegawai)
    assert client.get(URL).get_json()["item"]["image_url"] is None


@pytest.mark.parametrize(
    "ubah,kode,pesan_error",
    [
        ({"name": "  "}, 400, "Data belum lengkap"),
        ({"description": ""}, 400, "Data belum lengkap"),
        ({"price": ""}, 400, "Data belum lengkap"),
        ({"materials": []}, 400, "Data belum lengkap"),
        ({"price": 0}, 400, "Harga harus berupa angka lebih dari 0"),
        ({"price": "abc"}, 400, "Harga dan stok harus berupa angka."),
        ({"materials": [{"material_id": 1, "quantity_needed": 0}]}, 400, "Jumlah bahan per porsi minimal 1."),
        ({"materials": [{"material_id": 999, "quantity_needed": 1}]}, 404, "Bahan baku tidak ditemukan."),
        ({"name": "kopi hitam"}, 409, "Nama menu sudah ada"),
    ],
)
def test_edit_tidak_valid_ditolak(client, pegawai, ubah, kode, pesan_error):
    awal = client.get(URL).get_json()
    res = client.put(URL, json={**BARU, **ubah}, headers=pegawai)
    assert (res.status_code, res.get_json()["message"]) == (kode, pesan_error)
    assert client.get(URL).get_json() == awal


def test_nama_sendiri_boleh_dipertahankan(client, pegawai):
    assert client.put(URL, json={**BARU, "name": "KOPI SUSU"}, headers=pegawai).status_code == 200


def test_menu_terhapus_atau_tidak_ada(client, pegawai):
    client.delete(URL, headers=pegawai)
    assert client.put(URL, json=BARU, headers=pegawai).status_code == 404
    assert client.put("/api/menu/999", json=BARU, headers=pegawai).status_code == 404


def test_pesanan_lama_menyimpan_nama_dan_harga_lama(client, budi, pegawai, pesan):
    lama = pesan(budi)
    client.put(URL, json=BARU, headers=pegawai)
    order = client.get(f"/api/orders/{lama['order_id']}", headers=budi).get_json()["order"]
    assert (order["items"][0]["name"], order["items"][0]["unit_price"]) == ("Kopi Susu", 15000)
    assert order["total_price"] == lama["total_price"]
    assert pesan(budi)["items"][0]["unit_price"] == 17000


def test_tambah_menu_masih_berfungsi(client, pegawai):
    res = client.post("/api/menu", json={**BARU, "stock": 5}, headers=pegawai)
    assert res.status_code == 201
    assert (res.get_json()["item"]["stock"], res.get_json()["item"]["materials"]) == (5, BARU["materials"])
