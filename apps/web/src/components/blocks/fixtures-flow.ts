import type { BlockData } from "./types";

export const flowFixtures: { title: string; code: string; block: BlockData }[] = [
  { title: "ตัวเลือกด่วน", code: "C19", block: { kind: "quick-replies", options: ["ไปทำที่ไหนได้บ้าง", "ต้องใช้เอกสารอะไร", "ให้คนอื่นไปแทนได้ไหม"] } },
  { title: "คำถามคัดกรอง", code: "C20", block: { kind: "choice-picker", question: "ตอนนี้คุณอายุเท่าไหร่คะ", why: "ใช้คำนวณอัตราเบี้ยยังชีพ ไม่บันทึก", options: ["60–69", "70–79", "80–89", "90+"] } },
  { title: "จองคิว", code: "C21", block: { kind: "booking", office: "เขตจตุจักร", dayLabel: "พรุ่งนี้", slots: ["09:30", "10:00", "13:30", "14:00"] } },
  { title: "แบบฟอร์ม / เอกสาร", code: "C22", block: { kind: "document", title: "แบบคำขอมีบัตร (บ.ป.1)", meta: "กรมการปกครอง · 2 หน้า", url: "https://www.dopa.go.th/", format: "PDF" } },
  { title: "ไปต่อที่ระบบทางการ", code: "C23", block: { kind: "handoff", domain: "bangkok.go.th", title: "ลงทะเบียนเบี้ยยังชีพออนไลน์", url: "https://www.bangkok.go.th/" } },
  { title: "ติดต่อเจ้าหน้าที่", code: "C24", block: { kind: "hotline", name: "สายด่วนกรมการปกครอง", number: "1548" } },
  { title: "กำลังค้นข้อมูล", code: "C25", block: { kind: "searching", steps: [{ label: "กรมการปกครอง · ระเบียบทำบัตร", done: true }, { label: "กรุงเทพมหานคร · จุดบริการด่วน", done: true }, { label: "ตรวจเวลาเปิดทำการวันนี้", done: false }] } },
  { title: "ไม่แน่ใจ / นอกขอบเขต", code: "C26", block: { kind: "uncertain", text: "ระเบียบเรื่องนี้อาจต่างกันในแต่ละเขต ยังไม่มีข้อมูลยืนยันของเขตบางกะปิ", actions: [{ label: "โทรถามเขต", href: "tel:021234567" }, { label: "ถามเรื่องอื่น", ask: "ขอถามเรื่องอื่น" }] } },
  { title: "ป้องกันข้อมูลส่วนตัว", code: "C27", block: { kind: "privacy-guard", original: "เลขบัตรผม 1-2345-67890-12-3 ครับ", text: "เลขบัตรผม 1-XXXX-XXXXX-XX-X ครับ", notice: "เราปิดบังเลขบัตรประชาชนให้แล้ว ไม่ต้องใช้เลขนี้เพื่อสอบถามข้อมูล" } },
  { title: "เชื่อมต่อไม่ได้", code: "C28", block: { kind: "offline" } },
  { title: "อ่านเอกสารจากรูป", code: "C29", block: { kind: "doc-reader", question: "ใบแจ้งประเมินภาษีที่ดินและสิ่งปลูกสร้าง", fields: [{ label: "จาก", value: "สำนักงานเขตจตุจักร" }, { label: "ต้องทำ", value: "ชำระภาษี" }, { label: "ยอด", value: "1,250 บาท" }, { label: "ภายใน", value: "30 เม.ย. 2570" }], mock: true } },
  { title: "เหตุฉุกเฉิน", code: "C30", block: { kind: "emergency", lines: [{ number: "1669", text: "เจ็บป่วยฉุกเฉิน อุบัติเหตุ" }, { number: "191", text: "เหตุร้าย ถูกทำร้าย" }, { number: "1323", text: "อยากคุยเรื่องความเครียด ความทุกข์ใจ" }, { number: "1300", text: "ถูกกระทำรุนแรง ต้องการที่พักพิง" }] } },
  { title: "ยังไม่มีสิทธิ", code: "C31", block: { kind: "not-eligible", title: "ตอนนี้ยังไม่ถึงเกณฑ์เบี้ยยังชีพค่ะ", reason: "เบี้ยยังชีพเริ่มเมื่ออายุครบ 60 ปี คุณอายุ 58 ปี อีกประมาณ 2 ปีจะลงทะเบียนได้", alternatives: ["บัตรสวัสดิการแห่งรัฐ (ถ้ารายได้ไม่เกินเกณฑ์)", "สิทธิรักษาพยาบาล บัตรทอง"], actions: [{ label: "เช็คสิทธิอื่น", ask: "เช็คสิทธิอื่นให้หน่อย" }, { label: "เตือนเมื่อถึงเวลา", icon: "calendar", ask: "เตือนฉันเมื่อถึงเวลาลงทะเบียน" }] } },
  { title: "ถามกลับเมื่อไม่ชัด", code: "C32", block: { kind: "clarify-pick", question: "หมายถึงบัตรไหนคะ", options: [{ label: "บัตรประชาชน", icon: "id-card", hint: "บัตรประจำตัวประชาชน" }, { label: "บัตรทอง", icon: "heart", hint: "สิทธิรักษาพยาบาล" }, { label: "บัตรสวัสดิการแห่งรัฐ", icon: "receipt", hint: "บัตรสวัสดิการสำหรับผู้มีรายได้น้อย" }] } },
  { title: "ขอความยินยอมส่งข้อมูล", code: "C33", block: { kind: "consent", to: "สำนักงานเขตจตุจักร", purpose: "ลงทะเบียนรับเบี้ยยังชีพผู้สูงอายุ", fields: ["ชื่อ–นามสกุล", "เลขประจำตัวประชาชน", "ที่อยู่ตามทะเบียนบ้าน"] } },
  { title: "สอนทีละภาพ", code: "C36", block: { kind: "visual-guide", steps: [{ text: "เปิดแอป ThaiD แล้วกดปุ่ม “ลงทะเบียน” ด้านล่าง" }, { text: "กรอกเลขบัตรประชาชนและวันเดือนปีเกิด" }, { text: "ยืนยันตัวตนด้วยใบหน้า" }, { text: "ตั้งรหัส PIN 6 หลัก" }] } },
  { title: "ชำระเงินอย่างปลอดภัย", code: "C37", block: { kind: "safe-payment", title: "ช่องทางชำระภาษีที่ดินที่ถูกต้อง", channels: ["สแกน QR บนใบแจ้งด้วยแอปธนาคาร", "ชำระที่สำนักงานเขตจตุจักร"], official: { domain: "bangkok.go.th" }, warning: "เจ้าหน้าที่จะไม่โทรมาให้โอนเงิน และไม่ส่งลิงก์ชำระเงินทาง SMS หรือ LINE" } },
];
