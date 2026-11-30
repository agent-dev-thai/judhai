/**
 * Message and part types for the chat. Declared once here and mirrored by the
 * Pydantic models in the API (docs/spec/03-api-data.md § Chat and § Objects,
 * docs/spec/07-frontend-reference.md § Chat architecture).
 */
import type { UIMessage } from "ai";

import type { BlockData } from "@/components/blocks/types";
import type { AgeBand } from "@/lib/reader";

export type AgencyTag = "bma" | "mea" | "mwa" | "doh" | "police" | "other";

export type Agency = {
  id: string;
  name: string;
  /** Picks the AgencyTag dot colour. Absent on citations. */
  tag?: AgencyTag;
};

export type DistrictRef = { slug: string; name: string };

/**
 * Who runs a cited site (decision 18). `thai_gov`: a `.go.th` agency. `thai_public`: a Thai state
 * enterprise, public organisation or Thai embassy outside `.go.th`, admitted with evidence from a `.go.th`
 * page. `foreign_gov`: a foreign government, its embassy or an international public body, admitted the
 * same way. `private`: a company acting for a government; never indexed without a person's approval.
 */
export type SourceType = "thai_gov" | "thai_public" | "foreign_gov" | "private";

export type Intent = "ask" | "plan" | "report" | "status" | "help" | "unclear";

/** `data-intent`: not rendered; picks the waiting label. */
export type IntentData = { intent: Intent; confidence: number };

export type Citation = {
  /** Matches the `[n]` marker in the text and the `source-url` part's `sourceId`. */
  source_id: string;
  url: string;
  title: string;
  domain: string;
  trust_tier: string;
  /** Absent only on answers saved before 2026-11-28; treat as `thai_gov` then. */
  source_type?: SourceType;
  agency: Agency;
  fetched_at: string;
  is_stale: boolean;
};

/**
 * `data-guidance`: what the model says from its own knowledge, not from an official page. It is a
 * separate part (same `id`, growing `text`) so the client never splits official text from guidance.
 * It carries no citations.
 */
export type GuidanceData = { text: string };

/** A spoken line as the chat stream delivers it: text the server wrote and signed for /api/voice/speak. */
export type SpokenLine = {
  text: string;
  /** HMAC from the server; /api/voice/speak speaks only text with a valid, unexpired signature. */
  sig: string;
  /**
   * `opening`: the fixed "general guidance" line, said before any model text when no official page
   * matched. `body`: the answer itself, one sentence per line. `closing`: the server's provenance line
   * (agency and date, or "general guidance"). The model never writes `opening` or `closing` lines.
   */
  kind: "opening" | "body" | "closing";
};

/**
 * `data-spoken`: only when the request asks for `voice`. One part with a fixed id that grows line by
 * line and arrives before any written part. Lines are only ever appended, so a client speaks each new
 * line once, in order. The first emission may have no lines yet: it says an answer is on its way.
 */
export type SpokenData = {
  lines: SpokenLine[];
  /** True once any part of the reply is known to be general guidance rather than official. */
  general: boolean;
  /** True on the last emission: no more lines will follow. */
  done: boolean;
};

/** `data-answer` */
export type AnswerData = {
  answer_id: string;
  text?: string;
  /** True: the client shows the not-found alert instead of any streamed text. */
  not_found: boolean;
  /** True: a legal-advice or political question; the text is a fixed refusal. */
  refused: boolean;
  /**
   * True: no official page backs the streamed text parts, so they are general guidance. Only for a
   * reply the model wrote without a `GENERAL:` marker; the client shows those text parts in the
   * guidance section. Guidance the server could separate arrives as a `data-guidance` part instead.
   */
  general?: boolean;
  /** `YYYY-MM-DD`, the oldest `fetched_at` among citations; null when not found. */
  as_of: string | null;
  translated: boolean;
  citations: Citation[];
  /** With `not_found`: the closest pages in the index. Not an answer, only where to look. */
  related?: RelatedPage[];
};

export type RelatedPage = { url: string; title: string; domain: string };

export type ClarifyOption = string | { value: string; label: string };

/** `data-clarify` */
export type ClarifyData = {
  /** `district` shows the district picker; any other kind shows option chips. */
  kind: "intent" | "district" | "issue" | "case" | (string & {});
  /** The running API sends `null` for `kind: "intent"`; the client then uses its own copy. */
  question: string | null;
  options?: ClarifyOption[];
};

export type ReportCase = {
  case_id: string;
  issue_type: string;
  issue_label: string;
  agency: Agency;
  reason: string;
  rule_verified: boolean;
  rule_source_url: string | null;
  is_default_route: boolean;
  note: string | null;
  eta_days: number | null;
  eta_is_mock: boolean;
  channel: string;
};

/** `data-report`, and the body returned by `POST /reports/{id}/submit`. */
export type Report = {
  report_id: string;
  status: "draft" | "submitted";
  district: DistrictRef;
  created_at: string;
  is_mock: boolean;
  cases: ReportCase[];
};

export type CaseStep =
  | "received"
  | "forwarded"
  | "in_progress"
  | "needs_info"
  | "done";

export type CaseStatus = {
  case_id: string;
  report_id: string;
  issue_label: string;
  status: CaseStep;
  is_overdue: boolean;
  agency: Agency;
  district: DistrictRef;
  expected_done: string | null;
  timeline: { step: CaseStep; date: string; agency_id: string }[];
  plain: string;
  is_mock: boolean;
};

/** `data-case-status` */
export type CaseStatusData = { cases: CaseStatus[] };

/** Keys are the part names without the `data-` prefix. */
export type ChatDataParts = {
  intent: IntentData;
  answer: AnswerData;
  guidance: GuidanceData;
  spoken: SpokenData;
  clarify: ClarifyData;
  report: Report;
  "case-status": CaseStatusData;
  /** One answer block from the ถามรัฐ catalogue (C01–C38). */
  block: BlockData;
};

export type ChatMessage = UIMessage<never, ChatDataParts>;
export type ChatPart = ChatMessage["parts"][number];
export type SourceUrlPart = Extract<ChatPart, { type: "source-url" }>;

/**
 * Thread state the client owns and sends as `context` (all optional). `age_band` is not part of the
 * thread: the transport adds it from this browser's stored choice (see `lib/reader.ts`).
 */
export type ChatContext = { district?: string; report_id?: string; age_band?: AgeBand };

/** Body of `POST /chat`. */
export type ChatRequestBody = {
  /** `image`: a document photo as a JPEG data URL, on the newest user turn only (C29). */
  messages: { role: "user" | "assistant"; text: string; image?: string }[];
  locale: "th" | "en";
  thread_id: string;
  context: ChatContext;
  /** Voice mode: the reply also carries `data-spoken` lines, first. Sent only when true. */
  voice?: boolean;
};
