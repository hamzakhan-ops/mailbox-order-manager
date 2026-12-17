const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const time = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const day = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" });

export const formatDateTime = (d: Date | string) => dateTime.format(new Date(d));
export const formatTime = (d: Date | string) => time.format(new Date(d));
export const formatDay = (d: Date | string) => day.format(new Date(d));

/** First block of a UUID, enough to recognise an order at a glance. */
export const shortId = (id: string) => id.slice(0, 8).toUpperCase();

export function formatRelative(d: Date | string, now: Date = new Date()): string {
  const seconds = Math.round((now.getTime() - new Date(d).getTime()) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${days}d ago` : formatDay(d);
}
