import type messages from "../messages/th.json";
import type basics from "../messages/blocks/basics.th.json";
import type flow from "../messages/blocks/flow.th.json";
import type landing from "../messages/landing.th.json";
import type places from "../messages/blocks/places.th.json";
import type { routing } from "./routing";

// Makes locale values and message keys type-checked.
declare module "next-intl" {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: typeof messages & { blocks: { basics: typeof basics; places: typeof places; flow: typeof flow }; landing: typeof landing };
  }
}
