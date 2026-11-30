/** Keyframes and reveal rules shared by the landing page (prefixed lp- to stay out of the app's way). */
const CSS = `
.lp-rv{opacity:0;transform:translateY(3rem);transition:opacity .8s cubic-bezier(.2,.7,.2,1),transform .9s cubic-bezier(.2,.7,.2,1)}
.lp-rv.l{transform:translateX(-4rem) scale(.97)}.lp-rv.r{transform:translateX(4rem) scale(.97)}.lp-rv.in{opacity:1;transform:none}
.lp-hb{transition:opacity .45s,transform .45s}.lp-hb.off{opacity:.3;transform:scale(.96) translateY(-0.5rem)}
.lp-dock{position:fixed;left:50%;bottom:1.25rem;width:min(42.5rem,calc(100% - 2rem));z-index:50;opacity:0;pointer-events:none;transform:translate(-50%,170%) scale(.86);transition:transform .6s cubic-bezier(.2,.9,.25,1.12),opacity .35s}
.lp-dock.on{opacity:1;pointer-events:auto;transform:translate(-50%,0) scale(1)}
@keyframes lp-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-0.75rem)}}
@keyframes lp-mq{to{transform:translateX(-50%)}}
@keyframes lp-flo{0%,100%{transform:translateY(0)}50%{transform:translateY(-0.5rem)}}
@keyframes lp-spin{to{transform:rotate(360deg)}}
@keyframes lp-pin{from{opacity:0;transform:translateY(1rem) scale(.98)}to{opacity:1;transform:none}}
@keyframes lp-gone{to{opacity:0;filter:blur(0.5rem);transform:translateY(-0.875rem) scale(.96)}}
.lp-bob{display:inline-block;animation:lp-bob 6s ease-in-out infinite}.lp-flo{animation:lp-flo 9s ease-in-out infinite}
.lp-spin{animation:lp-spin .8s linear infinite}.lp-pin{animation:lp-pin .55s cubic-bezier(.2,.8,.2,1) both}.lp-gone{animation:lp-gone .6s ease forwards}
.lp-mq{display:flex;gap:0.75rem;width:max-content;animation:lp-mq 46s linear infinite}.lp-mq.rev{animation-direction:reverse}.lp-mqw:hover .lp-mq{animation-play-state:paused}
.lp-hl{transition:background .3s;border-radius:0.25rem;padding:0.0625rem 0.125rem}.lp-hl.on{background:#FFE2A8}
@media(max-width:73.75rem){.lp-collage{height:auto!important;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.5rem;align-items:start;padding:0 1.5rem}.lp-col{position:static!important;width:auto!important;transform:none!important}}
@media(max-width:42.5rem){.lp-collage{grid-template-columns:minmax(0,1fr);gap:1rem;padding:0 1rem}}
.lp-line{fill:none;stroke:#C9A24A;stroke-width:2.5;stroke-linejoin:round;color:#C9A24A;--g:none;--w:none;--d:#C9A24A;--sw:2.5;--bite:none}
@keyframes lp-train{from{transform:translateX(-200px)}to{transform:translateX(360px)}}
@keyframes lp-tuk{from{transform:translateX(0)}to{transform:translateX(-420px)}}
@keyframes lp-drift{from{transform:translateX(-80px)}to{transform:translateX(80px)}}
.lp-train{animation:lp-train 12s linear infinite}.lp-tuk{animation:lp-tuk 15s linear infinite}.lp-drift{animation:lp-drift 22s ease-in-out infinite alternate}
@media(prefers-reduced-motion:reduce){.lp-rv,.lp-rv.l,.lp-rv.r,.lp-hb,.lp-hb.off{opacity:1;transform:none;transition:none}.lp-bob,.lp-mq,.lp-pin,.lp-gone,.lp-spin,.lp-flo,.lp-train,.lp-tuk,.lp-drift{animation:none}.lp-dock,.lp-dock.on{transform:translate(-50%,0);transition:opacity .2s}}
`;
export function LandingStyles() {
  return <style dangerouslySetInnerHTML={{ __html: CSS }} />;
}
