import type { BlockData } from "./types";

export const basicsFixtures: { title: string; code: string; block: BlockData }[] = [
  { code: "C01", title: "ข้อความตอบ", block: { kind: "text", text: "ไม่ต้องแจ้งความค่ะ ยื่นทำบัตรใหม่ที่สำนักงานเขตใดก็ได้ **ภายใน 60 วัน**" } },
  {
    code: "C02",
    title: "ขั้นตอน",
    block: {
      kind: "steps",
      steps: [
        { title: "ไม่ต้องแจ้งความ", detail: "แจ้งบัตรหายที่สำนักทะเบียนได้เลย" },
        { title: "ยื่นภายใน 60 วัน", detail: "สำนักงานเขตหรืออำเภอใดก็ได้" },
        { title: "ค่าธรรมเนียม 100 บาท", detail: "จ่ายตอนยื่นคำขอ" },
      ],
    },
  },
  { code: "C03", title: "รายการที่ต้องเตรียม", block: { kind: "checklist", items: ["บัตรเดิม (ถ้ายังมี)", "เอกสารราชการที่มีรูปถ่าย", "เงิน 100 บาท"] } },
  { code: "C04", title: "กล่องเตือน (เหลือง)", block: { kind: "callout", tone: "warning", text: "ถ้าบัตรถูกขโมย ควรแจ้งความด้วย กันการแอบอ้าง" } },
  { code: "C04", title: "กล่องเตือน (ฟ้า)", block: { kind: "callout", tone: "info", text: "จุดบริการด่วนเปิดวันเสาร์–อาทิตย์" } },
  { code: "C04", title: "กล่องเตือน (เขียว)", block: { kind: "callout", tone: "success", text: "บันทึกคิวลงปฏิทินแล้ว" } },
  {
    code: "C05",
    title: "แหล่งที่มา",
    block: {
      kind: "sources",
      sources: [
        { title: "การทำบัตรประชาชนกรณีบัตรหาย", url: "https://www.bora.dopa.go.th/", agency: "กรมการปกครอง", checkedAt: "2026-11-20", sourceType: "thai_gov" },
        { title: "จุดบริการด่วน", url: "https://www.bangkok.go.th/", agency: "กรุงเทพมหานคร", checkedAt: "2026-11-20", sourceType: "thai_gov" },
        { title: "ขอใช้ไฟฟ้าใหม่", url: "https://www.mea.or.th/", agency: "การไฟฟ้านครหลวง", checkedAt: "2026-11-27", sourceType: "thai_public" },
        { title: "วีซ่าเชงเกน", url: "https://bangkok.diplo.de/", agency: "สถานเอกอัครราชทูตเยอรมนี", checkedAt: "2026-11-28", sourceType: "foreign_gov" },
      ],
    },
  },
  { code: "C06", title: "แถบปุ่มใต้คำตอบ", block: { kind: "actions" } },
  { code: "C11", title: "ผลตรวจสิทธิ", block: { kind: "eligibility", label: "เบี้ยยังชีพที่มีสิทธิได้รับ", amount: "700", unit: "บาท / เดือน" } },
  {
    code: "C12",
    title: "ตารางเปรียบเทียบ",
    block: {
      kind: "table",
      rows: [
        { label: "60–69 ปี", value: "600 บาท" },
        { label: "70–79 ปี", value: "700 บาท" },
        { label: "80–89 ปี", value: "800 บาท" },
        { label: "90 ปีขึ้นไป", value: "1,000 บาท" },
      ],
      highlight: 1,
    },
  },
  {
    code: "C13",
    title: "ค่าใช้จ่าย",
    block: {
      kind: "fees",
      rows: [
        { label: "ค่าธรรมเนียมบัตรหาย", value: "100 บาท" },
        { label: "ค่าปรับ ถ้าเกิน 60 วัน", value: "ไม่เกิน 100 บาท" },
      ],
      total: { label: "ต้องเตรียม (ยื่นตรงเวลา)", value: "100 บาท" },
    },
  },
  { code: "C14", title: "วันครบกำหนด", block: { kind: "deadline", dateIso: "2027-01-25", label: "ยื่นทำบัตรใหม่ภายในวันนี้", daysLeft: 60, note: "นับจากวันที่บัตรหาย" } },
  {
    code: "C34",
    title: "สรุปเอาไปใช้",
    block: {
      kind: "takeaway",
      title: "ทำบัตรประชาชนใหม่ กรณีบัตรหาย",
      rows: [
        { label: "ไปที่", value: "จุดบริการด่วน สถานีหมอชิต" },
        { label: "เวลา", value: "เสาร์ 10:00–18:00" },
        { label: "เอาไป", value: "ใบขับขี่ หรือพาสปอร์ต" },
        { label: "เงิน", value: "100 บาท" },
      ],
    },
  },
  {
    code: "C38",
    title: "ดูเพิ่มทีละส่วน",
    block: {
      kind: "expandable",
      sections: [
        { title: "ใครต้องยื่นภาษี", body: "ผู้มีเงินได้ตามเกณฑ์ของกรมสรรพากร แม้ไม่ต้องจ่ายภาษีก็อาจต้องยื่นแบบ" },
        { title: "ลดหย่อนอะไรได้บ้าง", body: "เช่น ค่าลดหย่อนส่วนตัว ประกันสังคม และเบี้ยประกันบางประเภท" },
        { title: "ยื่นออนไลน์อย่างไร", body: "ยื่นผ่านระบบของกรมสรรพากร ถามรัฐจะพาไปทีละขั้น" },
      ],
    },
  },
];
