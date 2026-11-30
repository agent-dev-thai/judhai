/** Fixtures shaped as in docs/spec/03-api-data.md § Objects. All sample data. */
import type {
  AnswerData,
  CaseStatus,
  ChatMessage,
  Report,
} from "@/lib/chat-types";

export const answerFound: AnswerData = {
  answer_id: "A-TEST0001",
  not_found: false,
  refused: false,
  as_of: "2026-11-20",
  translated: false,
  citations: [
    {
      source_id: "1",
      url: "https://www.example.go.th/id-card",
      title: "การทำบัตรประจำตัวประชาชน",
      domain: "example.go.th",
      trust_tier: "T1",
      source_type: "thai_gov",
      agency: { id: "example-dept", name: "กรมตัวอย่าง" },
      fetched_at: "2026-11-20T03:00:00Z",
      is_stale: true,
    },
  ],
};

export const answerNotFound: AnswerData = {
  answer_id: "A-TEST0002",
  not_found: true,
  refused: false,
  as_of: null,
  translated: false,
  citations: [],
};

export const draftReport: Report = {
  report_id: "R-TEST0001",
  status: "draft",
  district: { slug: "bangna", name: "บางนา" },
  created_at: "2026-11-24T03:00:00Z",
  is_mock: true,
  cases: [
    {
      case_id: "C-TEST0001",
      issue_type: "streetlight_leaning",
      issue_label: "เสาไฟเอียง",
      agency: { id: "mea", name: "การไฟฟ้านครหลวง", tag: "mea" },
      reason: "เสาไฟฟ้าอยู่ในความดูแลของการไฟฟ้านครหลวง",
      rule_verified: true,
      rule_source_url: "https://www.example.go.th/rule",
      is_default_route: false,
      note: null,
      eta_days: 7,
      eta_is_mock: true,
      channel: "MEA Call Center (MOCK)",
    },
    {
      case_id: "C-TEST0002",
      issue_type: "sidewalk_damaged",
      issue_label: "ทางเท้าชำรุด / ทรุด",
      agency: { id: "bma-district-bangna", name: "สำนักงานเขตบางนา", tag: "bma" },
      reason: "ทางเท้าในเขตอยู่ในความดูแลของสำนักงานเขต",
      rule_verified: false,
      rule_source_url: null,
      is_default_route: true,
      note: "อาจมีการส่งต่อ หากถนนอยู่ในความดูแลของหน่วยงานอื่น",
      eta_days: null,
      eta_is_mock: true,
      channel: "Traffy Fondue (MOCK)",
    },
  ],
};

export const submittedReport: Report = { ...draftReport, status: "submitted" };

export const caseStatus: CaseStatus = {
  case_id: "C-TEST0001",
  report_id: "R-TEST0001",
  issue_label: "เสาไฟเอียง",
  status: "in_progress",
  is_overdue: true,
  agency: { id: "mea", name: "การไฟฟ้านครหลวง", tag: "mea" },
  district: { slug: "bangna", name: "บางนา" },
  expected_done: "2026-12-01",
  timeline: [
    { step: "received", date: "2026-11-24", agency_id: "bma-district-bangna" },
    { step: "forwarded", date: "2026-11-25", agency_id: "mea" },
    { step: "in_progress", date: "2026-11-26", agency_id: "mea" },
  ],
  plain: "การไฟฟ้านครหลวงกำลังดำเนินการ",
  is_mock: true,
};

export function assistant(parts: ChatMessage["parts"]): ChatMessage {
  return { id: "M-TEST", role: "assistant", parts };
}
