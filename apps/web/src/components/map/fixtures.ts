import type { MapPlace } from "./map-art";

/** Board 04's content. Coordinates are real but approximate (dev fixtures only); no distance is set, the browser computes it from the visitor's position. */
export const boardPlaces: MapPlace[] = [
  {
    id: "mochit-fast",
    name: "จุดบริการด่วน สถานีหมอชิต",
    shortName: "หมอชิต",
    mapLabel: "สถานีหมอชิต",
    service: "ทำบัตรประชาชน",
    hours: "ถึง 20:00",
    open: true,
    lat: 13.8023,
    lng: 100.5538,
    travelMin: 6,
    phone: "1555",
    agency: "กรุงเทพมหานคร",
    hoursDetail: "จันทร์–ศุกร์ 09:00–20:00\nเสาร์–อาทิตย์ และวันหยุด 10:00–18:00\nจองคิวล่วงหน้าได้ในแอป BMA Q",
    checklist: ["เอกสารที่มีรูปถ่ายซึ่งราชการออกให้", "ค่าธรรมเนียม 100 บาท", "ถ้าไม่มีเอกสาร ให้พาเจ้าบ้านไปด้วย"],
  },
  {
    id: "chatuchak-district",
    name: "สำนักงานเขตจตุจักร",
    shortName: "เขตจตุจักร",
    mapLabel: "เขตจตุจักร",
    service: "ทำบัตรประชาชน",
    hours: "ถึง 15:30",
    open: true,
    lat: 13.8272,
    lng: 100.5596,
    travelMin: 12,
    phone: "02-5412-3456",
    agency: "กรุงเทพมหานคร",
    hoursDetail: "วันทำการ 08:30–15:30\nปิดเสาร์–อาทิตย์ และวันหยุดราชการ",
    checklist: ["เอกสารที่มีรูปถ่ายซึ่งราชการออกให้", "ค่าธรรมเนียม 100 บาท", "ถ้าไม่มีเอกสาร ให้พาเจ้าบ้านไปด้วย"],
  },
];
