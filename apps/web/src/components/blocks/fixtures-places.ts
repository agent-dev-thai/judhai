import type { BlockData } from "./types";

export const placesFixtures: { title: string; code: string; block: BlockData }[] = [
  {
    code: "C07",
    title: "ขอตำแหน่ง",
    block: { kind: "location-request" },
  },
  {
    code: "C08",
    title: "แผนที่หลายจุด",
    block: {
      kind: "map-list",
      places: [
        {
          id: "mochit-fast",
          name: "จุดบริการด่วน สถานีหมอชิต",
          hours: "ถึง 20:00",
          open: true,
          lat: 13.8023,
          lng: 100.5538,
          phone: "1555",
          travelMin: 8,
        },
        {
          id: "chatuchak-district",
          name: "สำนักงานเขตจตุจักร",
          hours: "วันทำการ 08:30–15:30",
          open: true,
          lat: 13.8286,
          lng: 100.5622,
          phone: "02-5412-3456",
          travelMin: 12,
        },
      ],
    },
  },
  {
    code: "C09",
    title: "การ์ดสถานที่",
    block: {
      kind: "place-card",
      canBook: true,
      place: {
        id: "chatuchak-district",
        name: "สำนักงานเขตจตุจักร",
        hours: "ปิด 15:30",
        open: true,
        distanceKm: 2.8,
        travelMin: 12,
        phone: "02-5412-3456",
        lat: 13.8286,
        lng: 100.5604,
      },
    },
  },
  {
    code: "C10",
    title: "คิวตอนนี้",
    block: { kind: "live-queue", office: "งานทะเบียน เขตจตุจักร", waiting: 12, waitMin: 25, updatedAgoMin: 5, mock: true },
  },
  {
    code: "C15",
    title: "สภาพอากาศ",
    block: {
      kind: "weather",
      area: "เขตจตุจักร",
      when: "พรุ่งนี้",
      tempC: 32,
      summary: "ฝนฟ้าคะนองช่วงบ่าย",
      rainPct: 70,
      bestWindow: "09:00–11:00",
      source: "กรมอุตุนิยมวิทยา",
    },
  },
  {
    code: "C16",
    title: "คุณภาพอากาศ / ฝุ่น PM2.5",
    block: {
      kind: "air-quality",
      pm25: 52,
      summary: "เริ่มมีผลต่อสุขภาพ",
      advice: "ใส่หน้ากากกันฝุ่น ลดกิจกรรมกลางแจ้ง",
      week: [
        { day: "จ", pm25: 30 },
        { day: "อ", pm25: 46 },
        { day: "พ", pm25: 52 },
        { day: "พฤ", pm25: 40 },
        { day: "ศ", pm25: 26 },
        { day: "ส", pm25: 18 },
        { day: "อา", pm25: 14 },
      ],
      source: "กรมควบคุมมลพิษ",
      mock: true,
    },
  },
  {
    code: "C17",
    title: "ประกาศในเมือง",
    block: {
      kind: "city-alert",
      title: "น้ำท่วมขังถนนวิภาวดีฯ ขาออก",
      detail: "หลีกเลี่ยงเส้นทางนี้ถึง 18:00",
      updatedAt: "14:20",
      source: "กรุงเทพมหานคร",
    },
  },
  {
    code: "C18",
    title: "ติดตามสถานะ",
    block: {
      kind: "status-tracker",
      title: "แจ้งไฟถนนดับ · ซอยลาดพร้าว 71",
      steps: [
        { label: "รับเรื่องแล้ว", at: "24 พ.ย. 09:12", done: true },
        { label: "ส่งต่อสำนักงานเขตลาดพร้าว", at: "24 พ.ย. 11:40", done: true },
        { label: "กำลังแก้ไข", note: "คาดว่าเสร็จภายใน 3 วัน", done: false },
        { label: "เสร็จสิ้น", done: false },
      ],
    },
  },
  {
    code: "C35",
    title: "เดินทางด้วยรถสาธารณะ",
    block: {
      kind: "transit",
      destination: "จุดบริการด่วน หมอชิต",
      totalMin: 18,
      busMin: 30,
      mock: true,
      legs: [
        { mode: "walk", title: "เดิน 4 นาที", detail: "ไปสถานีอารีย์", minutes: 4 },
        { mode: "bts", title: "BTS สายสุขุมวิท", detail: "อารีย์ → หมอชิต · 2 สถานี", minutes: 11 },
        { mode: "walk", title: "เดิน 3 นาที", detail: "ออกทางออกที่ระบุในแอปนำทาง", minutes: 3 },
      ],
    },
  },
];
