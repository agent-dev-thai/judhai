"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { cn } from "cn";
import { AlertCircleIcon, CheckIcon } from "./icons";
import { BigNumber, MockBadge, Panel, SourceChip, Stack } from "./shared";

/** C10 */
export function LiveQueue({
  office,
  waiting,
  waitMin,
  updatedAgoMin,
  mock,
}: {
  office: string;
  waiting: number;
  waitMin: number;
  updatedAgoMin: number;
  mock?: boolean;
}) {
  const t = useTranslations("blocks.places.queue");
  return (
    <Stack>
      <Panel as="section" aria-label={t("title", { office })} className="flex-row items-center gap-3.5">
        <div className="text-center">
          <BigNumber className="block text-[2.5rem] font-bold text-primary">{waiting}</BigNumber>
          <div className="text-xs text-muted-foreground">{t("waiting")}</div>
        </div>
        <div className="min-w-0 flex-1 text-[0.875rem] leading-normal">
          <b>{t("waitAbout", { min: waitMin })}</b>
          <br />
          <span className="text-muted-foreground">{t("meta", { office, min: updatedAgoMin })}</span>
        </div>
      </Panel>
      {mock ? <MockBadge /> : null}
    </Stack>
  );
}

function WeatherIcon({ rainPct }: { rainPct: number }) {
  const cloud = rainPct >= 20;
  const rain = rainPct >= 40;
  return (
    <svg aria-hidden viewBox="0 0 64 64" className="size-16 shrink-0">
      <circle cx={cloud ? 40 : 32} cy={cloud ? 22 : 32} r={cloud ? 11 : 16} fill="#f3c14b" />
      {cloud ? (
        <path
          d="M16 44a10 10 0 0 1 3-19.5A13 13 0 0 1 44 28a8 8 0 0 1 2 16z"
          fill="#dde3ea"
        />
      ) : null}
      {rain ? (
        <path
          d="M24 50l-3 6M34 50l-3 6M44 50l-3 6"
          stroke="#2f6fed"
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
        />
      ) : null}
    </svg>
  );
}

/** C15 */
export function Weather(props: {
  area: string;
  when: string;
  tempC: number;
  summary: string;
  rainPct: number;
  bestWindow?: string;
  source: string;
  official?: boolean;
  mock?: boolean;
}) {
  const t = useTranslations("blocks.places.weather");
  return (
    <Stack>
      <Panel as="section" aria-label={t("title", { area: props.area })}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[0.8125rem] leading-[1.25] text-muted-foreground">
              {props.area} · {props.when}
            </div>
            <div className="font-heading text-[2.75rem] leading-[1.05] font-normal">
              {props.tempC}
              <span aria-hidden>°</span>
              <span className="sr-only">{t("degrees")}</span>
            </div>
            <div className="text-[0.875rem] leading-[1.25]">{props.summary}</div>
          </div>
          <WeatherIcon rainPct={props.rainPct} />
        </div>
        <dl className="flex gap-2 text-[0.8125rem] leading-[1.25]">
          <div className="min-w-0 flex-1 rounded-xl bg-info-soft p-2 text-center">
            <dt>{t("rain")}</dt>
            <dd className="font-bold">{props.rainPct}%</dd>
          </div>
          {props.bestWindow ? (
            <div className="min-w-0 flex-1 rounded-xl bg-background p-2 text-center">
              <dt>{t("bestWindow")}</dt>
              <dd className="font-bold">{props.bestWindow}</dd>
            </div>
          ) : null}
        </dl>
      </Panel>
      <SourceChip source={props.source} official={props.official} />
      {props.mock ? <MockBadge /> : null}
    </Stack>
  );
}

/** Thai Pollution Control Department PM2.5 bands (µg/m³), coloured as in the design kit. */
export function pm25Level(v: number): {
  key: "veryGood" | "good" | "moderate" | "sensitive" | "unhealthy";
  color: string;
} {
  if (v <= 15) return { key: "veryGood", color: "#7cc27c" };
  if (v <= 25) return { key: "good", color: "#7cc27c" };
  if (v <= 37.5) return { key: "moderate", color: "#f3c14b" };
  if (v <= 75) return { key: "sensitive", color: "#f08c3a" };
  return { key: "unhealthy", color: "#d64545" };
}

