"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState, type ReactNode } from "react";

import { Field, FieldGroup, controlClass, fieldProps } from "@/components/onboard/fields";
import {
  deleteProfile,
  loadProfile,
  saveProfile,
  type LoadResult,
} from "@/components/onboard/profile-api";
import { Button, buttonVariants } from "@/components/ui/button";
import { useRemote } from "@/hooks/use-remote";
import { Link } from "@/i18n/navigation";
import { getDemoDistrict, listDemoDistricts } from "@/lib/demo-cases";
import {
  EMPTY_DRAFT,
  STEP_ORDER,
  firstErrorField,
  fromProfile,
  toProfile,
  validateAll,
  validateStep,
  type Draft,
  type Errors,
  type FieldError,
  type StepKey,
} from "@/lib/onboard";
import { cn } from "@/lib/utils";

type View =
  | "intro"
  | StepKey
  | "review"
  | "saved"
  | "manage"
  | "confirm-delete"
  | "deleted"
  | "unavailable";

const TOTAL_STEPS = 4;
const buttonClass = "h-auto min-h-12 w-full rounded-full px-5 text-[1.0625rem]";

/** After a view change, move focus to its heading so a screen reader starts reading from the top. */
function focusId(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus());
}

/**
 * The onboarding flow and the "My details" page in one client component: it asks the server what is saved, then shows the
 * intro (nothing saved), the three questions and the check screen, or the saved details with edit and delete. Nothing is sent
 * to the server until the person ticks the permission box on the check screen and presses Save.
 */
