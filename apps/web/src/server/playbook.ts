/**
 * Playbooks: known situations with a vetted plan. When a message matches one, the plan flow uses its
 * clarifying question and tasks instead of asking the model for them, puts its known-good pages first in
 * each task's sources, and gives the writer extra notes. The answer is still written by the model from the
 * sources, so wording varies; only its shape is steered. A message that matches no playbook, or a reply
 * that is not one of a playbook's options, takes the ordinary plan flow.
 */
import type { Plan, PlanTask } from "@/server/plan";
import { bestPassage, type Hit } from "@/server/retrieve";
import { tokenize } from "@/server/thai";

type Text = { th: string; en: string };

/** A page to put first in a task's sources. `terms` pick its passage; the task's query is used without them. */
type Pin = { url: string; terms?: string[] };

type PlaybookTask = {
  label: Text;
  /** `{answer}` is replaced by the reader's reply to the clarifying question. */
  query_th: string;
  pins: Pin[];
  /** Pins apply only when the reply matches (for example the health-scheme page only for บัตรทอง). */
  pinWhen?: RegExp;
};

export type Playbook = {
  id: string;
  /** Every pattern must match the situation. */
  match: RegExp[];
  clarify: { question: Text; options: { th: string[]; en: string[] } };
  tasks: PlaybookTask[];
  /** Appended to the writer's plan instructions. English, like the rest of the prompt. */
  notes: string;
};

const DEP_CARD = "https://www.dep.go.th/th/rights-welfares-services/disabled-person-id-card";
const BKK = "https://webportal.bangkok.go.th/public/user_files_editor";

