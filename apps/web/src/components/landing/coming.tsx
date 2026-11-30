"use client";

import { useTranslations } from "next-intl";

type Item = { k: string; name: string; org: string; pad: number };

/** Under the roadmap ("coming in 2027"): two rows of agency logos scrolling in opposite directions (design 3). Logos need each agency's permission before this ships. */
function Row({ items, rev }: { items: Item[]; rev?: boolean }) {
  // Four copies so the -50% loop lands on an identical frame.
  const loop = [...items, ...items, ...items, ...items];
  return (
    <div className="lp-mqw overflow-hidden">
      <ul className={`lp-mq m-0 list-none p-0 ${rev ? "rev" : ""}`} style={{ animationDuration: "50s", gap: "1rem" }}>
        {loop.map((it, j) => (
          <li
            key={j}
            aria-hidden={j >= items.length ? true : undefined}
            className="flex items-center gap-3 rounded-full border bg-[#F7F9F8] py-2 pr-6 pl-2 whitespace-nowrap"
            style={{ borderColor: "rgba(15,27,45,0.06)" }}
          >
            <span className="box-border flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[0.875rem] bg-white shadow-[0_4px_12px_rgba(15,27,45,0.10),0_0_0_1px_rgba(15,27,45,0.06)]" style={{ padding: it.pad }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- static agency logo, fixed size */}
              <img src={`/agencies/${it.k}.png`} alt="" width={56} height={56} draggable={false} className="block size-full object-contain" />
            </span>
            <span>
              <span className="block text-[1rem] font-bold">{it.name}</span>
              <span className="block text-[0.75rem] text-[#5B6573]">{it.org}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Coming() {
  const t = useTranslations("landing.coming");
  const items = t.raw("items") as Item[];
  return (
    <section id="coming" className="overflow-hidden pb-[clamp(5rem,10vw,8rem)]">
      <div className="flex flex-col gap-4 [-webkit-mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)] [mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)]">
        <Row items={items.slice(0, 6)} />
        <Row items={items.slice(6)} rev />
      </div>
    </section>
  );
}
