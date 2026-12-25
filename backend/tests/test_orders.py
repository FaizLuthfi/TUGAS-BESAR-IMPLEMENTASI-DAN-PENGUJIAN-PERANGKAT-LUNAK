def test_pesanan_memakai_identitas_token(budi, pesan):
    order = pesan(budi, customer_id=4)  # 4 = Sari; harus diabaikan
    assert order["customer_id"] == 3


def test_customer_hanya_melihat_pesanannya(client, budi, sari, pesan):
    oid = pesan(budi)["order_id"]
    assert client.get(f"/api/orders/{oid}", headers=budi).status_code == 200
    assert client.get(f"/api/orders/{oid}?customer_id=3", headers=sari).status_code == 404
    assert client.get("/api/orders?customer_id=3", headers=sari).get_json()["orders"] == []


def test_pembayaran_qris_hanya_oleh_pemilik(client, budi, sari, pesan):
    url = f"/api/orders/{pesan(budi)['order_id']}/pay"
    assert client.post(url, headers=sari).status_code == 404
    res = client.post(url, headers=budi)
    assert res.status_code == 200
    assert res.get_json()["order"]["payment"]["status"] == "PAID"


def test_pembayaran_tunai_hanya_oleh_pegawai(client, budi, pegawai, pesan):
    url = f"/api/orders/{pesan(budi, method='CASH')['order_id']}/pay"
    assert client.post(url, json={"actor": "employee"}, headers=budi).status_code == 403
    assert client.post(url, headers=pegawai).status_code == 200


def test_alur_pesanan_sampai_ulasan(client, budi, sari, pegawai, pesan):
    oid = pesan(budi)["order_id"]
    res = client.post(f"/api/employee/orders/{oid}/accept", headers=pegawai)
    assert res.status_code == 200
    assert res.get_json()["order"]["status_history"][-1]["updated_by"] == "Pak Joko"
    ulang = client.post(f"/api/employee/orders/{oid}/accept", headers=pegawai)
    assert ulang.status_code == 400
    assert ulang.get_json()["message"] == "Pesanan sudah diproses."

    ulasan = {"order_id": oid, "rating": 5, "message": "Mantap"}
    assert client.post("/api/feedback", json=ulasan, headers=budi).status_code == 409
    assert client.post(f"/api/orders/{oid}/pay", headers=budi).status_code == 200
    for status in ("DIPROSES", "DIKIRIM", "SELESAI"):
        res = client.patch(f"/api/employee/orders/{oid}/status", json={"status": status}, headers=pegawai)
        assert res.status_code == 200, res.get_json()
    res = client.patch(f"/api/employee/orders/{oid}/status", json={"status": "DIBATALKAN"}, headers=pegawai)
    assert res.status_code == 409

    assert client.post("/api/feedback", json=ulasan, headers=sari).status_code == 403
    assert client.post("/api/feedback", json=ulasan, headers=budi).status_code == 201
    assert len(client.get("/api/feedback", headers=budi).get_json()["feedbacks"]) == 1
    assert client.get("/api/feedback?customer_id=3", headers=sari).get_json()["feedbacks"] == []


def test_notifikasi_terpisah_per_pengguna(client, budi, sari, pegawai, pesan):
    def notif(headers, query=""):
        return client.get(f"/api/notifications{query}", headers=headers).get_json()["notifications"]

    oid = pesan(budi)["order_id"]
    assert len(notif(pegawai)) == 1
    client.post(f"/api/employee/orders/{oid}/accept", headers=pegawai)
    milik_budi = notif(budi)
    assert len(milik_budi) == 1
    # Parameter target/user_id dari client tidak boleh berpengaruh.
    assert notif(sari, "?target=employee&user_id=3") == []

    url = f"/api/notifications/{milik_budi[0]['notif_id']}/read"
    assert client.patch(url, headers=sari).status_code == 404
    client.delete("/api/notifications?target=customer&user_id=3", headers=sari)
    assert len(notif(budi)) == 1
    assert client.patch(url, headers=budi).status_code == 200
    assert notif(budi)[0]["is_read"] is True
