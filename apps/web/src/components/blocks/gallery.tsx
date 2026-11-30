"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

import { BlockActionsProvider, BlockView } from "./index";
import { allFixtures } from "./fixtures";

/** Dev gallery: every block (C01–C38) in a phone-width column, live or read-only. Dark mode follows the system. */
export function BlockGallery() {
  const [interactive, setInteractive] = useState(true);
  const [log, setLog] = useState<string[]>([]);
  const [only, setOnly] = useState<string[] | null>(null);
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("only");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOnly(raw ? raw.split(",") : null);
  }, []);
  const shown = only ? allFixtures.filter((f) => only.includes(f.code)) : allFixtures;
  const push = (line: string) => setLog((l) => [line, ...l].slice(0, 5));

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-8 px-4 py-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl">Answer blocks ({allFixtures.length})</h1>
        <Button variant="outline" onClick={() => setInteractive((v) => !v)}>
          {interactive ? "Interactive (newest message)" : "Read-only (older message)"}
        </Button>
        <p aria-live="polite" className="min-h-10 text-sm text-muted-foreground">
          {log.length ? log.join(" · ") : "Actions sent to the chat appear here."}
        </p>
      </header>
      <BlockActionsProvider
        value={{
          interactive,
          ask: (text) => push(`ask: ${text}`),
          shareLocation: (input) => push(`location: ${JSON.stringify(input)}`),
        }}
      >
        {shown.map(({ code, title, block }) => (
          <section key={`${code}-${title}`} aria-label={`${code} ${title}`} className="flex flex-col gap-2">
            <h2 className="font-sans text-sm font-medium text-muted-foreground">
              {code} · {title}
            </h2>
            <BlockView block={block} />
          </section>
        ))}
      </BlockActionsProvider>
    </div>
  );
}
