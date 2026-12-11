# หลายร้าน (shops/)

โค้ดชุดเดียว deploy ได้หลายร้าน แต่ละร้านมีโฟลเดอร์ `shops/<รหัสร้าน>/` ของตัวเอง

```
shops/
├─ _example/          ตัวอย่าง theme.css / home.tsx (ขึ้นต้นด้วย _ = CI ไม่ deploy)
└─ shop-b/
   ├─ wrangler.jsonc  บัญชี Cloudflare, D1, R2, โดเมน ของร้านนี้ (จำเป็น)
   ├─ theme.css       สีเฉพาะร้าน (ไม่บังคับ)
   └─ home.tsx        หน้าแรกเฉพาะร้าน (ไม่บังคับ)
```

- แต่ละร้านอยู่ในบัญชี Cloudflare ของตัวเองได้ (`account_id` ใน wrangler.jsonc)
- ร้านเช็คสลิปผ่าน Worker กลาง (`control/`) ด้วย `SLIP_PROVIDER=control` จึงไม่ต้องถือ key ของ Thunder/EasySlip — โควตาคุมที่ตัวกลาง
- แก้บั๊ก/เพิ่มฟีเจอร์ใน `app/` ครั้งเดียว push main แล้วได้ทุกร้าน

## ก่อนเริ่ม (ครั้งเดียว): deploy Worker กลาง

1. `npx wrangler d1 create shop-control` แล้วใส่ id ใน `control/wrangler.jsonc` (และตั้งโดเมน `routes` ถ้าต้องการ)
2. ตั้ง secret ของตัวกลาง:
   ```sh
   for s in THUNDER_API_KEY ADMIN_PASSWORD SESSION_SECRET ADMIN_API_TOKEN; do npx wrangler secret put $s -c control/wrangler.jsonc; done
   ```
3. `npm run control:migrate:prod && npm run control:deploy`
4. เปิด `https://<โดเมนตัวกลาง>/admin` แล้วล็อกอินด้วย ADMIN_PASSWORD
   - แนะนำ: เปิด Cloudflare Access ครอบ `/admin*` อีกชั้น (Zero Trust → Access → Applications)

หลังจากนี้ CI จะ deploy ตัวกลางให้เองทุกครั้งที่ push main

## เพิ่มร้านใหม่

**1. ให้ร้านเตรียมบัญชี Cloudflare** แล้วสร้าง API token (My Profile → API Tokens → Create Custom Token) สิทธิ์:
`Account · Workers Scripts · Edit`, `Account · D1 · Edit`, `Account · Workers R2 Storage · Edit`,
และถ้าใช้โดเมนของร้าน `Zone · Workers Routes · Edit` (โดเมนต้องอยู่ในบัญชีร้าน)
— หรือให้ร้านเพิ่มคุณเป็น member ของบัญชีแล้วสร้าง token เอง

**2. รันสคริปต์** (ลอง `--dry-run` ก่อนได้ — แสดงสิ่งที่จะทำโดยไม่ทำจริง)

```sh
CLOUDFLARE_API_TOKEN=<token ของร้าน> \
CONTROL_URL=https://<โดเมนตัวกลาง> CONTROL_ADMIN_TOKEN=<ADMIN_API_TOKEN> \
node scripts/new-shop.mjs --id shop-b --name "ร้าน B" --account <Account ID ของร้าน> --domain shop-b.com --plan basic
```

สคริปต์จะ: สร้าง D1 + R2 ในบัญชีร้าน → เขียน `shops/shop-b/wrangler.jsonc` → ลงทะเบียนกับตัวกลาง →
migrate → build + deploy → ตั้ง secret `SHOP_API_KEY`, `SESSION_SECRET`, `ENCRYPTION_KEY`

**3. ทำตามที่สคริปต์บอกตอนจบ**
- commit โฟลเดอร์ `shops/shop-b/`
- GitHub → Settings → Secrets and variables → Actions → เพิ่ม `CF_TOKEN_SHOP_B` = token ของร้าน
  (ชื่อ secret = `CF_TOKEN_` + รหัสร้านตัวใหญ่ โดยเปลี่ยน `-` เป็น `_`)
- เปิด `https://shop-b.com/admin/setup` เพื่อสร้างแอดมินของร้าน

โควตา วันหมดอายุ และการระงับร้าน ตั้งที่แดชบอร์ดตัวกลาง (`/admin` ของ control) — ไม่ต้อง deploy ใหม่

## โดเมน

โดเมนหนึ่งอยู่ได้ในบัญชี Cloudflare เดียว ร้านที่อยู่บัญชีอื่นจึงใช้ subdomain ของโดเมนคุณตรงๆ ไม่ได้

| ทางเลือก | วิธี |
|---|---|
| โดเมนของร้าน (แนะนำ) | ร้านย้ายโดเมนเข้าบัญชีตัวเอง แล้วใช้ `--domain` |
| `*.workers.dev` | ไม่ใส่ `--domain` — ใช้ URL ที่ wrangler แสดงตอน deploy |
| subdomain ของคุณ | ต้องใช้ Cloudflare for SaaS (custom hostnames) — ตั้งค่าเพิ่ม |

## ปรับหน้าตาเฉพาะร้าน

คัดลอกจาก `shops/_example/` มาแก้:

- **theme.css** — ทับตัวแปรสี `--color-brand-*` (ทั้งเว็บรวมหลังบ้าน). ตอนเปิดธีมคริสต์มาส สีคริสต์มาสจะทับในหน้าลูกค้า
- **home.tsx** — แทนหน้าแรกทั้งหน้า ได้ `loaderData` ชุดเดียวกับหน้าแรกปกติ (`featured`, `bestSellers`, `newest`, `counts`)
  และ import คอมโพเนนต์ของแอปด้วย `~/...` ได้

ลองดูในเครื่อง: `SHOP=shop-b npm run build` (CI build ทุกร้านทุกครั้ง — ถ้า home.tsx พังจะรู้ก่อน merge)

> อย่า fork โค้ดแยกร้าน — ใส่ความต่างไว้ในโฟลเดอร์ร้านเท่านั้น จะได้อัปเดตทุกร้านพร้อมกันได้
> ถ้าร้านไหนอยากได้มากกว่าหน้าแรก ให้เพิ่มจุด override แบบเดียวกัน (virtual module ใน `vite.config.ts`)

## คำสั่งที่ใช้บ่อย

```sh
SHOP=shop-b npm run build && CLOUDFLARE_API_TOKEN=... npx wrangler deploy   # deploy ร้านเดียวด้วยมือ
npx wrangler secret put TELEGRAM_BOT_TOKEN -c shops/shop-b/wrangler.jsonc   # ตั้ง secret เพิ่ม
npx wrangler d1 migrations apply DB --remote -c shops/shop-b/wrangler.jsonc # migrate ร้านเดียว
```

## ข้อควรรู้

- ร้านที่อยู่บัญชีตัวเองแก้โค้ดใน Worker ของตัวเองได้ แต่ข้ามโควตาสลิปไม่ได้ เพราะ key อยู่ที่ตัวกลาง
- พื้นที่ R2 ร้านจ่ายเงินเอง ยอดที่ร้านรายงานไปที่ตัวกลางใช้ดูภาพรวม (และกันอัปรูปสินค้าเกินลิมิตในแอป) ไม่ใช่การบังคับจากฝั่ง Cloudflare
- ถ้าตัวกลางล่ม: สลิปใหม่เข้าคิว "รอตรวจสลิป" ให้แอดมินร้านตรวจเอง การอัปรูปไม่ถูกบล็อก
