"""
app.py — Flask setup dan semua route auth/user.

  Auth:
    POST /api/auth/login
    POST /api/auth/register
    POST /api/auth/logout
    GET  /api/users/<id>                 (hanya akun sendiri)
    PUT  /api/users/<id>/password        (hanya akun sendiri)
    PUT  /api/users/<id>/profile-image   (hanya akun sendiri)
"""

import os
import re
import secrets
from pathlib import Path

import psycopg2
from dotenv import load_dotenv

# Harus sebelum import core, karena core membaca konfigurasi DB dari environment.
load_dotenv(Path(__file__).parent / ".env")

from flask import Flask, g  # noqa: E402
from flask_cors import CORS  # noqa: E402
from werkzeug.security import check_password_hash, generate_password_hash  # noqa: E402

from core import (  # noqa: E402
    _normalize_role,
    _serialize_user,
    close_conn,
    create_token,
    err,
    get_conn,
    json_body,
    login_required,
    ok,
    validate_password,
)
from routes import bp  # noqa: E402

# ================================================================ app
app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY")
if not app.config["SECRET_KEY"]:
    app.config["SECRET_KEY"] = secrets.token_hex(32)
    app.logger.warning(
        "SECRET_KEY belum diatur: memakai kunci acak, semua login hangus saat server restart. "
        "Atur SECRET_KEY di backend/.env."
    )

cors_origins = os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
CORS(
    app,
    resources={
        r"/api/*": {
            "origins": [o.strip() for o in cors_origins.split(",") if o.strip()] or "*",
            "methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            "allow_headers": ["Content-Type", "Authorization"],
        }
    },
)

app.teardown_appcontext(close_conn)
app.register_blueprint(bp)


@app.errorhandler(psycopg2.OperationalError)
def handle_db_down(_e):
    return err("Tidak dapat terhubung ke database. Silakan cek koneksi server.", 503)


@app.get("/api/health")
def health():
    return ok({"service": "warkop99-backend"})


# ================================================================ Login
@app.post("/api/auth/login")
def login():
    body, e = json_body()
    if e:
        return e
    username = str(body.get("username", "")).strip()
    password = str(body.get("password", ""))
    requested_role = str(body.get("role", "")).strip().lower()

    if not username or not password:
        return err("Username dan password wajib diisi.")

    with get_conn().cursor() as cur:
        cur.execute(
            """SELECT user_id, nama, username, email, phone, role, job_role, profile_url, password_hash
               FROM users WHERE username = %s""",
            (username,),
        )
        user = cur.fetchone()

    if user is None or not check_password_hash(user["password_hash"], password):
        return err("Username atau password salah", 401)

    actual_role = _normalize_role(user["role"])
    if requested_role:
        expected_role = _normalize_role(requested_role)
        if actual_role != expected_role:
            return err("Akun tidak sesuai dengan peran yang dipilih.", 403)

    return ok({"user": _serialize_user(user), "token": create_token(user["user_id"], user["password_hash"])})


# ================================================================ Register (customer)
@app.post("/api/auth/register")
def register():
    body, e = json_body()
    if e:
        return e
    username = str(body.get("username", "")).strip()
    nama = str(body.get("nama", "")).strip() or username
    email = str(body.get("email", "")).strip().lower()
    phone = str(body.get("phone", "")).strip()
    password = str(body.get("password", ""))

    if not all([username, email, phone, password]):
        return err("Data belum lengkap")
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        return err("Format email tidak valid.")
    if len(password) < 6:
        return err("Password minimal 6 karakter.")

    password_hash = generate_password_hash(password)
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                """INSERT INTO users (nama, username, email, phone, password_hash, role, job_role)
                   VALUES (%s, %s, %s, %s, %s, 'customer', 'Customer')
                   RETURNING user_id, nama, username, email, phone, role, job_role, profile_url""",
                (nama, username, email, phone, password_hash),
            )
            user = cur.fetchone()
    except psycopg2.errors.UniqueViolation:
        return err("Username atau email sudah terdaftar.", 409)

    return ok(
        {"user": _serialize_user(user), "token": create_token(user["user_id"], password_hash)},
        message="Registrasi berhasil.",
    ), 201


# ================================================================ Logout
@app.post("/api/auth/logout")
def logout():
    return ok(message="Logout berhasil.")


# ================================================================ Update password
@app.put("/api/users/<int:user_id>/password")
@login_required()
def update_password(user_id):
    if user_id != g.user["user_id"]:
        return err("Anda hanya dapat mengakses akun sendiri.", 403)
    body, e = json_body()
    if e:
        return e
    old_password = str(body.get("old_password", ""))
    new_password = str(body.get("new_password", ""))

    if not old_password or not new_password:
        return err("Password lama dan baru wajib diisi.")

    ok_pw, e_pw = validate_password(new_password)
    if not ok_pw:
        return e_pw

    with get_conn().cursor() as cur:
        cur.execute("SELECT password_hash FROM users WHERE user_id = %s", (user_id,))
        user = cur.fetchone()

    if not user or not check_password_hash(user["password_hash"], old_password):
        return err("Password lama yang dimasukkan salah.", 400)

    new_hash = generate_password_hash(new_password)
    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute(
            "UPDATE users SET password_hash = %s WHERE user_id = %s",
            (new_hash, user_id),
        )
    # Token lama hangus karena password berubah, jadi kirim token pengganti.
    return ok({"token": create_token(user_id, new_hash)}, message="Password berhasil diperbarui.")


# ================================================================ Update profile image
@app.put("/api/users/<int:user_id>/profile-image")
@login_required()
def update_profile_image(user_id):
    if user_id != g.user["user_id"]:
        return err("Anda hanya dapat mengakses akun sendiri.", 403)
    body, e = json_body()
    if e:
        return e
    profile_url = body.get("profile_url")
    if not profile_url:
        return err("profile_url wajib diisi.")

    conn = get_conn()
    with conn, conn.cursor() as cur:
        cur.execute("UPDATE users SET profile_url = %s WHERE user_id = %s", (profile_url, user_id))
    return ok(message="Foto profil berhasil diperbarui.")


@app.get("/api/users/<int:user_id>")
@login_required()
def get_user(user_id):
    if user_id != g.user["user_id"]:
        return err("Anda hanya dapat mengakses akun sendiri.", 403)
    with get_conn().cursor() as cur:
        cur.execute(
            """SELECT user_id, nama, username, role, job_role, email, phone, profile_url
               FROM users WHERE user_id = %s""",
            (user_id,),
        )
        user = cur.fetchone()
    if not user:
        return err("User tidak ditemukan.", 404)
    return ok({"user": _serialize_user(user)})


if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG") == "1", port=int(os.environ.get("PORT", "5000")))
