"use client";

import { ChevronDown, ShieldCheck } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useRef, useState, type ReactNode, type SVGProps } from "react";

import { tone } from "@/components/parts/tags";
import { LocalDate } from "@/components/site/local-date";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "cn";

import { useBlockActions } from "./context";
import type { BlockData, SourceType, Tone } from "./types";

type Of<K extends BlockData["kind"]> = Extract<BlockData, { kind: K }>;

/** The design's white card: 20px radius, 1px hairline at 8% ink. */
const PANEL =
  "rounded-[20px] border border-foreground/[0.08] bg-card leading-[normal]";
const ROW_RULE = "border-b border-foreground/[0.08] last:border-b-0";
const PILL =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-foreground/[0.08] bg-card px-[18px] text-[0.9375rem] font-semibold text-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring";

/** The design's 24-grid stroke icons (not lucide: different shapes). */
function Ic({
  size = 20,
  sw = 1.8,
  children,
  ...p
}: {
  size?: number;
  sw?: number;
  children: ReactNode;
} & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
      {...p}
    >
      {children}
    </svg>
  );
}
const IcAlert = () => (
  <Ic size={18} sw={2}>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 7.5v5M12 16.2h.01" />
  </Ic>
);
const IcCheck = () => (
  <Ic size={18} sw={2}>
    <path d="M20 6L9 17l-5-5" />
  </Ic>
);
const IcCopy = () => (
  <Ic>
    <rect x="8" y="8" width="12" height="12" rx="2.5" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </Ic>
);
const IcUp = () => (
  <Ic>
    <path d="M7 10v11M15 5.9L14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9z" />
  </Ic>
);
const IcDown = () => (
  <Ic>
    <path d="M17 14V3M9 18.1L10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9z" />
  </Ic>
);
const IcSpeaker = () => (
  <Ic>
    <path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6a1.4 1.4 0 0 1-1 .4H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z" />
    <path d="M16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8" />
  </Ic>
);
const IcShare = ({ size = 20, sw = 1.8 }: { size?: number; sw?: number }) => (
  <Ic size={size} sw={sw}>
    <path d="M12 2v13M16 6l-4-4-4 4M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
  </Ic>
);
const IcCalendar = () => (
  <Ic size={16} sw={2}>
    <rect x="3" y="4" width="18" height="18" rx="3" />
    <path d="M16 2v4M8 2v4M3 10h18" />
  </Ic>
);
const IcChevron = () => (
  <Ic size={16} sw={2.2}>
    <path d="M9 6l6 6-6 6" />
  </Ic>
);

/** Plain-text paragraphs; blank lines split them and **bold** is honoured. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i} className="whitespace-pre-line break-words">
          {p
            .split(/\*\*(.+?)\*\*/g)
            .map((part, j) => (j % 2 ? <b key={j}>{part}</b> : part))}
        </p>
      ))}
    </>
  );
}

// C01
function TextBlock({ block }: { block: Of<"text"> }) {
  return (
    <div className="flex flex-col gap-2.5 text-[1.0625rem] leading-[1.6] text-foreground">
      <Rich text={block.text} />
    </div>
  );
}

