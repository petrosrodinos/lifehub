const DAY_MS = 24 * 60 * 60 * 1000;

const dateFormatter = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

/** Predictions are stored as UTC calendar days, so format them in UTC to avoid off-by-one shifts. */
export const formatPredictionDate = (iso: string) => dateFormatter.format(new Date(iso));

export const formatWindow = (startIso: string, endIso: string) => {
  const start = formatPredictionDate(startIso);
  const end = formatPredictionDate(endIso);
  return start === end ? start : `${start} – ${end}`;
};

const todayUtcDay = () => Math.floor(Date.now() / DAY_MS);
const utcDay = (iso: string) => Math.floor(new Date(iso).getTime() / DAY_MS);

export const formatRelativeDay = (iso: string) => {
  const diff = utcDay(iso) - todayUtcDay();
  if (diff <= 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff < 14) return `in ${diff} days`;
  if (diff < 60) return `in ${Math.round(diff / 7)} weeks`;
  return `in ${Math.round(diff / 30)} months`;
};

export const formatInterval = (days: number) => {
  if (days < 1.5) return "daily";
  if (days < 13) return `every ~${Math.round(days)} days`;
  if (days < 45) return `every ~${Math.round(days / 7)} weeks`;
  return `every ~${Math.round(days / 30)} months`;
};

export const formatComputedAt = (iso: string | null) => {
  if (!iso) return "never";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};

export const confidenceTone = (confidence: number) => {
  if (confidence >= 70) return { label: "High", text: "text-emerald-400", bar: "bg-emerald-500", badge: "bg-emerald-500/10 border-emerald-500/30" };
  if (confidence >= 40) return { label: "Medium", text: "text-amber-400", bar: "bg-amber-500", badge: "bg-amber-500/10 border-amber-500/30" };
  return { label: "Low", text: "text-rose-400", bar: "bg-rose-500", badge: "bg-rose-500/10 border-rose-500/30" };
};

const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

/** Converts the UTC minute-of-day window to the user's local time, anchored on the predicted day (DST-safe). */
export const formatTimeWindow = (predictedDateIso: string, startMinute: number, endMinute: number) => {
  const base = new Date(predictedDateIso).getTime();
  const end = endMinute < startMinute ? endMinute + 24 * 60 : endMinute;
  return `${timeFormatter.format(new Date(base + startMinute * 60000))} – ${timeFormatter.format(new Date(base + end * 60000))}`;
};
