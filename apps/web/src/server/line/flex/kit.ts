import type { FlexComponent, LineAction } from "../types";
import { COLOR } from "./tokens";

export function txt(
  text: string,
  o: { size?: "xs" | "sm" | "md" | "lg" | "xl"; weight?: "regular" | "bold"; color?: string; wrap?: boolean; flex?: number } = {},
): FlexComponent {
  return {
    type: "text",
    text,
    size: o.size ?? "md",
    weight: o.weight ?? "regular",
    color: o.color ?? COLOR.foreground,
    wrap: o.wrap ?? true,
    ...(o.flex !== undefined ? { flex: o.flex } : {}),
  };
}

export function box(
  layout: "vertical" | "horizontal" | "baseline",
  contents: FlexComponent[],
  o: { spacing?: string; padding?: string; background?: string; cornerRadius?: string; margin?: string } = {},
): FlexComponent {
  return {
    type: "box",
    layout,
    contents,
    ...(o.spacing ? { spacing: o.spacing } : {}),
    ...(o.padding ? { paddingAll: o.padding } : {}),
    ...(o.background ? { backgroundColor: o.background } : {}),
    ...(o.cornerRadius ? { cornerRadius: o.cornerRadius } : {}),
    ...(o.margin ? { margin: o.margin } : {}),
  };
}

export function dot(color: string): FlexComponent {
  return {
    type: "box",
    layout: "vertical",
    contents: [],
    width: "10px",
    height: "10px",
    cornerRadius: "xxl",
    backgroundColor: color,
    flex: 0,
  };
}

export function separator(): FlexComponent {
  return { type: "separator", margin: "md", color: COLOR.secondary };
}

export function uriButton(label: string, uri: string, o: { primary?: boolean; color?: string } = {}): FlexComponent {
  return actionButton({ type: "uri", label, uri }, o);
}

export function actionButton(action: LineAction, o: { primary?: boolean; color?: string } = {}): FlexComponent {
  return {
    type: "button",
    style: o.primary ? "primary" : "secondary",
    height: "md",
    color: o.color ?? (o.primary ? COLOR.primary : COLOR.secondary),
    action,
  };
}

const TONE_BG = {
  default: COLOR.white,
  warning: COLOR.warningSoft,
  danger: COLOR.destructiveSoft,
  info: COLOR.infoSoft,
} as const;

export function bubble(o: {
  header?: FlexComponent;
  body: FlexComponent[];
  footer?: FlexComponent[];
  tone?: "default" | "warning" | "danger" | "info";
  size?: "kilo" | "mega" | "giga";
}): FlexComponent {
  const bg = TONE_BG[o.tone ?? "default"];
  return {
    type: "bubble",
    size: o.size ?? "mega",
    ...(o.header ? { header: o.header } : {}),
    body: box("vertical", o.body, { spacing: "md", padding: "lg" }),
    ...(o.footer && o.footer.length > 0 ? { footer: box("vertical", o.footer, { spacing: "sm", padding: "lg" }) } : {}),
    styles: {
      header: { backgroundColor: COLOR.white },
      body: { backgroundColor: bg },
      footer: { backgroundColor: COLOR.white },
    },
  };
}

export function carousel(bubbles: FlexComponent[]): FlexComponent {
  return { type: "carousel", contents: bubbles };
}
