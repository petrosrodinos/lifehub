/**
 * Recurrence-based expense prediction engine.
 *
 * Every category / subcategory is treated as a stream of "purchase events"
 * (same-day entries are merged into one event). From the gaps between events
 * we estimate when the next purchase will happen and inside which date window.
 *
 * The confidence ("accuracy") is not a guess: the engine replays the history,
 * predicting each past event using only the events before it, and measures how
 * often the real purchase landed inside the predicted window (walk-forward
 * backtest). A Laplace prior keeps small samples from claiming 100%.
 */

export const DAY_MS = 24 * 60 * 60 * 1000

export const PREDICTION_CONFIG = {
  /** How far back history is considered. */
  lookbackDays: 730,
  /** Minimum distinct purchase days required to predict anything. */
  minEvents: 3,
  /** Only the most recent N intervals drive the forecast (adapts to habit changes). */
  recentIntervals: 12,
  /** Only the most recent N backtest results feed the accuracy score. */
  recentBacktests: 12,
  /** Only the most recent N amounts drive the amount estimate. */
  recentAmounts: 12,
  /** A pattern overdue by more than this many cycles is considered abandoned. */
  maxMissedCycles: 3,
  /** Confidence multiplier applied for every missed cycle. */
  missedCyclePenalty: 0.6,
} as const

export type PurchaseEvent = {
  /** Whole UTC days since epoch. */
  day: number
  amount: number
}

export type WindowForecast = {
  predictedDay: number
  startDay: number
  endDay: number
  medianInterval: number
}

export type PredictionResult = {
  predictedDay: number
  windowStartDay: number
  windowEndDay: number
  predictedAmount: number
  amountMin: number
  amountMax: number
  /** 0..100 */
  confidence: number
  occurrences: number
  avgIntervalDays: number
  lastOccurrenceDay: number
}

export const toUtcDay = (date: Date): number => Math.floor(date.getTime() / DAY_MS)

export const fromUtcDay = (day: number): Date => new Date(day * DAY_MS)

const round2 = (value: number): number => Math.round(value * 100) / 100

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max)

export const median = (values: number[]): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

export const quantile = (values: number[], q: number): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const pos = (sorted.length - 1) * q
  const base = Math.floor(pos)
  const rest = pos - base
  return sorted[base + 1] !== undefined ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base]
}

/** Merges raw entries into one event per UTC day, sorted ascending. */
export const toPurchaseEvents = (entries: { date: Date; amount: number }[]): PurchaseEvent[] => {
  const byDay = new Map<number, number>()
  for (const entry of entries) {
    const day = toUtcDay(entry.date)
    byDay.set(day, (byDay.get(day) ?? 0) + Math.abs(entry.amount))
  }
  return [...byDay.entries()].map(([day, amount]) => ({ day, amount })).sort((a, b) => a.day - b.day)
}

/**
 * Forecasts the next event window from a history of (at least two) events.
 * Window half-width follows the spread (MAD) of recent intervals, bounded so a
 * chaotic pattern cannot "cheat" its accuracy with a huge window.
 */
export const forecastWindow = (events: PurchaseEvent[]): WindowForecast | null => {
  if (events.length < 2) return null

  const intervals: number[] = []
  for (let i = 1; i < events.length; i++) {
    intervals.push(events[i].day - events[i - 1].day)
  }
  const recent = intervals.slice(-PREDICTION_CONFIG.recentIntervals)
  const medianInterval = Math.max(1, median(recent))
  const mad = median(recent.map((interval) => Math.abs(interval - medianInterval)))

  const maxHalfWidth = Math.max(1, Math.round(medianInterval * 0.4))
  const halfWidth = clamp(Math.ceil(1.4826 * mad * 1.5), 1, maxHalfWidth)

  const lastDay = events[events.length - 1].day
  const predictedDay = lastDay + Math.round(medianInterval)

  return {
    predictedDay,
    startDay: predictedDay - halfWidth,
    endDay: predictedDay + halfWidth,
    medianInterval,
  }
}

/** Walk-forward backtest: share of past events that fell inside their forecast window. */
export const backtestHitRate = (events: PurchaseEvent[]): { hits: number; tests: number } => {
  const results: boolean[] = []
  // Need at least 3 prior events (2 intervals) to make a meaningful forecast.
  for (let i = 3; i < events.length; i++) {
    const forecast = forecastWindow(events.slice(0, i))
    if (!forecast) continue
    const actual = events[i].day
    results.push(actual >= forecast.startDay && actual <= forecast.endDay)
  }
  const recent = results.slice(-PREDICTION_CONFIG.recentBacktests)
  return { hits: recent.filter(Boolean).length, tests: recent.length }
}

const regularityScore = (events: PurchaseEvent[]): number => {
  const intervals: number[] = []
  for (let i = 1; i < events.length; i++) intervals.push(events[i].day - events[i - 1].day)
  const mean = intervals.reduce((sum, v) => sum + v, 0) / intervals.length
  if (mean <= 0) return 0
  const variance = intervals.reduce((sum, v) => sum + (v - mean) ** 2, 0) / intervals.length
  const cv = Math.sqrt(variance) / mean
  return 1 - Math.min(cv, 1)
}

