export type LineAction =
  | { type: "message"; label: string; text: string }
  | { type: "uri"; label: string; uri: string }
  | { type: "location"; label: string }
  | { type: "postback"; label: string; data: string; displayText?: string };

export type QuickReply = { items: { type: "action"; action: LineAction }[] };

export type FlexComponent = { type: string; [key: string]: unknown };

export type LineMessage =
  | { type: "text"; text: string; quickReply?: QuickReply }
  | { type: "flex"; altText: string; contents: FlexComponent; quickReply?: QuickReply };

type EventBase = {
  webhookEventId: string;
  replyToken?: string;
  source: { type: "user" | "group" | "room"; userId?: string };
  deliveryContext?: { isRedelivery: boolean };
};

export type LineEvent =
  | (EventBase & {
      type: "message";
      message:
        | { type: "text"; text: string }
        | { type: "location"; latitude: number; longitude: number }
        | { type: "other" };
    })
  | (EventBase & { type: "postback"; postback: { data: string } })
  | (EventBase & { type: "follow" })
  | (EventBase & { type: "unfollow" });
