-- Skema database PostgreSQL Warkop99 (aman dijalankan berkali-kali).

CREATE TABLE IF NOT EXISTS users (
    user_id       SERIAL PRIMARY KEY,
    nama          VARCHAR(100) NOT NULL,
    username      VARCHAR(50)  NOT NULL UNIQUE,
    email         VARCHAR(120) NOT NULL UNIQUE,
    phone         VARCHAR(20)  NOT NULL DEFAULT '-',
    password_hash TEXT         NOT NULL,
    role          VARCHAR(12)  NOT NULL CHECK (role IN ('customer', 'pegawai', 'employee')),
    job_role      VARCHAR(50)  NOT NULL DEFAULT 'Kasir',
    profile_url   TEXT,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS materials (
    material_id   SERIAL PRIMARY KEY,
    material_name VARCHAR(100) NOT NULL UNIQUE,
    quantity      INTEGER      NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    unit          VARCHAR(30)  NOT NULL DEFAULT 'porsi',
    last_updated  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS menu_items (
    menu_id     SERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    description TEXT         NOT NULL DEFAULT '',
    price       INTEGER      NOT NULL CHECK (price > 0),
    stock       INTEGER      NOT NULL DEFAULT 0 CHECK (stock >= 0),
    category    VARCHAR(50)  NOT NULL DEFAULT 'Makanan',
    emoji       VARCHAR(16)  NOT NULL DEFAULT '🍽️',
    image_url   TEXT,
    is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS menu_materials (
    menu_id         INTEGER NOT NULL REFERENCES menu_items(menu_id) ON DELETE CASCADE,
    material_id     INTEGER NOT NULL REFERENCES materials(material_id) ON DELETE CASCADE,
    quantity_needed INTEGER NOT NULL DEFAULT 1 CHECK (quantity_needed >= 1),
    PRIMARY KEY (menu_id, material_id)
);

CREATE TABLE IF NOT EXISTS orders (
    order_id         SERIAL PRIMARY KEY,
    customer_id      INTEGER      NOT NULL REFERENCES users(user_id),
    employee_id      INTEGER      REFERENCES users(user_id),
    order_date       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    subtotal         INTEGER      NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    delivery_fee     INTEGER      NOT NULL DEFAULT 5000 CHECK (delivery_fee >= 0),
    total_price      INTEGER      NOT NULL CHECK (total_price >= 0),
    delivery_address TEXT         NOT NULL,
    status           VARCHAR(12)  NOT NULL DEFAULT 'MENUNGGU'
        CHECK (status IN ('MENUNGGU', 'DITERIMA', 'DIPROSES', 'DIKIRIM', 'SELESAI', 'DIBATALKAN'))
);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id, order_id DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status   ON orders(status);

CREATE TABLE IF NOT EXISTS order_items (
    item_id    SERIAL PRIMARY KEY,
    order_id   INTEGER      NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
    menu_id    INTEGER      REFERENCES menu_items(menu_id) ON DELETE SET NULL,
    name       VARCHAR(100) NOT NULL,
    quantity   INTEGER      NOT NULL CHECK (quantity > 0),
    unit_price INTEGER      NOT NULL CHECK (unit_price >= 0),
    note       TEXT         NOT NULL DEFAULT ''
);

-- Bahan yang benar-benar dipakai sebuah pesanan. Pembatalan mengembalikan stok dari sini,
-- sehingga hasilnya tetap benar walau resep menu sudah diedit.
CREATE TABLE IF NOT EXISTS order_materials (
    order_id    INTEGER NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
    material_id INTEGER NOT NULL REFERENCES materials(material_id) ON DELETE CASCADE,
    quantity    INTEGER NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (order_id, material_id)
);
-- Pesanan aktif dari versi lama belum punya catatan bahan: isi dari resep saat ini.
INSERT INTO order_materials (order_id, material_id, quantity)
SELECT o.order_id, mm.material_id, SUM(oi.quantity * mm.quantity_needed)
FROM orders o
JOIN order_items oi ON oi.order_id = o.order_id
JOIN menu_materials mm ON mm.menu_id = oi.menu_id
WHERE o.status NOT IN ('SELESAI', 'DIBATALKAN')
  AND NOT EXISTS (SELECT 1 FROM order_materials om WHERE om.order_id = o.order_id)
GROUP BY o.order_id, mm.material_id;

CREATE TABLE IF NOT EXISTS order_status (
    status_id  SERIAL PRIMARY KEY,
    order_id   INTEGER     NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
    status     VARCHAR(12) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by INTEGER     REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS payments (
    payment_id   SERIAL PRIMARY KEY,
    order_id     INTEGER     NOT NULL UNIQUE REFERENCES orders(order_id) ON DELETE CASCADE,
    method       VARCHAR(10) NOT NULL CHECK (method IN ('QRIS', 'CASH')),
    status       VARCHAR(12) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PAID', 'CANCELLED', 'REFUNDED')),
    payment_date TIMESTAMPTZ
);
-- Database versi lama belum mengenal REFUNDED (dana pesanan lunas yang dibatalkan).
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check
    CHECK (status IN ('PENDING', 'PAID', 'CANCELLED', 'REFUNDED'));
UPDATE payments p SET status = 'REFUNDED'
FROM orders o
WHERE o.order_id = p.order_id AND o.status = 'DIBATALKAN' AND p.status = 'PAID';

CREATE TABLE IF NOT EXISTS feedbacks (
    feedback_id   SERIAL PRIMARY KEY,
    order_id      INTEGER     NOT NULL UNIQUE REFERENCES orders(order_id) ON DELETE CASCADE,
    customer_id   INTEGER     NOT NULL REFERENCES users(user_id),
    customer_name VARCHAR(100) NOT NULL,
    rating        INTEGER     NOT NULL CHECK (rating BETWEEN 1 AND 5),
    message       TEXT        NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
    notif_id   SERIAL PRIMARY KEY,
    target     VARCHAR(12)  NOT NULL CHECK (target IN ('customer', 'employee')),
    user_id    INTEGER      REFERENCES users(user_id) ON DELETE CASCADE,
    title      VARCHAR(120) NOT NULL,
    message    TEXT         NOT NULL,
    order_id   INTEGER      REFERENCES orders(order_id) ON DELETE SET NULL,
    is_read    BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_target ON notifications(target, user_id, notif_id DESC);
