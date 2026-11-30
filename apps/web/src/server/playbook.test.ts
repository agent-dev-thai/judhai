import { describe, expect, it } from "vitest";

import { findPlaybook, playbookPlan } from "@/server/playbook";

const DEMO = "แม่ป่วยเส้นเลือดสมอง ใกล้ออกจาก รพ. ต้องดูแลที่บ้าน ต้องทำอะไรบ้าง";

describe("playbooks", () => {
  it("matches the demo situation and nothing unrelated", () => {
    expect(findPlaybook(DEMO)?.id).toBe("parent-home-care");
    expect(findPlaybook("พ่อเป็นอัมพาต กลับมาอยู่บ้านแล้ว")?.id).toBe("parent-home-care");
    expect(findPlaybook("ต่อภาษีรถยังไง")).toBeNull();
    expect(findPlaybook("พ่อเสียชีวิตที่โรงพยาบาลเมื่อคืน ต้องทำอะไรบ้าง")?.id).toBe("family-death");
    expect(findPlaybook("แจ้งตายต้องใช้เอกสารอะไร")).toBeNull();
    expect(findPlaybook("แม่ป่วยเส้นเลือดสมอง")).toBeNull();
  });

  it("asks its own question first, and plans its tasks after an option", () => {
    const playbook = findPlaybook(DEMO)!;
    expect(playbookPlan(playbook, "th", null, false)?.clarify?.options).toContain("บัตรทอง");
    expect(playbookPlan(playbook, "th", null, true)).toBeNull();

    const gold = playbookPlan(playbook, "th", "บัตรทอง", true)!;
    expect(gold.clarify).toBeNull();
    expect(gold.tasks).toHaveLength(6);
    expect(gold.tasks[0].query_th).toBe("สิทธิบัตรทอง ผู้ป่วยติดเตียง บริการที่บ้าน");
    expect(gold.tasks[0].pins).toHaveLength(2);
    expect(gold.notes).toContain("ผู้ดูแลคนพิการ");

    const sso = playbookPlan(playbook, "en", "Social security", true)!;
    expect(sso.tasks[0].query_th).toBe("สิทธิประกันสังคม ผู้ป่วยติดเตียง บริการที่บ้าน");
    expect(sso.tasks[0].pins).toHaveLength(0);
    expect(sso.tasks[0].label).toBe("Health-scheme care at home");
  });

  it("leaves a reply that is none of its options to the ordinary planner", () => {
    expect(playbookPlan(findPlaybook(DEMO)!, "th", "ประกันชีวิตเอกชน", true)).toBeNull();
  });
});