/** C16 */
export function AirQuality(props: {
  pm25: number;
  summary: string;
  advice: string;
  week?: { day: string; pm25: number }[];
  source: string;
  official?: boolean;
  mock?: boolean;
}) {
  const t = useTranslations("blocks.places.air");
  const level = pm25Level(props.pm25);
  const levelText = t(`level.${level.key}`);
  // Bars are 1px per µg/m³ (design), squeezed to fit the 60px plot when a value is larger.
  const max = Math.max(60, ...(props.week ?? []).map((d) => d.pm25));
  return (
    <Stack>
      <Panel as="section" aria-label={t("title")}>
        <div className="flex items-center gap-3.5">
          <div
            className="flex size-[72px] shrink-0 flex-col items-center justify-center rounded-full text-white"
            style={{ backgroundColor: level.color }}
          >
            <BigNumber className="text-[1.625rem] font-bold">{props.pm25}</BigNumber>
            <span className="text-[0.625rem]">{t("unit")}</span>
          </div>
          <div className="min-w-0 text-[0.875rem] leading-normal">
            <b>{levelText}</b>
            {props.summary && props.summary !== levelText ? <span> · {props.summary}</span> : null}
            <br />
            <span className="text-muted-foreground">{props.advice}</span>
          </div>
        </div>
        {props.week && props.week.length > 0 ? (
          <ul aria-label={t("week")} className="flex h-20 items-end gap-1.5">
            {props.week.map((d) => {
              const l = pm25Level(d.pm25);
              return (
                <li key={d.day} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                  <span
                    aria-hidden
                    className="w-full rounded-md"
                    style={{ backgroundColor: l.color, height: `${((d.pm25 / max) * 60) / 16}rem` }}
                  />
                  <span aria-hidden className="text-[0.6875rem] text-muted-foreground">
                    {d.day}
                  </span>
                  <span className="sr-only">
                    {t("dayValue", { day: d.day, value: d.pm25, level: t(`level.${l.key}`) })}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </Panel>
      <SourceChip source={props.source} official={props.official} />
      {props.mock ? <MockBadge /> : null}
    </Stack>
  );
}

/** C17 */
export function CityAlert({
  title,
  detail,
  updatedAt,
  source,
}: {
  title: string;
  detail: string;
  updatedAt: string;
  source: string;
}) {
  const t = useTranslations("blocks.places.alert");
  const id = useId();
  return (
    <Stack>
      <section
        aria-labelledby={id}
        className="flex min-w-0 gap-3 rounded-[20px] bg-destructive-soft px-4 py-3.5 text-[#7a1e1e] dark:text-foreground"
      >
        <AlertCircleIcon size={22} className="shrink-0 text-[#b42318]" />
        <div className="min-w-0 text-[0.875rem] leading-normal">
          <b id={id}>
            <span className="sr-only">{t("label")}: </span>
            {title}
          </b>
          <br />
          {detail} · {t("updated", { time: updatedAt })}
        </div>
      </section>
      <SourceChip source={source} />
    </Stack>
  );
}

/** C18 */
export function StatusTracker({
  title,
  steps,
}: {
  title: string;
  steps: { label: string; at?: string; note?: string; done: boolean }[];
}) {
  const t = useTranslations("blocks.places.tracker");
  const id = useId();
  const currentIdx = steps.findIndex((s) => !s.done);
  return (
    <Stack>
      <Panel as="section" aria-labelledby={id} className="gap-0">
        <h3 id={id} className="pb-2.5 text-[0.9375rem] font-bold">
          {title}
        </h3>
        <ol>
          {steps.map((step, i) => {
            const state = step.done ? "done" : i === currentIdx ? "current" : "todo";
            const last = i === steps.length - 1;
            const sub = [step.at, step.note].filter(Boolean).join(" · ");
            return (
              <li key={`${i}-${step.label}`} className="flex gap-3" aria-current={state === "current" ? "step" : undefined}>
                <div aria-hidden className="flex flex-col items-center">
                  <span
                    className={cn(
                      "flex size-[18px] items-center justify-center rounded-full",
                      state === "todo" ? "bg-[#d5d9df] dark:bg-border" : "bg-primary text-primary-foreground",
                    )}
                  >
                    {state === "done" ? <CheckIcon size={11} /> : null}
                  </span>
                  {!last ? (
                    <span className={cn("min-h-[22px] w-0.5 flex-1", step.done ? "bg-primary" : "bg-[#d5d9df] dark:bg-border")} />
                  ) : null}
                </div>
                <div
                  className={cn(
                    "min-w-0 pb-3 text-[0.875rem] leading-[1.25] break-words",
                    state === "current" && "font-bold",
                    state === "todo" && "text-muted-foreground",
                  )}
                >
                  {step.label}
                  <span className="sr-only"> ({t(state)})</span>
                  {sub ? (
                    <>
                      <br />
                      <span className="text-xs font-normal text-muted-foreground">{sub}</span>
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </Panel>
    </Stack>
  );
}
