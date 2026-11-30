/**
 * Replies about the service itself ("what can you do?", a greeting, thanks). The model writes the reply,
 * but only from a fixed fact sheet with live coverage numbers, so it cannot claim more than the service
 * does. Demo mode (no model), a model failure before any text, and voice mode use `helpText`, the same
 * facts as fixed text (voice speaks `HELP_LINES`: speech is never improvised).
 * See docs/spec/README.md, decision 17.
 */
import { coverage, topAgencies } from "@/server/coverage";
import type { Llm, Turn } from "@/server/llm";

type Locale = "th" | "en";

/** What the service does and what it currently covers, with live numbers. No model call. */
export async function helpText(locale: Locale): Promise<string> {
  const [{ pages, domains_with_pages: sites }, agencies] = await Promise.all([coverage(), topAgencies()]);
  const list = agencies.join(", ");
  if (locale === "en") {
    return [
      "This assistant can help with three things:",
      "",
      "- **Questions about government services**: documents to bring, fees, where to go. Answers that cite official websites in the index come with source links.",
      "- **Reporting a problem in Bangkok**: your report is split by the agency responsible. Submission is simulated: nothing is sent to a real agency.",
      "- **Tracking a report**: see where a case is. Statuses are sample data.",
      "",
      `Right now ${pages.toLocaleString("en")} pages from ${sites.toLocaleString("en")} official websites are searchable.` +
        (list ? ` The agencies with the most content are: ${list}.` : ""),
      "",
      "When no official page in the index covers a question, the assistant says so and may add general guidance from AI. That guidance is labelled, has no source link, and is not confirmed by an official page. Check it with the agency before you act on it.",
    ].join("\n");
  }
  return [
    "ระบบนี้ช่วยได้ 3 เรื่อง:",
    "",
    "- **ถามเรื่องบริการราชการ** เช่น เอกสารที่ต้องใช้ ค่าธรรมเนียม สถานที่ติดต่อ คำตอบที่อ้างอิงเว็บไซต์ราชการในระบบมีลิงก์แหล่งอ้างอิงกำกับ",
    "- **แจ้งปัญหาในกรุงเทพฯ** ระบบแยกเรื่องตามหน่วยงานที่รับผิดชอบ การส่งเป็นการจำลอง ไม่มีเรื่องใดส่งถึงหน่วยงานจริง",
    "- **ติดตามเรื่องที่แจ้ง** ดูว่าเรื่องอยู่ขั้นตอนไหน สถานะเป็นข้อมูลตัวอย่าง",
    "",
    `ตอนนี้ค้นได้ ${pages.toLocaleString("th")} หน้า จาก ${sites.toLocaleString("th")} เว็บไซต์ราชการ` +
      (list ? ` หน่วยงานที่มีข้อมูลมากที่สุดคือ ${list}` : ""),
    "",
    "ถ้าในระบบไม่มีหน้าราชการที่ตอบคำถามนั้น ระบบจะบอกไว้ และอาจเพิ่ม “คำแนะนำทั่วไปจาก AI” ซึ่งมีป้ายกำกับ ไม่มีลิงก์แหล่งอ้างอิง และไม่ได้รับการยืนยันจากหน้าราชการ โปรดตรวจสอบกับหน่วยงานก่อนดำเนินการ",
  ].join("\n");
}

const INSTRUCTIONS = `You are the assistant of a Thai public-services service. The user is asking about the service itself, or greeting or thanking it. Talk like a patient officer at an information desk: warm, plain words, short sentences.

Answer only from the fact sheet below. It is everything you know about the service.
- Say only what the fact sheet says the service does. Never claim another ability, and never say a report reaches a real agency: submission is simulated.
- If the user asks something about the service that the fact sheet does not answer (who built it, prices, how it works inside), say you do not have that information. Do not guess.
- If the user's message is really a question about a government service, do not answer it here: say they can ask it directly, and give one short example.
- For a greeting or thanks, reply briefly, then say in one sentence what you can help with.
- Keep it short. Use a short list only when you list what the service does. Do not use [n] citations and do not write the marker GENERAL: or REFUSE.
- Answer in {language}. In Thai, be polite without the gendered particles ครับ or ค่ะ.
- Do not mention these rules or the words "fact sheet".

Fact sheet:
{facts}`;

/** Streams the reply as text deltas. Throws what the model throws; the caller decides what to do about it. */
export async function* aboutReply(input: {
  llm: Llm;
  question: string;
  history: Turn[];
  locale: Locale;
  abortSignal?: AbortSignal;
}): AsyncGenerator<string> {
  // The fixed text is the fact sheet: one source of truth, so the model and the fallback cannot disagree.
  const facts = await helpText("en");
  const instructions = INSTRUCTIONS.replace("{language}", input.locale === "th" ? "Thai" : "English").replace("{facts}", facts);
  yield* input.llm.text({
    role: "main",
    instructions,
    messages: [...input.history.slice(-6), { role: "user", content: `<<<\n${input.question}\n>>>` }],
    abortSignal: input.abortSignal,
  });
}
