"""
core.py — koneksi DB, helper response, dan autentikasi.

Modul ini tidak mengimpor app.py maupun routes.py supaya tidak terjadi circular import.
"""

import hashlib
import os
import re
from functools import wraps

import psycopg2
from psycopg2.extras import RealDictCursor
from flask import current_app, g, jsonify, request
from itsdangerous import BadSignature, URLSafeTimedSerializer

# ================================================================ DB
DATABASE_URL = os.environ.get("DATABASE_URL")
DB_HOST = os.environ.get("DB_HOST", "localhost")
DB_PORT = int(os.environ.get("DB_PORT", "5432"))
DB_NAME = os.environ.get("DB_NAME", "warkop99")
DB_USER = os.environ.get("DB_USER", "postgres")
DB_PASS = os.environ.get("DB_PASS", "postgres")  # ganti sesuai password lokal kamu


def get_conn():
    """Satu koneksi per request, disimpan di Flask g."""
    if "db" not in g:
        if DATABASE_URL:
            g.db = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
        else:
            g.db = psycopg2.connect(
                host=DB_HOST,
                port=DB_PORT,
                database=DB_NAME,
                user=DB_USER,
                password=DB_PASS,
                cursor_factory=RealDictCursor,
            )
    return g.db


def close_conn(exc=None):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


# ================================================================ shared helpers
def json_body():
    """Parse JSON body; returns (body_dict, None) atau (None, error_response)."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return None, err("Body request harus berupa JSON object.")
    return body, None


def ok(data=None, message=None, **extra):
    payload = {"status": "success"}
    if message:
        payload["message"] = message
    if data:
        payload.update(data)
    payload.update(extra)
    return jsonify(payload)


def err(message, code=400, **extra):
    return jsonify(status="error", message=message, **extra), code


_PW_RULES = [
    (re.compile(r"[A-Z]"), "Password harus mengandung minimal 1 huruf besar (A-Z)."),
    (re.compile(r"[a-z]"), "Password harus mengandung minimal 1 huruf kecil (a-z)."),
    (re.compile(r"[0-9]"), "Password harus mengandung minimal 1 angka (0-9)."),
    (re.compile(r"[^A-Za-z0-9]"), "Password harus mengandung minimal 1 karakter simbol."),
]


def validate_password(pw):
    """Returns (True, None) kalau kuat, (False, error_response) kalau tidak."""
    if len(pw) < 8:
        return False, err("Password minimal 8 karakter.")
    for pattern, msg in _PW_RULES:
        if not pattern.search(pw):
            return False, err(msg)
    return True, None


def _normalize_role(role):
    if role in ("pegawai", "employee"):
        return "employee"
    return "customer"


def _serialize_user(row):
    return {
        "user_id": row["user_id"],
        "nama": row.get("nama") or row["username"],
        "username": row["username"],
        "email": row.get("email") or "",
        "phone": row.get("phone") or "",
        "role": _normalize_role(row["role"]),
        "job_role": row.get("job_role") or ("Kasir" if _normalize_role(row["role"]) == "employee" else "Customer"),
        "profile_url": row.get("profile_url"),
    }


# ================================================================ autentikasi (Bearer token)
TOKEN_MAX_AGE = int(os.environ.get("TOKEN_MAX_AGE", str(12 * 60 * 60)))  # detik


def _serializer():
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="warkop99-auth")


def _password_stamp(password_hash):
    """Sidik password: token lama otomatis tidak berlaku setelah password diganti."""
    return hashlib.sha256(password_hash.encode()).hexdigest()[:16]


def create_token(user_id, password_hash):
    return _serializer().dumps({"uid": user_id, "pw": _password_stamp(password_hash)})


def _user_from_token():
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    try:
        data = _serializer().loads(token.strip(), max_age=TOKEN_MAX_AGE)
    except BadSignature:  # termasuk SignatureExpired
        return None
    with get_conn().cursor() as cur:
        cur.execute(
            "SELECT user_id, nama, username, role, password_hash FROM users WHERE user_id = %s",
            (data["uid"],),
        )
        user = cur.fetchone()
    if user is None or _password_stamp(user["password_hash"]) != data["pw"]:
        return None
    # Peran selalu dibaca dari database, bukan dari client.
    return {
        "user_id": user["user_id"],
        "nama": user["nama"],
        "username": user["username"],
        "role": _normalize_role(user["role"]),
    }


def login_required(role=None):
    """Wajib login; jika role diisi ("customer"/"employee"), peran harus sama. User ada di g.user."""

    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = _user_from_token()
            if user is None:
                return err("Sesi tidak valid atau sudah berakhir. Silakan login kembali.", 401)
            if role and user["role"] != role:
                return err("Anda tidak memiliki akses ke fitur ini.", 403)
            g.user = user
            return fn(*args, **kwargs)

        return wrapper

    return decorator
