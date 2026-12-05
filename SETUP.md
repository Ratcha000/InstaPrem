# คู่มือติดตั้งและ Deploy

## 1. รันในเครื่อง (ทดลองได้ทันที)

```bash
npm install
cp .dev.vars.example .dev.vars      # แล้วใส่ SESSION_SECRET, ENCRYPTION_KEY (ดูคำอธิบายในไฟล์)
npm run db:migrate:local            # สร้างตารางในฐานข้อมูลจำลอง
npm run dev                         # เปิด http://localhost:5173
```

ในเครื่อง:
- `SLIP_PROVIDER=mock` → **ทุกสลิปผ่าน** (อัปรูปอะไรก็ได้) ใช้ทดสอบ flow
- ไม่ได้ตั้ง `RESEND_API_KEY` → อีเมล/OTP จะ **พิมพ์ลง terminal** แทนการส่งจริง
- Turnstile ใช้ test key (ผ่านเสมอ)

### ทดลองตามลำดับ
1. เปิด `/admin` → ระบบพาไป `/admin/setup` สร้างบัญชี Master (ทำได้ครั้งเดียว)
   (ถ้าต้องการ เปิด 2FA ได้ที่เมนู "ความปลอดภัยบัญชี" — ไม่บังคับ)
2. **ตั้งค่าร้าน**: ใส่ชื่อร้าน, พร้อมเพย์, เลขบัญชี
3. **หมวดหมู่** → เพิ่ม เช่น 🎬 ดูหนัง
4. **สินค้า** → เพิ่มสินค้า → ระบบพาไปหน้าสต็อก → วางรหัส เช่น
   `nf1@mail.com | pass111 | จอ 1 | 1234 | 2026-12-31`
5. เปิดหน้าร้าน `/` → ค้นหา/กรอง → ใส่ตะกร้าหรือ "ซื้อเลย"
6. กรอกอีเมล + ยอมรับเงื่อนไข → หน้าชำระเงิน (QR + เลขบัญชี + นับถอยหลัง)
7. อัปรูปอะไรก็ได้เป็นสลิป → เห็นอีเมล/รหัสผ่าน/จอ/วันหมดอายุ + ปุ่มคัดลอก
8. **ทีมงาน & สิทธิ์** → เพิ่มอีเมลทีมงาน + ติ๊กสิทธิ์ → ได้ลิงก์เชิญ (ในเครื่องลิงก์จะโชว์บนหน้าจอและใน terminal)
9. **ประวัติการแก้ไข** → เห็นทุกการกระทำของทีมงาน
10. `/orders` → กรอกอีเมล → เอา OTP จาก terminal → เห็นประวัติคำสั่งซื้อ

ทดสอบอัตโนมัติ: `npm test` · ตรวจ type: `npm run typecheck`

---

## 2. Deploy ขึ้น Cloudflare (ครั้งแรก)

```bash
npx wrangler login

# ฐานข้อมูล + ที่เก็บไฟล์ (production และ preview)
npx wrangler d1 create premium-shop
npx wrangler d1 create premium-shop-preview
npx wrangler r2 bucket create premium-shop
npx wrangler r2 bucket create premium-shop-preview
```

นำ `database_id` ที่ได้ไปแทน `REPLACE_WITH_PRODUCTION_D1_ID` และ `REPLACE_WITH_PREVIEW_D1_ID` ใน `wrangler.jsonc`

### ตั้งค่า secret (ทำทั้ง production และ `--env preview`)

```bash
# ค่าสุ่ม — ห้ามใช้ค่าเดียวกับในเครื่อง และห้ามเปลี่ยน ENCRYPTION_KEY หลังมีสต็อกแล้ว (จะถอดรหัสเดิมไม่ได้)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"    | npx wrangler secret put SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))" | npx wrangler secret put ENCRYPTION_KEY

npx wrangler secret put TURNSTILE_SECRET_KEY   # จาก Cloudflare Dashboard → Turnstile
npx wrangler secret put THUNDER_API_KEY        # จาก developer.thunder.in.th (ตรวจสลิป)
npx wrangler secret put RESEND_API_KEY         # จาก resend.com (ยืนยันโดเมนก่อน)
# ไม่บังคับ: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, DISCORD_WEBHOOK_URL
```

> ⚠️ **สำรอง ENCRYPTION_KEY ไว้ในที่ปลอดภัย** ถ้าหาย รหัสบัญชีที่เก็บไว้ทั้งหมดจะเปิดไม่ได้

แก้ค่าใน `wrangler.jsonc` → `vars`: `TURNSTILE_SITE_KEY`, `EMAIL_FROM`
(production ใช้ `SLIP_PROVIDER: "thunder"`, preview ใช้ `"mock"` · ถ้าจะเปลี่ยนไปใช้ EasySlip ตั้ง `"easyslip"` + secret `EASYSLIP_API_KEY`)

### Deploy

```bash
npm run db:migrate:preview && npm run deploy:preview   # preview
npm run db:migrate:prod && npm run deploy              # production
```

ผูกโดเมน: Cloudflare Dashboard → Workers → premium-shop → Settings → Domains & Routes

### Deploy อัตโนมัติผ่าน GitHub
ใส่ GitHub secrets `CLOUDFLARE_API_TOKEN` (สิทธิ์ Workers + D1 + R2 edit) และ `CLOUDFLARE_ACCOUNT_ID`
- push `dev` → deploy preview
- push `main` → deploy production

---

## 3. เช็คหลัง deploy production
- [ ] `/health` ตอบ `{"ok":true}`
- [ ] ตั้งค่าร้าน → QR ทดสอบในหน้าตั้งค่า สแกนแล้วชื่อบัญชีถูกต้อง
- [ ] โอนเงินจริงยอดเล็ก (สร้างสินค้าราคา ฿1) → อัปสลิป → ได้รหัสอัตโนมัติ
- [ ] อัปสลิปเดิมซ้ำกับออเดอร์ใหม่ → ถูกปฏิเสธ
- [ ] ได้รับอีเมลยืนยัน / OTP จริง
- [ ] ตั้ง Telegram หรือ Discord แล้วได้แจ้งเตือนเมื่อขายได้
