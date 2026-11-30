"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { useBlockActions } from "../context";
import { cn } from "cn";
import { ArrowSendIcon, LockIcon } from "./icons";
import { Stack } from "./shared";

type Status = "idle" | "locating" | "sent" | "outside" | "denied" | "unsupported" | "error";

const pill =
  "inline-flex h-[46px] min-h-11 items-center justify-center gap-2 rounded-full px-[18px] text-[0.9375rem] font-semibold outline-none transition-opacity focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50";

export function LocationRequest({ districtPlaceholder }: { districtPlaceholder?: string }) {
  const t = useTranslations("blocks.places.location");
  const { shareLocation, interactive } = useBlockActions();
  const [status, setStatus] = useState<Status>("idle");
  const [typing, setTyping] = useState(false);
  const [district, setDistrict] = useState("");
  const inputId = useId();
  const disabled = !interactive || !shareLocation;

  function requestPosition() {
    if (disabled) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatus("unsupported");
      setTyping(true);
      return;
    }
    setStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // The chat resolves the position to a district in the browser; the coordinates go no further.
        const result = shareLocation?.({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        if (result === "outside") {
          setStatus("outside");
          setTyping(true);
        } else {
          setStatus("sent");
        }
      },
      (err) => {
        setStatus(err.code === 1 ? "denied" : "error");
        setTyping(true);
      },
      { maximumAge: 60_000, timeout: 15_000 },
    );
  }

  function sendDistrict(event: React.FormEvent) {
    event.preventDefault();
    const value = district.trim();
    if (!value || disabled) return;
    shareLocation?.({ district: value });
  }

  const message = status === "idle" ? null : t(status);

  return (
    <Stack role="group" aria-label={t("title")} className="lg:flex-row lg:flex-wrap lg:items-center">
      <div className="flex flex-wrap gap-2 lg:contents">
        <button
          type="button"
          className={cn(pill, "bg-foreground text-background")}
          disabled={disabled || status === "locating" || status === "sent"}
          onClick={requestPosition}
        >
          <ArrowSendIcon size={16} />
          {t("useMyLocation")}
        </button>
        <button
          type="button"
          className={cn(pill, "border border-border bg-card text-foreground")}
          aria-expanded={typing}
          aria-controls={inputId}
          disabled={disabled}
          onClick={() => setTyping((v) => !v)}
        >
          {t("typeDistrict")}
        </button>
      </div>
      {typing ? (
        <form className="flex w-full gap-2" onSubmit={sendDistrict}>
          <label htmlFor={inputId} className="sr-only">
            {t("districtLabel")}
          </label>
          <input
            id={inputId}
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            placeholder={districtPlaceholder ?? t("districtPlaceholder")}
            autoComplete="off"
            disabled={disabled}
            className="h-[46px] min-h-11 min-w-0 flex-1 rounded-full border border-input bg-card px-4 text-[0.9375rem] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50"
          />
          <button
            type="submit"
            className={cn(pill, "bg-foreground text-background")}
            disabled={disabled || district.trim() === ""}
          >
            {t("send")}
          </button>
        </form>
      ) : null}
      {message ? (
        <p role="status" className="text-[0.8125rem] leading-normal text-muted-foreground">
          {message}
        </p>
      ) : null}
      <p className="flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground">
        <LockIcon size={13} className="shrink-0" />
        {t("oneTime")}
      </p>
    </Stack>
  );
}