export const PLAYBOOKS: Playbook[] = [
  {
    id: "parent-home-care",
    match: [
      /เส้นเลือดสมอง|หลอดเลือดสมอง|stroke|อัมพฤกษ์|อัมพาต|ติดเตียง|bed-?ridden|paraly/i,
      /ออกจาก\s*(รพ|โรงพยาบาล)|กลับ(มา)?(อยู่)?(ที่)?บ้าน|ดูแล(ที่)?บ้าน|ดูแลเอง|home|discharg/i,
    ],
    clarify: {
      question: {
        th: "ผู้ป่วยใช้สิทธิรักษาแบบไหน",
        en: "Which health scheme does the patient use?",
      },
      options: {
        th: ["บัตรทอง", "ประกันสังคม", "สิทธิข้าราชการ", "ไม่แน่ใจ"],
        en: ["Gold card (UCS)", "Social security", "Civil servant scheme", "Not sure"],
      },
    },
    tasks: [
      {
        label: { th: "สิทธิรักษาและบริการถึงบ้าน", en: "Health-scheme care at home" },
        query_th: "สิทธิ{answer} ผู้ป่วยติดเตียง บริการที่บ้าน",
        pins: [
          {
            url: "https://www.nhso.go.th/th/population-th/2024-08-20-15-19-43/30-bath-th-2",
            terms: ["ติดเตียง", "บ้าน"],
          },
          {
            url: "https://www.nhso.go.th/th/population-th/2024-08-20-15-19-43/caregiver-cg",
            terms: ["ภาวะพึ่งพิง", "Care Manager", "ดูแลที่บ้าน"],
          },
        ],
        pinWhen: /บัตรทอง|30\s*บาท|gold|ucs|ไม่แน่ใจ|not sure/i,
      },
      {
        label: { th: "เอกสารรับรองความพิการ", en: "Disability certificate" },
        query_th: "เอกสารรับรองความพิการ แพทย์ ศูนย์บริการสาธารณสุข",
        pins: [
          {
            url: "https://webportal.bangkok.go.th/healthcenter11/page/main/6203",
            terms: ["รับรองความพิการ"],
          },
        ],
      },
      {
        label: { th: "บัตรประจำตัวคนพิการ", en: "Disability ID card" },
        query_th: "บัตรประจำตัวคนพิการ ผู้ดูแลคนพิการ",
        // Two passages of one page: who must be named on the card for the carer's tax relief, and what to bring.
        pins: [
          { url: DEP_CARD, terms: ["ชื่อเป็นผู้ดูแลคนพิการในบัตร", "ลดหย่อน"] },
          { url: DEP_CARD, terms: ["เอกสารหลักฐาน", "รูปถ่าย", "รับรองความพิการ"] },
        ],
      },
      {
        label: { th: "เบี้ยความพิการ", en: "Disability allowance" },
        query_th: "ขึ้นทะเบียนขอรับเงินเบี้ยความพิการ สำนักงานเขต",
        pins: [
          {
            url: "https://officialadmin.bangkok.go.th/upload/file_hdwrOozBcA_165010.pdf",
            terms: ["ผู้ดูแล", "บัญชี"],
          },
        ],
      },
      {
        label: { th: "เบี้ยยังชีพผู้สูงอายุ", en: "Old-age allowance" },
        query_th: "ขึ้นทะเบียนขอรับเงินเบี้ยยังชีพผู้สูงอายุ มอบอำนาจ",
        pins: [{ url: `${BKK}/70/ITA2565/O14/68.pdf`, terms: ["มอบอำนาจ", "บัญชี"] }],
      },
      {
        label: { th: "ลดหย่อนภาษีผู้ดูแล", en: "Tax relief for the carer" },
        query_th: "ลดหย่อนภาษี ค่าอุปการะเลี้ยงดูคนพิการ ค่าเลี้ยงดูบิดามารดา",
        pins: [{ url: "https://rd.go.th/19956.html", terms: ["คนพิการ", "บิดามารดา"] }],
      },
    ],
    notes: `

Notes for this situation (a patient coming home disabled or bed-bound). Follow them only as far as the sources support them:
- Order the plan by what unlocks what, with headings such as **เริ่มได้เลย**, **เมื่อได้เอกสารรับรองความพิการ**, **เมื่อได้บัตรคนพิการแล้ว**, **ตอนยื่นภาษี** (in English: **Start now**, **Once you have the disability certificate**, **Once the disability card is issued**, **At tax time**).
- The disability certificate from a doctor comes first: the disability card needs it. Do not say it must be done before leaving hospital; suggest asking the doctor when the disability assessment can be done, so it falls on a follow-up visit and saves a day off work.
- In the disability-card step, tell the reader to have their own name put on the card as the carer (ผู้ดูแลคนพิการ), and say why: the carer's tax relief for looking after a disabled person needs the carer named on the card. If a source says the disability allowance can be paid into the carer's account, say that too.
- Where the patient cannot go in person, say what the sources offer: a power of attorney (หนังสือมอบอำนาจ) or a home visit.`,
  },
  {
    id: "family-death",
    match: [
      /เสียชีวิต|ตาย|ถึงแก่กรรม|ถึงแก่ความตาย|died|passed away|death/i,
      /พ่อ|แม่|บิดา|มารดา|สามี|ภรรยา|ภริยา|ยาย|ปู่|ย่า|ญาติ|father|mother|husband|wife|parent/i,
    ],
    clarify: {
      question: { th: "ผู้เสียชีวิตอยู่ในระบบไหน", en: "Which scheme was the person in?" },
      options: {
        th: ["ประกันสังคม", "ข้าราชการหรือรับบำนาญ", "ไม่ได้อยู่ในระบบไหน", "ไม่แน่ใจ"],
        en: ["Social security", "Civil servant or pensioner", "Neither", "Not sure"],
      },
    },
    tasks: [
      {
        label: { th: "แจ้งตายและขอมรณบัตร", en: "Register the death" },
        query_th: "แจ้งตาย ภายใน 24 ชั่วโมง มรณบัตร สำนักงานเขต",
        pins: [{ url: "https://webportal.bangkok.go.th/latphrao/page/sub/17136", terms: ["24 ชั่วโมง", "มรณบัตร", "หนังสือรับรองการตาย"] }],
      },
      {
        label: { th: "เงินช่วยเหลือกรณีเสียชีวิต", en: "Death and funeral benefits" },
        query_th: "ขอรับประโยชน์ทดแทนกรณีตาย {answer} ค่าทำศพ",
        pins: [
          {
            url: "https://info.go.th/procedure/94e56d2e-9954-423e-ad3f-c0dd9d503591/view?lat=&lng=",
            terms: ["ค่าทำศพ", "50,000", "กรณีตาย"],
          },
        ],
        pinWhen: /ประกันสังคม|ไม่แน่ใจ|social|not sure/i,
      },
      {
        label: { th: "เงินสงเคราะห์ค่าจัดการศพผู้สูงอายุ", en: "Bangkok funeral grant for older people" },
        query_th: "ขึ้นทะเบียนขอรับเงินสงเคราะห์ค่าจัดการศพผู้สูงอายุ",
        pins: [{ url: `${BKK}/70/ITA2565/O14/69.pdf`, terms: ["ค่าจัดการศพ", "เอกสาร", "ระยะเวลา"] }],
      },
      {
        label: { th: "ขอตั้งผู้จัดการมรดก", en: "Appoint an estate administrator" },
        query_th: "เอกสารยื่นคำร้องขอเป็นผู้จัดการมรดก อัยการ",
        pins: [
          { url: "https://www3.ago.go.th/center/lawaid2/", terms: ["ผู้จัดการมรดก", "ไม่เสียค่าใช้จ่าย"] },
          { url: "https://www1.ago.go.th/region2/wp-content/uploads/2021/12/file1.pdf", terms: ["มรณบัตร", "ทะเบียนบ้าน"] },
        ],
      },
      {
        label: { th: "โอนที่ดินมรดก", en: "Transfer inherited land" },
        query_th: "จดทะเบียนโอนมรดก ผู้จัดการมรดก ที่ดิน คำสั่งศาล",
        pins: [
          {
            url: "https://www.dol.go.th/media/813280203299229696/migration/2025/10/bMNcne02r6amLRTqf7oyUWiC.pdf",
            terms: ["คำสั่งศาล", "ผู้จัดการมรดก"],
          },
          {
            url: "https://www.dol.go.th/media/813280203299229696/migration/2025/10/eWsbNuwRxgSD0Fp6rytGT194.pdf",
            terms: ["โอนมรดก", "เอกสาร"],
          },
        ],
      },
      {
        label: { th: "ภาษีของผู้เสียชีวิต", en: "The deceased's income tax" },
        query_th: "ขอคืนภาษี ผู้ถึงแก่ความตาย ผู้จัดการมรดก",
        pins: [{ url: "https://www.rd.go.th/63437.html", terms: ["ผู้จัดการมรดก", "ถึงแก่ความตาย"] }],
      },
    ],
    notes: `

Notes for this situation (a family member has died). Follow them only as far as the sources support them, and be plain and kind: the reader is grieving.
- Order the plan by when, with headings such as **ภายใน 24 ชั่วโมง**, **สัปดาห์แรก**, **เมื่อได้คำสั่งศาลตั้งผู้จัดการมรดก**, **ตอนยื่นภาษี** (in English: **Within 24 hours**, **The first week**, **Once the court appoints an administrator**, **At tax time**).
- Say early that the death certificate (มรณบัตร) is needed by almost every later step, so the reader should keep it and its copies safe.
- Make clear that the court order appointing an estate administrator is the gate for the land transfer and the tax refund to the estate, and that a public prosecutor's office can help file for it, if a source says so (say whether it is free only if a source says).
- Claim deadlines and amounts (for example the funeral grant) only as a source states them.`,
  },
];

