"use client";

import { LandmarkSprite } from "./art";
import { Ask } from "./ask";
import { Coming } from "./coming";
import { Dock, useDockVisible } from "./dock";
import { Features } from "./features";
import { Footer } from "./footer";
import { LineSection } from "./line";
import { Persona } from "./persona";
import { Roadmap } from "./roadmap";
import { Statement } from "./statement";
import { Banner, Hero, Nav, ProgressBar } from "./top";

export function LandingPage() {
  const dockOn = useDockVisible();
  return (
    <div className="min-h-screen w-full overflow-x-clip bg-white leading-[normal] text-foreground">
      <LandmarkSprite />
      <ProgressBar />
      <Banner />
      <Nav />
      <Hero dockOn={dockOn} />
      <Statement />
      <Persona />
      <Features />
      <Roadmap />
      <Coming />
      <LineSection />
      <Ask />
      <Footer />
      <Dock on={dockOn} />
    </div>
  );
}
