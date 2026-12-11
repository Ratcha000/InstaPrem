-- ฐานข้อมูลของ Worker กลาง (control) — แยกจากฐานข้อมูลของแต่ละร้าน

-- ร้านที่ลงทะเบียน (โควตา 0 = ไม่จำกัด)
CREATE TABLE shops (
  id TEXT PRIMARY KEY,                       -- ชื่อสั้นของร้าน เช่น shop-a (ใช้ในสคริปต์/CI)
  name TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT '',
  api_key_hash TEXT NOT NULL UNIQUE,         -- sha256 ของ SHOP_API_KEY (ไม่เก็บ key จริง)
  plan TEXT NOT NULL DEFAULT 'basic',
  slip_quota_monthly INTEGER NOT NULL DEFAULT 0,
  storage_quota_bytes INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,                        -- ms epoch, NULL = ไม่หมดอายุ
  status TEXT NOT NULL DEFAULT 'active',     -- active | suspended
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- ยอดเช็คสลิปรายเดือน (เดือนตามเวลาไทย) — extra = โควตาที่เติมให้เฉพาะเดือนนั้น
CREATE TABLE slip_usage (
  shop_id TEXT NOT NULL,
  month TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  extra INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (shop_id, month)
);

-- ประวัติการเช็คสลิปทุกครั้ง (หลักฐานตอนเก็บเงิน)
CREATE TABLE slip_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL,                        -- slip | bad | error | mock | quota_exceeded
  billed INTEGER NOT NULL,                   -- 1 = นับโควตา
  trans_ref TEXT,
  reason TEXT
);
CREATE INDEX slip_logs_shop_ts ON slip_logs (shop_id, ts);

-- ยอดใช้พื้นที่ล่าสุดที่ร้านรายงานมา
CREATE TABLE storage_reports (
  shop_id TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL,
  object_count INTEGER NOT NULL,
  reported_at INTEGER NOT NULL
);

-- กันเดารหัสผ่านหน้าแดชบอร์ด
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