/** The playbook whose patterns all match the situation, if any. */
export function findPlaybook(situation: string): Playbook | null {
  return PLAYBOOKS.find((playbook) => playbook.match.every((pattern) => pattern.test(situation))) ?? null;
}

/** A playbook task with its pins, as the plan flow carries it. */
export type PinnedTask = PlanTask & { pins: Pin[] };

/**
 * The playbook's plan. With no reply yet: its clarifying question (none once one was asked). With a reply
 * (`answer`): its tasks, or null when the reply is none of the options, so the ordinary planner takes over.
 */
export function playbookPlan(
  playbook: Playbook,
  locale: "th" | "en",
  answer: string | null,
  asked: boolean,
): (Plan & { tasks: PinnedTask[]; notes: string }) | null {
  if (answer === null) {
    if (asked) return null;
    return {
      clarify: {
        question: playbook.clarify.question[locale],
        options: playbook.clarify.options[locale],
      },
      tasks: [],
      notes: playbook.notes,
    };
  }
  const reply = answer.trim().toLowerCase();
  const options = [...playbook.clarify.options.th, ...playbook.clarify.options.en].map((option) => option.toLowerCase());
  if (!options.some((option) => reply.includes(option) || option.includes(reply))) return null;
  // The Thai option names the scheme in the words official pages use; an English reply maps to it.
  const index = playbook.clarify.options.en.findIndex((option) => option.toLowerCase() === reply);
  const schemeTh = index >= 0 ? playbook.clarify.options.th[index] : answer.trim();
  const scheme = /ไม่แน่ใจ/.test(schemeTh) ? "" : schemeTh;
  return {
    clarify: null,
    tasks: playbook.tasks.map((task) => ({
      label: task.label[locale],
      query_th: task.query_th.replace("{answer}", scheme).replace(/\s+/g, " ").trim(),
      pins: !task.pinWhen || task.pinWhen.test(answer) ? task.pins : [],
    })),
    notes: playbook.notes,
  };
}

/**
 * The best passage of each pinned page, in pin order (see `bestPassage`); a pin without terms uses the
 * task's query words. A page missing from the index is skipped, and so is a passage already pinned.
 */
export async function pinnedHits(task: PinnedTask): Promise<Hit[]> {
  const found = await Promise.all(task.pins.map((pin) => bestPassage(pin.url, pin.terms ?? tokenize(task.query_th)).catch(() => null)));
  return found.filter((hit, index): hit is Hit => hit !== null && found.findIndex((other) => other?.chunkId === hit.chunkId) === index);
}
