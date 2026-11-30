import { useFormatter } from "next-intl";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A date as `<time>`: a machine-readable `dateTime` and visible text in the page's language
 * (Thai shows the Buddhist year). A bare `YYYY-MM-DD` is that day in Bangkok; a timestamp is shown
 * as its day in Bangkok. A value that is not a date is shown as it is.
 */
export function LocalDate({
  value,
  dateStyle = "long",
}: {
  value: string;
  dateStyle?: "full" | "long" | "medium" | "short";
}) {
  const format = useFormatter();
  const day = DAY.test(value);
  const date = new Date(day ? `${value}T00:00:00+07:00` : value);
  if (Number.isNaN(date.getTime())) {
    return <span>{value}</span>;
  }
  return (
    <time dateTime={day ? value : date.toISOString()}>
      {format.dateTime(date, { dateStyle, timeZone: "Asia/Bangkok" })}
    </time>
  );
}