export const predictNext = (events: PurchaseEvent[], todayDay: number): PredictionResult | null => {
  if (events.length < PREDICTION_CONFIG.minEvents) return null

  const forecast = forecastWindow(events)
  if (!forecast) return null

  const halfWidth = forecast.predictedDay - forecast.startDay
  const step = Math.max(1, Math.round(forecast.medianInterval))

  // Roll the forecast forward if the expected purchase is already overdue.
  let predictedDay = forecast.predictedDay
  let missedCycles = 0
  while (predictedDay + halfWidth < todayDay) {
    predictedDay += step
    missedCycles++
    if (missedCycles > PREDICTION_CONFIG.maxMissedCycles) return null
  }

  const { hits, tests } = backtestHitRate(events)
  let confidence =
    tests > 0
      ? (hits + 1) / (tests + 2) // Laplace-smoothed hit rate
      : 0.5 * regularityScore(events) // not enough history to backtest: cap at 50%
  confidence *= Math.pow(PREDICTION_CONFIG.missedCyclePenalty, missedCycles)

  const windowStartDay = Math.max(predictedDay - halfWidth, todayDay)
  const windowEndDay = predictedDay + halfWidth
  predictedDay = Math.max(predictedDay, windowStartDay)

  const amounts = events.slice(-PREDICTION_CONFIG.recentAmounts).map((event) => event.amount)
  const intervals = events.slice(1).map((event, i) => event.day - events[i].day)

  return {
    predictedDay,
    windowStartDay,
    windowEndDay,
    predictedAmount: round2(median(amounts)),
    amountMin: round2(quantile(amounts, 0.2)),
    amountMax: round2(quantile(amounts, 0.8)),
    confidence: round2(clamp(confidence, 0, 1) * 100),
    occurrences: events.length,
    avgIntervalDays: round2(intervals.reduce((sum, v) => sum + v, 0) / intervals.length),
    lastOccurrenceDay: events[events.length - 1].day,
  }
}

/* -------------------------------------------------------------------------- */
/*                            Time-of-day prediction                          */
/* -------------------------------------------------------------------------- */

export const MINUTES_PER_DAY = 24 * 60

export const TIME_CONFIG = {
  /** Only the most recent N purchases drive the time window. */
  recentPurchases: 20,
  /** Minimum purchases needed to predict a time window. */
  minPurchases: 3,
  /** Share of purchases the window must cover. */
  coverage: 0.7,
  /** Windows wider than this mean "no clear time habit" → no prediction. */
  maxWindowMinutes: 8 * 60,
  /** Windows are padded and snapped to this granularity. */
  snapMinutes: 15,
  minWindowMinutes: 60,
} as const

export type TimeWindow = {
  /** Minutes after UTC midnight (0..1439). End may be smaller than start when the window crosses midnight. */
  startMinute: number
  endMinute: number
}

export type TimePredictionResult = TimeWindow & {
  /** 0..100 — walk-forward backtested hit rate */
  confidence: number
}

export const minuteOfDayUtc = (date: Date): number => date.getUTCHours() * 60 + date.getUTCMinutes()

const mod = (value: number, n: number): number => ((value % n) + n) % n

export const isMinuteInWindow = (minute: number, window: TimeWindow): boolean =>
  window.startMinute <= window.endMinute
    ? minute >= window.startMinute && minute <= window.endMinute
    : minute >= window.startMinute || minute <= window.endMinute

/**
 * Smallest circular time-of-day arc containing `coverage` of the purchases
 * (circular so a 23:30 / 00:15 habit is handled correctly), padded and snapped.
 */
export const findTimeWindow = (minutes: number[]): TimeWindow | null => {
  if (minutes.length < TIME_CONFIG.minPurchases) return null

  const sorted = [...minutes].sort((a, b) => a - b)
  const n = sorted.length
  const k = Math.max(1, Math.ceil(n * TIME_CONFIG.coverage))
  const unrolled = [...sorted, ...sorted.map((m) => m + MINUTES_PER_DAY)]

  let bestStart = 0
  let bestSpan = Infinity
  for (let i = 0; i < n; i++) {
    const span = unrolled[i + k - 1] - unrolled[i]
    if (span < bestSpan) {
      bestSpan = span
      bestStart = i
    }
  }
  if (bestSpan > TIME_CONFIG.maxWindowMinutes) return null

  const snap = TIME_CONFIG.snapMinutes
  let start = Math.floor((unrolled[bestStart] - snap) / snap) * snap
  let end = Math.ceil((unrolled[bestStart + k - 1] + snap) / snap) * snap
  const shortfall = TIME_CONFIG.minWindowMinutes - (end - start)
  if (shortfall > 0) {
    start -= Math.ceil(shortfall / 2 / snap) * snap
    end += Math.ceil(shortfall / 2 / snap) * snap
  }

  return { startMinute: mod(start, MINUTES_PER_DAY), endMinute: mod(end, MINUTES_PER_DAY) }
}

/** Predicts the time-of-day window of the next purchase from chronologically ordered purchase times. */
export const predictTimeWindow = (chronologicalMinutes: number[]): TimePredictionResult | null => {
  const recent = chronologicalMinutes.slice(-TIME_CONFIG.recentPurchases)
  const window = findTimeWindow(recent)
  if (!window) return null

  let hits = 0
  let tests = 0
  for (let i = TIME_CONFIG.minPurchases; i < recent.length; i++) {
    const past = findTimeWindow(recent.slice(0, i))
    tests++
    if (past && isMinuteInWindow(recent[i], past)) hits++
  }
  const confidence = tests > 0 ? (hits + 1) / (tests + 2) : 0.5

  return { ...window, confidence: round2(clamp(confidence, 0, 1) * 100) }
}