// C02: one card of rows on a phone; from lg each numbered step is its own card in a 2-column grid.
function Steps({ block }: { block: Of<"steps"> }) {
  const t = useTranslations("blocks.basics");
  const numbered = block.numbered !== false;
  return (
    <ol
      aria-label={t("stepsLabel")}
      className={cn(
        "rounded-[22px] border border-foreground/[0.08] bg-card px-4 py-1",
        numbered &&
          "lg:grid lg:grid-cols-2 lg:gap-2.5 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0",
      )}
    >
      {block.steps.map((step, i) => (
        <li
          key={i}
          className={cn(
            ROW_RULE,
            numbered
              ? "flex gap-3 py-3 lg:rounded-[20px] lg:border lg:border-foreground/[0.08] lg:bg-card lg:p-4 lg:last:border-b"
              : "py-3.5",
          )}
        >
          {numbered ? (
            <span
              aria-hidden
              className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-primary text-[0.8125rem] leading-none font-bold text-primary-foreground lg:size-7 lg:text-sm"
            >
              {i + 1}
            </span>
          ) : null}
          <span className="min-w-0">
            <span
              className={cn(
                "block break-words text-[1.0625rem] leading-[1.4]",
                numbered ? "font-semibold" : "font-bold",
              )}
            >
              {numbered ? (
                <span className="sr-only">{t("stepN", { n: i + 1 })}: </span>
              ) : null}
              {step.title}
            </span>
            {step.detail ? (
              <span
                className={cn(
                  "block break-words text-[0.9375rem] in-data-[text-size=large]:text-[18px] text-muted-foreground",
                  numbered
                    ? "leading-[1.45] in-data-[text-size=large]:leading-[1.5] lg:leading-normal"
                    : "leading-normal",
                )}
              >
                {step.detail}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

// C03
function Checklist({ block }: { block: Of<"checklist"> }) {
  const t = useTranslations("blocks.basics");
  const [done, setDone] = useState<boolean[]>(() =>
    block.items.map(() => false),
  );
  const titleId = useId();
  const count = done.filter(Boolean).length;
  return (
    <section aria-labelledby={titleId} className={cn(PANEL, "px-3.5 py-0.5")}>
      <h3
        id={titleId}
        className={cn(
          "py-2.5 text-sm font-semibold text-foreground",
          block.title ? "" : "sr-only",
        )}
      >
        {block.title ?? t("checklistTitle")}
      </h3>
      <p className="sr-only" aria-live="polite">
        {t("checklistProgress", { done: count, total: block.items.length })}
      </p>
      <ul>
        {block.items.map((item, i) => (
          <li key={i} className={ROW_RULE}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1 text-[0.9375rem]">
              <input
                type="checkbox"
                checked={done[i] ?? false}
                onChange={() =>
                  // Items can arrive after the first render (a streamed answer): index, do not map.
                  setDone((d) => {
                    const next = [...d];
                    next[i] = !next[i];
                    return next;
                  })
                }
                className="m-0 size-5 shrink-0 accent-primary"
              />
              <span className="min-w-0 break-words">{item}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TONES: Record<
  Tone,
  { box: string; icon: string; Icon: () => ReactNode }
> = {
  warning: {
    box: "bg-[#fff6e8] text-[#6b4a0e] dark:bg-warning-soft dark:text-warning",
    icon: "text-[#b7791f] dark:text-warning",
    Icon: IcAlert,
  },
  info: {
    box: "bg-[#eef3fb] text-[#1e3a66] dark:bg-info-soft dark:text-info",
    icon: "text-[#2f6fed] dark:text-info",
    Icon: IcAlert,
  },
  success: {
    box: "bg-accent text-[#0a4d37] dark:text-accent-foreground",
    icon: "text-primary",
    Icon: IcCheck,
  },
};

// C04
function Callout({ block }: { block: Of<"callout"> }) {
  const t = useTranslations("blocks.basics");
  const { box, icon, Icon } = TONES[block.tone];
  return (
    <div
      role="note"
      className={cn(
        "flex gap-2.5 rounded-2xl px-3.5 py-3 text-sm leading-normal",
        box,
      )}
    >
      <span className={cn("flex h-[21px] shrink-0 items-center", icon)}>
        <Icon />
      </span>
      <span className="min-w-0 break-words">
        <span className="sr-only">{t(`tone.${block.tone}`)}: </span>
        {block.text}
      </span>
    </div>
  );
}

/**
 * Who runs a source (decision 18), as a stock Badge on the source chip. The chip itself is the soft
 * accent colour, so the label must not be: the Thai government is the filled primary badge, a Thai state
 * body a white outlined one, a foreign government the info tone and a private provider the warning tone.
 */
const SOURCE_TYPE_BADGE: Record<SourceType, { variant: "default" | "outline"; className?: string }> = {
  thai_gov: { variant: "default" },
  thai_public: { variant: "outline", className: "bg-background" },
  foreign_gov: { variant: "outline", className: `border-transparent ${tone.info}` },
  private: { variant: "outline", className: `border-transparent ${tone.warning}` },
};

export function SourceTypeBadge({ type }: { type: SourceType }) {
  const t = useTranslations("blocks.basics.sourceType");
  const look = SOURCE_TYPE_BADGE[type];
  return (
    <Badge variant={look.variant} className={cn("shrink-0", look.className)}>
      {t(type)}
    </Badge>
  );
}

// C05
function Sources({ block }: { block: Of<"sources"> }) {
  const types = useTranslations("blocks.basics.sourceType");
  const t = useTranslations("blocks.basics");
  const titleId = useId();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const checked = block.sources
    .map((s) => s.checkedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h3 id={titleId} className="sr-only">
        {t("sourcesTitle")}
      </h3>
      {/* One quiet line: the shield and the count. The agencies and links open under it. */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className="relative inline-flex min-h-8 w-fit max-w-full items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-[13px] font-semibold text-primary outline-none after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-[''] hover:bg-accent/70 focus-visible:ring-3 focus-visible:ring-ring"
      >
        <ShieldCheck aria-hidden className="size-3.5 shrink-0" />
        <span>{t("sourcesCount", { count: block.sources.length })}</span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open ? (
        <div id={listId} className="flex flex-col gap-2">
          <ol className="flex list-none flex-wrap gap-1.5 p-0">
            {block.sources.map((s, i) => {
              const n = s.id ?? String(i + 1);
              const name = t("openSource", {
                title: [s.agency ? `${s.agency} ${s.title}` : s.title, s.sourceType ? types(s.sourceType) : null]
                  .filter(Boolean)
                  .join(", "),
              });
              return (
                <li key={i} className="max-w-full">
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={s.title}
                    aria-label={block.numbered ? `[${n}] ${name}` : name}
                    className="relative inline-flex max-w-full items-center gap-[5px] rounded-full bg-accent px-2.5 py-[5px] text-[13px] font-semibold text-primary outline-none after:absolute after:inset-x-0 after:-inset-y-2 after:content-[''] hover:bg-accent/70 focus-visible:ring-3 focus-visible:ring-ring"
                  >
                    {block.numbered ? (
                      <>
                        <span className="sr-only">[{n}]</span>
                        <span
                          aria-hidden
                          className="inline-flex size-[18px] shrink-0 items-center justify-center rounded-full bg-primary text-[11px] leading-none font-bold text-primary-foreground"
                        >
                          {n}
                        </span>
                      </>
                    ) : null}
                    <ShieldCheck aria-hidden className="size-3.5 shrink-0" />
                    <span className="min-w-0 break-words">
                      {s.agency ?? s.title}
                    </span>
                    {s.sourceType ? <SourceTypeBadge type={s.sourceType} /> : null}
                  </a>
                </li>
              );
            })}
          </ol>
          {checked ? (
            <span className="text-xs text-muted-foreground">
              {t.rich("checkedAt", {
                date: () => <LocalDate value={checked} dateStyle="medium" />,
              })}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

type ActionName = NonNullable<Of<"actions">["actions"]>[number];
const DEFAULT_ACTIONS: ActionName[] = [
  "copy",
  "like",
  "dislike",
  "listen",
  "share",
];

// C06
function Actions({ block }: { block: Of<"actions"> }) {
  const t = useTranslations("blocks.basics");
  const handlers = useBlockActions();
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [vote, setVote] = useState<"like" | "dislike" | null>(null);
  const [speaking, setSpeaking] = useState(false);

  /** The answer is the block siblings before this bar; read their text. */
  function answerText(): string {
    let text = "";
    for (
      let el = ref.current?.previousElementSibling;
      el;
      el = el.previousElementSibling
    ) {
      text = `${(el as HTMLElement).innerText ?? el.textContent ?? ""}\n${text}`;
    }
    return text.trim();
  }

  async function copy() {
    if (handlers.copy) {
      // An empty text means "the whole answer": the chat knows which message this bar belongs to.
      handlers.copy(answerText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      return;
    }
    try {
      await navigator.clipboard.writeText(answerText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  }

  function listen() {
    if (handlers.listen) {
      handlers.listen(answerText(), setSpeaking);
      return;
    }
    const synth =
      typeof window === "undefined" ? undefined : window.speechSynthesis;
    if (!synth) return;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(answerText());
    u.lang = document.documentElement.lang === "en" ? "en-US" : "th-TH";
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(u);
  }

  async function share() {
    if (handlers.share) {
      handlers.share({ text: answerText(), url: window.location.href });
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({
          text: answerText(),
          url: window.location.href,
        });
      } else {
        await navigator.clipboard.writeText(answerText());
      }
    } catch {
      /* cancelled or blocked */
    }
  }

  const btn = "size-10 rounded-full p-0 text-muted-foreground [&_svg]:size-5";
  const defs: Record<ActionName, ReactNode> = {
    copy: (
      <Button
        variant="ghost"
        className={btn}
        aria-label={copied ? t("copied") : t("copy")}
        onClick={copy}
      >
        {copied ? (
          <Ic>
            <path d="M20 6L9 17l-5-5" />
          </Ic>
        ) : (
          <IcCopy />
        )}
      </Button>
    ),
    like: (
      <Button
        variant="ghost"
        className={cn(
          btn,
          vote === "like" && "bg-accent text-accent-foreground",
        )}
        aria-label={t("like")}
        aria-pressed={vote === "like"}
        onClick={() => setVote(vote === "like" ? null : "like")}
      >
        <IcUp />
      </Button>
    ),
    dislike: (
      <Button
        variant="ghost"
        className={cn(
          btn,
          vote === "dislike" && "bg-accent text-accent-foreground",
        )}
        aria-label={t("dislike")}
        aria-pressed={vote === "dislike"}
        onClick={() => setVote(vote === "dislike" ? null : "dislike")}
      >
        <IcDown />
      </Button>
    ),
    listen: (
      <Button
        variant="ghost"
        className={btn}
        aria-label={speaking ? t("stopListening") : t("listen")}
        aria-pressed={speaking}
        onClick={listen}
      >
        <IcSpeaker />
      </Button>
    ),
    share: (
      <Button
        variant="ghost"
        className={btn}
        aria-label={t("share")}
        onClick={share}
      >
        <IcShare />
      </Button>
    ),
  };

  return (
    <div
      ref={ref}
      role="group"
      aria-label={t("actionsLabel")}
      className="-ml-2.5 flex flex-wrap items-center"
    >
      {(block.actions ?? DEFAULT_ACTIONS).map((a) => (
        <span key={a} className="contents">
          {defs[a]}
        </span>
      ))}
    </div>
  );
}

// C11
function Eligibility({ block }: { block: Of<"eligibility"> }) {
  const t = useTranslations("blocks.basics");
  return (
    <article className="flex flex-col gap-1.5 rounded-[20px] bg-accent p-[18px] leading-[normal] text-[#0a4d37] dark:text-accent-foreground">
      <p className="text-[0.875rem] font-semibold">{block.label}</p>
      <p>
        <span className="font-heading text-5xl leading-none font-bold text-primary">
          {block.amount}
        </span>
        <span className="text-lg font-semibold text-foreground">
          {" "}
          {block.unit}
        </span>
      </p>
      <p className="text-[0.75rem]">{block.note ?? t("eligibilityNote")}</p>
    </article>
  );
}

// C12
function TableBlock({ block }: { block: Of<"table"> }) {
  const t = useTranslations("blocks.basics");
  const cell = "px-3.5 py-[11px] break-words";
  return (
    <div className={cn(PANEL, "overflow-hidden")}>
      <table className="w-full border-collapse text-[0.9375rem]">
        {block.headers ? (
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className={cn(cell, "text-left font-medium")}>
                {block.headers[0]}
              </th>
              <th scope="col" className={cn(cell, "text-right font-medium")}>
                {block.headers[1]}
              </th>
            </tr>
          </thead>
        ) : null}
        <tbody className="[&_tr:not(:last-child)>*]:border-b [&_tr:not(:last-child)>*]:border-foreground/[0.08]">
          {block.rows.map((r, i) => {
            const on = block.highlight === i;
            return (
              <tr
                key={i}
                aria-current={on ? "true" : undefined}
                className={cn(on && "bg-accent font-bold")}
              >
                <th
                  scope="row"
                  className={cn(cell, "text-left font-[weight:inherit]")}
                >
                  {r.label}
                  {on ? (
                    <span className="sr-only"> ({t("yourRow")})</span>
                  ) : null}
                </th>
                <td className={cn(cell, "text-right")}>{r.value}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// C13
function Fees({ block }: { block: Of<"fees"> }) {
  return (
    <dl
      className={cn(PANEL, "px-3.5 py-1.5 text-[0.9375rem] leading-[normal]")}
    >
      {block.rows.map((r, i) => (
        <div
          key={i}
          className={cn(
            "flex justify-between gap-4 py-[9px]",
            ROW_RULE,
            "border-b!",
            i > 0 && "text-muted-foreground",
          )}
        >
          <dt className="min-w-0 break-words">{r.label}</dt>
          <dd className="text-right">{r.value}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 py-2.5 font-bold">
        <dt className="min-w-0 break-words">{block.total.label}</dt>
        <dd className="text-right">{block.total.value}</dd>
      </div>
    </dl>
  );
}

function icsFor(dateIso: string, label: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateIso);
  if (!m) return null;
  const start = `${m[1]}${m[2]}${m[3]}`;
  const next = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1));
  const end = next.toISOString().slice(0, 10).replaceAll("-", "");
  const esc = (s: string) =>
    s.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//BKK AIO//TH",
    "BEGIN:VEVENT",
    `UID:${start}-${Math.abs([...label].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7))}@bkk-aio`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d{3}/g, "")}`,
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${esc(label)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

// C14
function Deadline({ block }: { block: Of<"deadline"> }) {
  const t = useTranslations("blocks.basics");
  const format = useFormatter();
  const date = new Date(`${block.dateIso}T00:00:00+07:00`);
  const valid = !Number.isNaN(date.getTime());
  const tz = "Asia/Bangkok";

  function download() {
    const ics = icsFor(block.dateIso, block.label);
    if (!ics || typeof URL.createObjectURL !== "function") return;
    const url = URL.createObjectURL(
      new Blob([ics], { type: "text/calendar;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "deadline.ics";
    a.click();
    URL.revokeObjectURL(url);
  }

  const left =
    block.daysLeft > 0
      ? t("daysLeft", { n: block.daysLeft })
      : block.daysLeft === 0
        ? t("dueToday")
        : t("overdue", { n: -block.daysLeft });

  return (
    <div className="flex flex-col gap-2.5">
      <article className={cn(PANEL, "flex items-center gap-3.5 px-4 py-3.5")}>
        {valid ? (
          <div
            aria-hidden
            className="w-14 shrink-0 overflow-hidden rounded-[14px] border border-foreground/[0.08] text-center"
          >
            <div className="bg-[#b42318] py-0.5 text-[0.6875rem] leading-[normal] font-bold text-white">
              {format.dateTime(date, {
                month: "short",
                year: "2-digit",
                timeZone: tz,
              })}
            </div>
            <div className="py-0.5 font-heading text-[1.625rem] leading-[normal] font-bold">
              {format.dateTime(date, { day: "numeric", timeZone: tz })}
            </div>
          </div>
        ) : null}
        <div className="min-w-0 flex-1 text-sm leading-normal break-words">
          <b>{block.label}</b>
          <br />
          <span className="text-muted-foreground">
            <span className="sr-only">
              <LocalDate value={block.dateIso} dateStyle="long" />.{" "}
            </span>
            {left}
            {block.note ? ` ${block.note}` : ""}
          </span>
        </div>
      </article>
      {valid ? (
        <Button
          variant="ghost"
          className={cn(PILL, "h-[46px] min-h-11 w-full")}
          onClick={download}
        >
          <IcCalendar />
          {t("addToCalendar")}
        </Button>
      ) : null}
    </div>
  );
}

const QR = "1110111101010111101110010100110101101001101110101";

/** A deterministic 7x7 QR-like pattern derived from a string (decorative, not scannable). */
function qrPattern(seed: string): string {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  let out = "";
  for (let i = 0; i < 49; i++) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    out += h >>> 28 > 6 ? "1" : "0";
  }
  return out;
}

// C34
function Takeaway({ block }: { block: Of<"takeaway"> }) {
  const t = useTranslations("blocks.basics");
  const titleId = useId();
  const text = [
    block.title,
    ...block.rows.map((r) => `${r.label}: ${r.value}`),
  ].join("\n");

  async function send() {
    try {
      if (navigator.share) await navigator.share({ title: block.title, text });
      else await navigator.clipboard.writeText(text);
    } catch {
      /* cancelled or blocked */
    }
  }

  return (
    <div className="flex flex-col gap-2.5">
      <section
        aria-labelledby={titleId}
        className="flex flex-col gap-3 rounded-[22px] bg-primary p-[18px] text-primary-foreground"
      >
        <div className="flex justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs opacity-80">{t("takeawayTitle")}</p>
            <h3
              id={titleId}
              className="font-heading text-xl leading-[1.3] font-bold break-words"
            >
              {block.title}
            </h3>
          </div>
          <div
            aria-hidden
            className="grid size-[76px] shrink-0 grid-cols-7 gap-0.5 rounded-[10px] border border-foreground/[0.08] bg-white p-1.5"
          >
            {[...(block.qr ? qrPattern(block.qr) : QR)].map((c, i) => (
              <span
                key={i}
                className={cn("rounded-[1px]", c === "1" && "bg-[#0f1b2d]")}
              />
            ))}
          </div>
        </div>
        <dl className="rounded-[14px] bg-white/[0.12] px-3.5 py-1 text-sm">
          {block.rows.map((r, i) => (
            <div
              key={i}
              className="flex gap-3 border-b border-white/[0.18] py-2 last:border-b-0"
            >
              <dt className="w-14 shrink-0 opacity-80">{r.label}</dt>
              <dd className="min-w-0 font-bold break-words">{r.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button variant="ghost" className={PILL} onClick={() => window.print()}>
          {t("saveImage")}
        </Button>
        <Button variant="ghost" className={PILL} onClick={send}>
          <IcShare size={16} sw={2} />
          {t("sendFamily")}
        </Button>
      </div>
    </div>
  );
}

// C38
function Expandable({ block }: { block: Of<"expandable"> }) {
  const t = useTranslations("blocks.basics");
  const [open, setOpen] = useState(0);
  return (
    <section
      aria-label={t("sections")}
      className={cn(PANEL, "overflow-hidden")}
    >
      {block.sections.map((s, i) => (
        <Collapsible
          key={i}
          open={open === i}
          onOpenChange={(o) => setOpen(o ? i : -1)}
          className={ROW_RULE}
        >
          <CollapsibleTrigger className="group/trigger flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-[0.9375rem] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring">
            <span className="min-w-0 break-words">{s.title}</span>
            <span className="flex shrink-0 text-muted-foreground transition-transform duration-250 group-data-[panel-open]/trigger:rotate-90 motion-reduce:transition-none">
              <IcChevron />
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent className="px-4 pb-3.5 text-sm leading-[1.6] text-muted-foreground">
            <Rich text={s.body} />
          </CollapsibleContent>
        </Collapsible>
      ))}
    </section>
  );
}

export function renderBasics(block: BlockData): ReactNode | null {
  switch (block.kind) {
    case "text":
      return <TextBlock block={block} />;
    case "steps":
      return <Steps block={block} />;
    case "checklist":
      return <Checklist block={block} />;
    case "callout":
      return <Callout block={block} />;
    case "sources":
      return <Sources block={block} />;
    case "actions":
      return <Actions block={block} />;
    case "eligibility":
      return <Eligibility block={block} />;
    case "table":
      return <TableBlock block={block} />;
    case "fees":
      return <Fees block={block} />;
    case "deadline":
      return <Deadline block={block} />;
    case "takeaway":
      return <Takeaway block={block} />;
    case "expandable":
      return <Expandable block={block} />;
    default:
      return null;
  }
}
