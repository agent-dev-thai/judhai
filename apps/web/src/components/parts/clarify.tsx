"use client";

import { ChevronsUpDownIcon, MapPinIcon, RotateCcwIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { useRemote } from "@/hooks/use-remote";
import { getDistricts } from "@/lib/api";
import type { ClarifyData, ClarifyOption } from "@/lib/chat-types";
import { langOf } from "@/lib/text";

type Option = { value: string; label: string };

/** What the user picked: the text to send and, for a district, its slug. */
export type ClarifyChoice = { text: string; district?: string };

function normalise(options: ClarifyOption[] = []): Option[] {
  return options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option,
  );
}

const ClosePopover = createContext<() => void>(() => {});

/** A searchable list of districts: `command` in a `popover`. */
function DistrictPicker({
  options,
  disabled,
  onSelect,
}: {
  options: Option[];
  disabled: boolean;
  onSelect: (option: Option) => void;
}) {
  // The server may send the districts as options; otherwise ask the API.
  return options.length > 0 ? (
    <DistrictPopover disabled={disabled}>
      <DistrictList items={options} onSelect={onSelect} />
    </DistrictPopover>
  ) : (
    <RemoteDistrictPicker disabled={disabled} onSelect={onSelect} />
  );
}

function RemoteDistrictPicker({
  disabled,
  onSelect,
}: {
  disabled: boolean;
  onSelect: (option: Option) => void;
}) {
  const t = useTranslations("clarify");
  const tc = useTranslations("common");
  const locale = useLocale();
  const load = useCallback(
    async () =>
      (await getDistricts(locale)).map((item) => ({
        value: item.slug,
        label: item.name,
      })),
    [locale],
  );
  const districts = useRemote(load);

  return (
    <DistrictPopover disabled={disabled}>
      {districts.data ? (
        <DistrictList items={districts.data} onSelect={onSelect} />
      ) : districts.status === "error" ? (
        <div role="alert" className="flex flex-col items-start gap-2 p-3 text-sm">
          <p className="text-destructive">{t("districtError")}</p>
          <Button variant="outline" className="min-h-11" onClick={districts.retry}>
            <RotateCcwIcon />
            {tc("retry")}
          </Button>
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
          <Spinner />
          {t("districtLoading")}
        </p>
      )}
    </DistrictPopover>
  );
}

/** The trigger and popover; the list inside closes it through `ClosePopover`. */
function DistrictPopover({
  disabled,
  children,
}: {
  disabled: boolean;
  children: React.ReactNode;
}) {
  const t = useTranslations("clarify");
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            className="min-h-11 w-fit"
            disabled={disabled}
          />
        }
      >
        <MapPinIcon />
        {t("districtSelect")}
        <ChevronsUpDownIcon />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <ClosePopover.Provider value={() => setOpen(false)}>
          {children}
        </ClosePopover.Provider>
      </PopoverContent>
    </Popover>
  );
}

function DistrictList({
  items,
  onSelect,
}: {
  items: Option[];
  onSelect: (option: Option) => void;
}) {
  const t = useTranslations("clarify");
  const close = useContext(ClosePopover);

  return (
    <Command>
      <CommandInput placeholder={t("districtPlaceholder")} />
      <CommandList>
        <CommandEmpty>{t("districtEmpty")}</CommandEmpty>
        <CommandGroup>
          {items.map((item) => (
            <CommandItem
              key={item.value}
              value={item.label}
              keywords={[item.value]}
              onSelect={() => {
                close();
                onSelect(item);
              }}
            >
              <span lang={langOf(item.label)}>{item.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

/**
 * One question from the assistant. `kind: "district"` shows the district
 * picker; every other kind shows its options as chips. Picking one sends the
 * option's label as the next user message.
 */
export function Clarify({
  data,
  disabled,
  onSelect,
}: {
  data: ClarifyData;
  /** True for every clarify except the one in the newest message. */
  disabled: boolean;
  onSelect: (choice: ClarifyChoice) => void;
}) {
  const t = useTranslations("chat");
  const intent = data.kind === "intent";
  let options = normalise(data.options);
  // The intent question has fixed choices; the client supplies its own copy
  // when the server leaves the question or the options out.
  if (intent && options.length === 0) {
    options = (["ask", "report", "status"] as const).map((key) => ({
      value: key,
      label: t(`intentOptions.${key}`),
    }));
  }
  const question = data.question || (intent ? t("intentQuestion") : "");

  return (
    <div className="flex flex-col gap-3">
      {question ? <p className="text-sm leading-[1.6]">{question}</p> : null}
      {data.kind === "district" ? (
        <DistrictPicker
          options={options}
          disabled={disabled}
          onSelect={(option) =>
            onSelect({ text: option.label, district: option.value })
          }
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {options.map((option) => (
            <Button
              key={option.value}
              variant="outline"
              size="sm"
              className="h-auto min-h-11 max-w-full whitespace-normal text-left"
              disabled={disabled}
              onClick={() => onSelect({ text: option.label })}
            >
              <span lang={langOf(option.label)}>{option.label}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
