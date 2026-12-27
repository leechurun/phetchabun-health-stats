# ศูนย์ข้อมูลข่าวสารสถิติสาธารณสุขจังหวัดเพชรบูรณ์ (PHIC)

**Phetchabun Provincial Public Health Information Center** — ระบบศูนย์ข้อมูลข่าวสารสถิติสาธารณสุขระดับจังหวัดเพชรบูรณ์ (รหัสจังหวัด `67` · เขตสุขภาพที่ `2`) ครอบคลุม **11 อำเภอ 117 ตำบล และหน่วยบริการสุขภาพทุกสังกัด** พัฒนาและเผยแพร่ผ่าน **GitHub Pages** เชื่อมต่อฐานข้อมูล **Google Sheets (17 แท็บ)** และ **Google Apps Script API**

## ลิงก์เข้าใช้งาน
- **เว็บไซต์ระบบ (GitHub Pages):** https://leechurun.github.io/phetchabun-health-stats/
- **ฐานข้อมูล Google Sheets (17 แท็บ):** https://docs.google.com/spreadsheets/d/1MLGWc_eOe6D4ZyxoXHBdM71wIC7XcQjonGbqg7SmXM0/edit
- **โฟลเดอร์ Google Drive (`service core`):** https://drive.google.com/drive/folders/1Oqdedl_IQ4I7GI-xfevSxjicxyt4Bgij

---

## แหล่งข้อมูลที่เชื่อมโยงครบทั้ง 6 แหล่ง
1. **ระบบบัญชีข้อมูลเปิดภาครัฐ MoPH Open Data** (`https://opendata.moph.go.th/`) — รองรับการดึงอัตโนมัติผ่าน Apps Script (`POST /api/report_data`, `province: "67"`, pagination 1,000 แถว, ตั้งเวลาซิงค์ทุกวัน 06:00 น.)
2. **รายงานสถิติและทรัพยากรสาธารณสุข กองยุทธศาสตร์และแผนงาน สป.สธ.** (`https://spd.moph.go.th/`) — ตารางมาตรฐาน 2 ภาษาครบ 6 ตาราง (`T-1.5`, `T-5.3`, `T-5.4`, `T-5.5`, `T-5.6`, `T-7.2`) พร้อมตรวจสอบสูตรคำนวณและ Cross-check `T-1.5 ↔ T-7.2`
3. **กบรส. (กองบริหารการสาธารณสุข)** — ทะเบียนโรงพยาบาลและหน่วยบริการสุขภาพ (`HealthFacilities` — รหัส 5 หลัก HCODE, ระดับบริการ S/M1/M2/F1-F3/ปฐมภูมิ, จำนวนเตียงตามกรอบ/เตียงจริง, สังกัด) พร้อมนำเข้า CSV รพ.สต. ครบ 155 แห่ง
4. **HDC จังหวัดเพชรบูรณ์** (`https://pbn.hdc.moph.go.th/`) — ตัวชี้วัดสุขภาพสำคัญรายหมวดยุทธศาสตร์ (`HDC_KPIs` — NCDs, แม่และเด็ก, วัณโรค, EPI, ผู้สูงอายุ, สุขภาพจิต) ผูก `tableName` ตรงกับ MoPH Open Data
5. **ข้อมูลนำเข้าเองโดยหน่วยงาน (Custom Reports)** — คลังรายงานที่ **เพิ่ม ลบ แก้ไขรายงานได้อิสระ** ทั้งโครงสร้างคอลัมน์ แถวข้อมูล และอัปโหลด/วางไฟล์ CSV พร้อมเผยแพร่หน้าบ้านทันที
6. **สำนักทะเบียนราษฎร์ กระทรวงมหาดไทย (DOPA)** (`https://stat.bora.dopa.go.th/`) — ฐานรหัสพื้นที่จังหวัดเพชรบูรณ์ครบ **11 อำเภอ (`6701`–`6711`) และ 117 ตำบล (`670101`–`671107`)** พร้อมประชากรทะเบียนราษฎร์และนำเข้า CSV เพิ่มเติมได้

---

## โครงสร้างฐานข้อมูล Google Sheets (17 แท็บ)
- **ตารางมาตรฐาน สป.สธ.:** `T1_5_VitalStats`, `T5_3_CausesOfDeath`, `T5_4_HospitalsByType`, `T5_5_FacilitiesByDistrict`, `T5_6_PersonnelByDistrict`, `T7_2_BirthsDeathsBySex`, `Population`
- **ศูนย์ข้อมูล 6 แหล่งและพื้นที่:** `DataSources`, `GeoMaster` (128 แถว: 11 อำเภอ + 117 ตำบล), `HealthFacilities` (กบรส.), `HDC_KPIs` (HDC/Open Data), `DOPA_Population` (มท.), `CustomReports` (รายงานนำเข้าเอง), `SyncLog`
- **ระบบและการควบคุม:** `Config`, `AdminUsers` (บัญชีเริ่มต้น `admin` / `phetchabun2569`), `AuditLog`

## วิธีเปิดใช้งาน Google Sheets Live Sync & Auto-Sync 06:00 น.
1. เปิดฐานข้อมูล Google Sheets → เมนู **ส่วนขยาย (Extensions) → Apps Script**
2. นำโค้ดจากไฟล์ [`apps-script/Code.gs`](./apps-script/Code.gs) ไปวางทับแล้วบันทึก
3. กด **Deploy → New deployment → Web app** (Execute as: **Me**, Who has access: **Anyone**)
4. นำ Web App URL ไปวางในเมนู **ระบบหลังบ้าน → ตั้งค่า Apps Script & รหัสผ่าน** (หรือใส่ใน `assets/js/config.js`)
5. *(ทางเลือก)* ในหน้า Apps Script เลือกรันฟังก์ชัน `setupDailyAutoSyncTrigger` 1 ครั้ง เพื่อเปิดระบบซิงค์ MoPH Open Data อัตโนมัติทุกวันเวลา 06:00 น.
