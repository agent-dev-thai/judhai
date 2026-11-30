import { describe, expect, it } from "vitest";

import { districtHint, foreignCountryNamed, sourceWeight } from "@/server/retrieve";

const intent = (district_mention: string | null, query_th = "") => ({ district_mention, query_th });

describe("districtHint", () => {
  it("turns the district the model names into the slug the index stores", () => {
    expect(districtHint(undefined, intent("บางนา"))).toBe("bangna");
    expect(districtHint(undefined, intent("เขตห้วยขวาง"))).toBe("huaikhwang");
    expect(districtHint(undefined, intent("Lat Phrao"))).toBe("latphrao");
    expect(districtHint(undefined, intent("ทวีวัฒนา"))).toBe("thawiwatthana");
  });

  it("falls back to a district named in the search query", () => {
    expect(districtHint(undefined, intent(null, "ย้ายทะเบียนบ้าน สำนักงานเขตบางแค"))).toBe("bangkhae");
    expect(districtHint(undefined, intent(null, "ต่ออายุบัตรประชาชน"))).toBeNull();
  });

  it("prefers the district the client sent, by slug or by name", () => {
    expect(districtHint("yannawa", intent("บางนา"))).toBe("yannawa");
    expect(districtHint("ยานนาวา", intent(null))).toBe("yannawa");
    expect(districtHint("not-a-district", intent("บางนา"))).toBe("bangna");
  });
});

describe("sourceWeight", () => {
  it("ranks the Thai government first, then Thai public bodies, foreign governments and private providers", () => {
    const order = ["thai_gov", "thai_public", "foreign_gov", "private"].map(sourceWeight);
    expect(order).toEqual([...order].sort((a, b) => b - a));
    expect(sourceWeight("thai_gov")).toBe(1);
  });

  it("treats an unknown type as the least trusted", () => {
    expect(sourceWeight("something-else")).toBe(sourceWeight("private"));
    expect(sourceWeight(undefined)).toBe(sourceWeight("private"));
  });
});

describe("foreignCountryNamed", () => {
  it("matches the country in a foreign office's name against the question", () => {
    expect(foreignCountryNamed("รัฐบาลสหราชอาณาจักร (GOV.UK)", "คนไทยเดินทางไปเที่ยวสหราชอาณาจักรต้องขอวีซ่าประเภทใด")).toBe(true);
    expect(foreignCountryNamed("สถานเอกอัครราชทูตออสเตรเลีย ณ กรุงเทพฯ", "คนไทยเดินทางไปออสเตรเลียต้องขอวีซ่าหรือไม่")).toBe(true);
    expect(foreignCountryNamed("กระทรวงมหาดไทยออสเตรเลีย (ตรวจคนเข้าเมือง)", "วีซ่าออสเตรเลีย")).toBe(true);
    expect(foreignCountryNamed("สถานเอกอัครราชทูตสหพันธ์สาธารณรัฐเยอรมนี ณ กรุงเทพฯ", "ขอวีซ่าเชงเก้นไปเยอรมนี")).toBe(true);
    expect(foreignCountryNamed("รัฐบาลสหราชอาณาจักร (GOV.UK)", "วีซ่าท่องเที่ยวอังกฤษสำหรับคนไทย")).toBe(true);
    expect(foreignCountryNamed("คณะกรรมาธิการยุโรป (กิจการภายใน)", "ยื่นวีซ่าเชงเก้นต้องใช้อะไร")).toBe(true);
    expect(foreignCountryNamed("รัฐบาลสหราชอาณาจักร (GOV.UK)", "UK visitor visa")).toBe(true);
    expect(foreignCountryNamed("สถานเอกอัครราชทูตฝรั่งเศส ณ กรุงเทพฯ", "ทำ visa อย่างไรสำหรับการไป paris")).toBe(true);
    expect(foreignCountryNamed("สถานเอกอัครราชทูตฝรั่งเศส ณ กรุงเทพฯ", "ขอวีซ่าไปปารีส")).toBe(true);
    expect(foreignCountryNamed("คณะกรรมาธิการยุโรป (กิจการภายใน)", "ขอวีซ่าไปปารีส")).toBe(true); // a Schengen country
  });

  it("does not match another country, a Thai question about Thailand, or a missing name", () => {
    expect(foreignCountryNamed("รัฐบาลสหราชอาณาจักร (GOV.UK)", "คนไทยไปญี่ปุ่นต้องขอวีซ่าไหม")).toBe(false);
    expect(foreignCountryNamed("สถานเอกอัครราชทูตออสเตรเลีย ณ กรุงเทพฯ", "ต่างชาติขอวีซ่าท่องเที่ยวมาไทย")).toBe(false);
    expect(foreignCountryNamed(null, "วีซ่าอังกฤษ")).toBe(false);
  });
});
