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
- ระบบ **ไม่ส่งอีเมลเลย** (ไม่ต้องสมัครบริการส่งอีเมล) — ข้อมูลทั้งหมดดูได้ในเว็บ + กระดิ่งแจ้งเตือน
- Turnstile ใช้ test key (ผ่านเสมอ)

### ทดลองตามลำดับ
1. เปิด `/admin` → ระบบพาไป `/admin/setup` สร้างบัญชี Master (ทำได้ครั้งเดียว)
   (ถ้าต้องการ เปิด 2FA ได้ที่เมนู "ความปลอดภัยบัญชี" — ไม่บังคับ)
2. **ตั้งค่าร้าน**: ใส่ชื่อร้าน, พร้อมเพย์, เลขบัญชี
3. **หมวดหมู่** → เพิ่ม เช่น 🎬 ดูหนัง
4. **สินค้า** → เพิ่มสินค้า → ระบบพาไปหน้าสต็อก → วางรหัส เช่น
   `nf1@mail.com | pass111 | จอ 1 | 1234 | 2026-12-31`
5. เปิดหน้าร้าน `/` → **สมัครสมาชิก** (`/register`) → เข้าใช้ได้ทันที
   (หรือกด "ดำเนินการต่อด้วย Google" ถ้าตั้งค่า Google Login แล้ว — ดูหัวข้อด้านล่าง)
6. ค้นหา/กรอง → ใส่ตะกร้าหรือ "ซื้อเลย" (ต้อง login ก่อน ถ้ายังไม่ login ระบบพาไปหน้าเข้าสู่ระบบแล้วกลับมาเอง)
7. ยอมรับเงื่อนไข → หน้าชำระเงิน (QR + เลขบัญชี + นับถอยหลัง)
8. อัปรูปอะไรก็ได้เป็นสลิป → เห็นอีเมล/รหัสผ่าน/จอ/วันหมดอายุ + ปุ่มคัดลอก
9. `/account` → เห็นสินค้าที่ซื้อทุกชิ้น → กด **"แจ้งปัญหา"** → เลือกหัวข้อ + เขียนรายละเอียด + แนบรูป
10. หลังบ้าน **แจ้งปัญหา** → ตอบกลับ / **เปลี่ยนบัญชีใหม่** / ปิดเรื่อง → ฝั่งลูกค้าเห็นกระดิ่ง 🔔 มีตัวเลข
11. **ทีมงาน & สิทธิ์** → เพิ่มอีเมลทีมงาน + ติ๊กสิทธิ์ → ได้ลิงก์เชิญบนหน้าจอ → คัดลอกส่งให้ทีมงานทาง LINE
12. **ประวัติการแก้ไข** → เห็นทุกการกระทำของทีมงาน

> **ลูกค้าลืมรหัสผ่าน:** ให้เข้าด้วย Google (ถ้าเป็นอีเมล Google) หรือแอดมินเปิดเมนู **ลูกค้า** → เลือกคน →
> **"สร้างลิงก์ตั้งรหัสผ่านใหม่"** แล้วคัดลอกส่งให้ลูกค้าทาง LINE/Facebook (ใช้ได้ครั้งเดียว 24 ชม. · ตรวจสอบตัวตนก่อนส่ง)
>
> ออเดอร์ที่ซื้อก่อนมีระบบสมาชิก จะเข้ามาอยู่ในบัญชีอัตโนมัติเมื่อลูกค้าเข้าสู่ระบบด้วย Google ที่ใช้อีเมลเดียวกัน

### เปิดใช้ "เข้าสู่ระบบด้วย Google" (ไม่บังคับ)
ถ้าไม่ตั้งค่า ปุ่ม Google จะถูกซ่อน ลูกค้ายังสมัครด้วยอีเมล/รหัสผ่านได้ตามปกติ

1. [Google Cloud Console](https://console.cloud.google.com/) → สร้าง project → **APIs & Services → OAuth consent screen**
   เลือก External, ใส่ชื่อร้าน + อีเมลติดต่อ, scope ใช้แค่ `openid`, `email`, `profile` แล้วกด Publish
2. **Credentials → Create credentials → OAuth client ID** → ชนิด *Web application*
3. **Authorized redirect URIs** ใส่ทุกที่ที่เว็บรัน:
   - `http://localhost:5173/auth/google/callback` (ในเครื่อง)
   - `https://preview.<โดเมน>/auth/google/callback` (preview)
   - `https://<โดเมน>/auth/google/callback` (production)
4. นำ Client ID / Client secret ไปใส่ `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` ใน `.dev.vars` (ในเครื่อง) หรือ `wrangler secret put` (บน Cloudflare)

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
npx wrangler secret put GOOGLE_CLIENT_ID       # ไม่บังคับ: เข้าสู่ระบบด้วย Google (ดูหัวข้อด้านบน)
npx wrangler secret put GOOGLE_CLIENT_SECRET
# ไม่บังคับ: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, DISCORD_WEBHOOK_URL
```

> ⚠️ **สำรอง ENCRYPTION_KEY ไว้ในที่ปลอดภัย** ถ้าหาย รหัสบัญชีที่เก็บไว้ทั้งหมดจะเปิดไม่ได้

แก้ค่าใน `wrangler.jsonc` → `vars`: `TURNSTILE_SITE_KEY`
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
- [ ] สมัครสมาชิกด้วยอีเมล/รหัสผ่าน → เข้าใช้ได้ทันที · ลิงก์ตั้งรหัสผ่านใหม่จากหลังบ้านใช้ได้
- [ ] เข้าสู่ระบบด้วย Google ได้ (redirect URI ของโดเมนจริงตั้งไว้ใน Google Console แล้ว)
- [ ] แจ้งปัญหาพร้อมรูป → แอดมินตอบ → กระดิ่งฝั่งลูกค้าขึ้นตัวเลข
- [ ] ตั้ง Telegram หรือ Discord แล้วได้แจ้งเตือนเมื่อขายได้