export function OnboardFlow() {
  const t = useTranslations("onboard");
  const locale = useLocale() as "th" | "en";
  const remote = useRemote(loadProfile);

  const [view, setView] = useState<View | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<Errors>({});
  const [consent, setConsent] = useState(false);
  const [consentMissing, setConsentMissing] = useState(false);
  const [returnToReview, setReturnToReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<"save" | "delete" | null>(null);
  // What the page changed itself (after Save or Delete); it wins over the first load.
  const [override, setOverride] = useState<LoadResult | null>(null);

  const months = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale === "th" ? "th-TH" : "en-GB", { month: "long" });
    return Array.from({ length: 12 }, (_, i) => format.format(new Date(2000, i, 1)));
  }, [locale]);
  const districts = useMemo(() => listDemoDistricts(locale), [locale]);

  const known: LoadResult | null = override ?? (remote.status === "success" ? remote.data : null);
  const saved = known?.kind === "saved" ? known : null;
  const current: View | null =
    view ?? (known ? (known.kind === "saved" ? "manage" : known.kind === "none" ? "intro" : "unavailable") : null);

  function go(next: View) {
    setView(next);
    setFailed(null);
    focusId("onboard-heading");
  }

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function next(step: StepKey) {
    const found = validateStep(step, draft);
    setErrors(found);
    const first = firstErrorField(step, found);
    if (first) {
      focusId(`onboard-${first}`);
      return;
    }
    go(returnToReview ? "review" : (STEP_ORDER[STEP_ORDER.indexOf(step) + 1] ?? "review"));
  }

  function back(step: StepKey) {
    if (returnToReview) return go("review");
    const index = STEP_ORDER.indexOf(step);
    go(index === 0 ? (saved ? "manage" : "intro") : STEP_ORDER[index - 1]);
  }

  function edit(step: StepKey) {
    setReturnToReview(true);
    go(step);
  }

  function startEditing() {
    if (!saved) return;
    setDraft(fromProfile(saved.profile, locale));
    setErrors({});
    setConsent(false);
    setConsentMissing(false);
    setReturnToReview(false);
    go("name");
  }

  async function save() {
    if (!consent) {
      setConsentMissing(true);
      focusId("onboard-consent");
      return;
    }
    const problem = validateAll(draft);
    if (problem) {
      setErrors(problem.errors);
      setReturnToReview(true);
      go(problem.step);
      return;
    }
    setBusy(true);
    setFailed(null);
    const profile = toProfile(draft);
    const result = await saveProfile(profile);
    setBusy(false);
    if (result === "saved") {
      setOverride({ kind: "saved", profile, consentedAt: new Date().toISOString() });
      setReturnToReview(false);
      go("saved");
    } else if (result === "unavailable") {
      go("unavailable");
    } else {
      setFailed("save");
    }
  }

  async function remove() {
    setBusy(true);
    setFailed(null);
    const result = await deleteProfile();
    setBusy(false);
    if (result === "deleted") {
      setOverride({ kind: "none" });
      setDraft(EMPTY_DRAFT);
      setConsent(false);
      go("deleted");
    } else if (result === "unavailable") {
      go("unavailable");
    } else {
      setFailed("delete");
    }
  }

  const heading = (text: string) => (
    <h1
      id="onboard-heading"
      tabIndex={-1}
      className="font-heading text-[2rem] leading-[1.15] font-normal text-balance outline-none sm:text-[2.5rem]"
    >
      {text}
    </h1>
  );

  const stepNumber = current === "name" ? 1 : current === "contact" ? 2 : current === "address" ? 3 : current === "review" ? 4 : 0;
  const progress =
    stepNumber > 0 ? (
      <div className="flex flex-col gap-1.5">
        <div aria-hidden className="flex gap-1.5">
          {Array.from({ length: TOTAL_STEPS }, (_, i) => (
            <i key={i} className={cn("h-1.5 flex-1 rounded-full", i < stepNumber ? "bg-primary" : "bg-foreground/15")} />
          ))}
        </div>
        <p className="text-[0.9375rem] font-semibold text-muted-foreground">
          {t("progress", { n: stepNumber, total: TOTAL_STEPS })}
        </p>
      </div>
    ) : null;

  const nameOf = (slug: string) => getDemoDistrict(slug, locale)?.name ?? slug;
  const errorText = (code?: FieldError) => (code ? t(`errors.${code}`) : undefined);

  if (!current) {
    return (
      <Shell>
        {remote.status === "error" ? (
          <div className="flex flex-col gap-4" role="alert">
            {heading(t("loadError"))}
            <Button className={buttonClass} onClick={remote.retry}>
              {t("retry")}
            </Button>
          </div>
        ) : (
          <p role="status" className="text-[1.0625rem] text-muted-foreground">
            {t("loading")}
          </p>
        )}
      </Shell>
    );
  }

  if (current === "intro") {
    return (
      <Shell
        footer={
          <>
            <Button className={buttonClass} onClick={() => go("name")}>
              {t("intro.start")}
            </Button>
            <Link href="/" className={cn(buttonVariants({ variant: "outline" }), buttonClass)}>
              {t("intro.later")}
            </Link>
          </>
        }
      >
        {heading(t("intro.heading"))}
        <p className="text-[1.1875rem] leading-normal text-muted-foreground">{t("intro.body")}</p>
        <ul className="flex flex-col gap-2 rounded-[20px] bg-accent p-4 pl-9 text-[1.0625rem] text-foreground [&>li]:list-disc marker:text-primary">
          <li>{t("intro.topicName")}</li>
          <li>{t("intro.topicContact")}</li>
          <li>{t("intro.topicAddress")}</li>
        </ul>
      </Shell>
    );
  }

  if (current === "name") {
    return (
      <Shell footer={<StepButtons label={returnToReview ? t("review.heading") : t("next")} backLabel={t("back")} onNext={() => next("name")} onBack={() => back("name")} />}>
        {progress}
        {heading(t("name.heading"))}
        <p className="-mt-2 text-[1.0625rem] text-muted-foreground">{t("name.hint")}</p>
        <Field id="onboard-full_name" label={t("name.fullName")} error={errorText(errors.full_name)}>
          <input
            {...fieldProps("onboard-full_name", undefined, errorText(errors.full_name))}
            className={controlClass}
            value={draft.full_name}
            onChange={(e) => set("full_name", e.target.value)}
            autoComplete="name"
            maxLength={120}
          />
        </Field>
        <FieldGroup
          id="onboard-birth"
          legend={t("name.birth")}
          hint={t("name.birthHint")}
          error={errorText(errors.day)}
          className="grid-cols-[5rem_1fr_6.5rem]"
        >
          <input
            id="onboard-day"
            aria-label={t("name.day")}
            placeholder={t("name.day")}
            aria-invalid={errors.day ? true : undefined}
            className={controlClass}
            value={draft.day}
            onChange={(e) => set("day", e.target.value)}
            inputMode="numeric"
            autoComplete="bday-day"
            maxLength={2}
          />
          <select
            id="onboard-month"
            aria-label={t("name.month")}
            aria-invalid={errors.day ? true : undefined}
            className={controlClass}
            value={draft.month}
            onChange={(e) => set("month", e.target.value)}
            autoComplete="bday-month"
          >
            <option value="">{t("name.monthPlaceholder")}</option>
            {months.map((name, i) => (
              <option key={name} value={String(i + 1)}>
                {name}
              </option>
            ))}
          </select>
          <input
            id="onboard-year"
            aria-label={t("name.year")}
            placeholder={t("name.year")}
            aria-invalid={errors.day ? true : undefined}
            className={controlClass}
            value={draft.year}
            onChange={(e) => set("year", e.target.value)}
            inputMode="numeric"
            autoComplete="bday-year"
            maxLength={4}
          />
        </FieldGroup>
      </Shell>
    );
  }

  if (current === "contact") {
    return (
      <Shell footer={<StepButtons label={returnToReview ? t("review.heading") : t("next")} backLabel={t("back")} onNext={() => next("contact")} onBack={() => back("contact")} />}>
        {progress}
        {heading(t("contact.heading"))}
        <Field
          id="onboard-phone"
          label={t("contact.phone")}
          hint={t("contact.phoneHint")}
          error={errorText(errors.phone)}
        >
          <input
            {...fieldProps("onboard-phone", t("contact.phoneHint"), errorText(errors.phone))}
            className={controlClass}
            value={draft.phone}
            onChange={(e) => set("phone", e.target.value)}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={20}
          />
        </Field>
        <Field
          id="onboard-id_last4"
          label={t("contact.idLast4")}
          hint={t("contact.idHint")}
          error={errorText(errors.id_last4)}
        >
          <input
            {...fieldProps("onboard-id_last4", t("contact.idHint"), errorText(errors.id_last4))}
            className={controlClass}
            value={draft.id_last4}
            onChange={(e) => set("id_last4", e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            maxLength={17}
          />
        </Field>
      </Shell>
    );
  }

  if (current === "address") {
    return (
      <Shell footer={<StepButtons label={returnToReview ? t("review.heading") : t("next")} backLabel={t("back")} onNext={() => next("address")} onBack={() => back("address")} />}>
        {progress}
        {heading(t("address.heading"))}
        <Field id="onboard-district" label={t("address.district")} error={errorText(errors.district)}>
          <select
            {...fieldProps("onboard-district", undefined, errorText(errors.district))}
            className={controlClass}
            value={draft.district}
            onChange={(e) => set("district", e.target.value)}
          >
            <option value="">{t("address.districtPlaceholder")}</option>
            {districts.map((d) => (
              <option key={d.slug} value={d.slug}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="onboard-address"
          label={t("address.address")}
          hint={t("address.addressHint")}
          error={errorText(errors.address)}
        >
          <textarea
            {...fieldProps("onboard-address", t("address.addressHint"), errorText(errors.address))}
            className={cn(controlClass, "h-auto min-h-28 py-3")}
            value={draft.address}
            onChange={(e) => set("address", e.target.value)}
            autoComplete="street-address"
            maxLength={300}
          />
        </Field>
      </Shell>
    );
  }

  if (current === "review") {
    const birthParts = draft.month ? `${draft.day} ${months[Number(draft.month) - 1] ?? ""} ${draft.year}` : "";
    const rows: [StepKey, string, string][] = [
      ["name", t("rows.name"), draft.full_name],
      ["name", t("rows.birth"), birthParts],
      ["contact", t("rows.phone"), draft.phone],
      ["contact", t("rows.id"), `•••• ${draft.id_last4.replace(/\D/g, "").slice(-4)}`],
      ["address", t("rows.district"), nameOf(draft.district)],
      ["address", t("rows.address"), draft.address],
    ];
    return (
      <Shell
        footer={
          <>
            <Button
              className={cn(buttonClass, !consent && "opacity-60")}
              aria-disabled={!consent || busy}
              onClick={() => (busy ? undefined : void save())}
            >
              {busy ? t("review.saving") : t("review.save")}
            </Button>
            <Button variant="outline" className={buttonClass} onClick={() => go("address")}>
              {t("back")}
            </Button>
          </>
        }
      >
        {progress}
        {heading(t("review.heading"))}
        <ul className="flex flex-col divide-y divide-foreground/10 rounded-[20px] border border-foreground/10 bg-card">
          {rows.map(([step, label, value], i) => (
            <li key={`${label}-${i}`} className="flex items-baseline gap-3 px-4 py-3">
              <span className="w-16 shrink-0 text-[0.9375rem] font-semibold text-muted-foreground">{label}</span>
              <span className="min-w-0 flex-1 text-[1.0625rem] break-words">{value}</span>
              <button
                type="button"
                onClick={() => edit(step)}
                className="min-h-11 shrink-0 rounded-lg px-2 text-[1rem] font-semibold text-primary underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring"
              >
                {t("review.edit")}
                <span className="sr-only"> {label}</span>
              </button>
            </li>
          ))}
        </ul>
        <label className="flex cursor-pointer items-start gap-3 text-[1.0625rem] leading-snug">
          <input
            id="onboard-consent"
            type="checkbox"
            checked={consent}
            onChange={(e) => {
              setConsent(e.target.checked);
              if (e.target.checked) setConsentMissing(false);
            }}
            aria-describedby={consentMissing ? "onboard-consent-error" : undefined}
            className="mt-0.5 size-7 shrink-0 accent-primary"
          />
          <span>{t("review.consent")}</span>
        </label>
        {consentMissing ? (
          <p id="onboard-consent-error" role="alert" className="text-[1rem] font-semibold text-destructive">
            {t("review.consentNeeded")}
          </p>
        ) : null}
        {failed === "save" ? (
          <p role="alert" className="text-[1rem] font-semibold text-destructive">
            {t("review.saveFailed")}
          </p>
        ) : null}
        <p className="text-[0.9375rem] text-muted-foreground">{t("review.cookieNote")}</p>
      </Shell>
    );
  }

  if (current === "saved") {
    return (
      <Shell
        footer={
          <>
            <Link href="/" className={cn(buttonVariants(), buttonClass)}>
              {t("saved.home")}
            </Link>
            <Button variant="outline" className={buttonClass} onClick={() => go("manage")}>
              {t("saved.manage")}
            </Button>
          </>
        }
      >
        {heading(t("saved.heading"))}
        <p role="status" className="text-[1.1875rem] leading-normal text-muted-foreground">
          {t("saved.body")}
        </p>
      </Shell>
    );
  }

  if (current === "manage" && saved) {
    const mine = fromProfile(saved.profile, locale);
    const when = new Intl.DateTimeFormat(locale === "th" ? "th-TH" : "en-GB", { dateStyle: "long" }).format(
      new Date(saved.consentedAt),
    );
    const rows: [string, string][] = [
      [t("rows.name"), mine.full_name],
      [t("rows.birth"), `${mine.day} ${months[Number(mine.month) - 1] ?? ""} ${mine.year}`],
      [t("rows.phone"), mine.phone],
      [t("rows.id"), `•••• ${mine.id_last4}`],
      [t("rows.district"), nameOf(mine.district)],
      [t("rows.address"), mine.address],
    ];
    return (
      <Shell
        footer={
          <>
            <Button className={buttonClass} onClick={startEditing}>
              {t("manage.edit")}
            </Button>
            <Button
              variant="outline"
              className={cn(buttonClass, "border-destructive text-destructive hover:text-destructive")}
              onClick={() => go("confirm-delete")}
            >
              {t("manage.delete")}
            </Button>
            <Link href="/" className={cn(buttonVariants({ variant: "ghost" }), buttonClass)}>
              {t("manage.home")}
            </Link>
          </>
        }
      >
        {heading(t("manage.heading"))}
        <p className="text-[1.0625rem] text-muted-foreground">{t("manage.body")}</p>
        <dl className="flex flex-col divide-y divide-foreground/10 rounded-[20px] border border-foreground/10 bg-card">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-3 px-4 py-3">
              <dt className="w-16 shrink-0 text-[0.9375rem] font-semibold text-muted-foreground">{label}</dt>
              <dd className="min-w-0 flex-1 text-[1.0625rem] break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-[0.9375rem] text-muted-foreground">{t("manage.consentedAt", { date: when })}</p>
      </Shell>
    );
  }

  if (current === "confirm-delete") {
    return (
      <Shell
        footer={
          <>
            <Button
              variant="outline"
              className={cn(buttonClass, "border-destructive text-destructive hover:text-destructive")}
              aria-disabled={busy}
              onClick={() => (busy ? undefined : void remove())}
            >
              {t("confirmDelete.confirm")}
            </Button>
            <Button className={buttonClass} onClick={() => go("manage")}>
              {t("confirmDelete.cancel")}
            </Button>
          </>
        }
      >
        {heading(t("confirmDelete.heading"))}
        <p className="text-[1.1875rem] leading-normal text-muted-foreground">{t("confirmDelete.body")}</p>
        {failed === "delete" ? (
          <p role="alert" className="text-[1rem] font-semibold text-destructive">
            {t("confirmDelete.failed")}
          </p>
        ) : null}
      </Shell>
    );
  }

  if (current === "deleted") {
    return (
      <Shell
        footer={
          <>
            <Button className={buttonClass} onClick={() => go("intro")}>
              {t("deleted.again")}
            </Button>
            <Link href="/" className={cn(buttonVariants({ variant: "outline" }), buttonClass)}>
              {t("deleted.home")}
            </Link>
          </>
        }
      >
        {heading(t("deleted.heading"))}
        <p role="status" className="text-[1.1875rem] leading-normal text-muted-foreground">
          {t("deleted.body")}
        </p>
      </Shell>
    );
  }

  // "unavailable", and "manage" when nothing is saved (cannot normally happen).
  return (
    <Shell
      footer={
        <Link href="/" className={cn(buttonVariants(), buttonClass)}>
          {t("unavailable.home")}
        </Link>
      }
    >
      {heading(t("unavailable.heading"))}
      <p className="text-[1.1875rem] leading-normal text-muted-foreground">{t("unavailable.body")}</p>
    </Shell>
  );
}

/** The page column: content scrolls, the action buttons stay at the bottom of the screen. */
function Shell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-84px)] w-full max-w-180 flex-col">
      <div className="flex flex-1 flex-col gap-5 px-4 pt-5 pb-6 sm:px-5 lg:pt-10">{children}</div>
      {footer ? (
        <div className="sticky bottom-0 flex flex-col gap-2 border-t border-foreground/10 bg-background px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

function StepButtons({
  label,
  backLabel,
  onNext,
  onBack,
}: {
  label: string;
  backLabel: string;
  onNext: () => void;
  onBack: () => void;
}) {
  return (
    <>
      <Button className={buttonClass} onClick={onNext}>
        {label}
      </Button>
      <Button variant="outline" className={buttonClass} onClick={onBack}>
        {backLabel}
      </Button>
    </>
  );
}
