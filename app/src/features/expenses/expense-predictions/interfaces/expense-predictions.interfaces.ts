export const ExpensePredictionLevels = {
  CATEGORY: 'CATEGORY',
  SUBCATEGORY: 'SUBCATEGORY',
} as const

export type ExpensePredictionLevel = (typeof ExpensePredictionLevels)[keyof typeof ExpensePredictionLevels]

export interface ExpensePrediction {
  uuid: string
  level: ExpensePredictionLevel
  category: { uuid: string; name: string; icon: string | null; color: string | null }
  subcategory: { uuid: string; name: string } | null
  predicted_date: string
  window_start: string
  window_end: string
  predicted_amount: number
  amount_min: number
  amount_max: number
  /** 0..100 — backtested hit rate of this pattern */
  confidence: number
  occurrences: number
  avg_interval_days: number
  last_occurrence_at: string
  /** Typical time of day, or null when there's no clear time habit */
  time_window: {
    /** Minutes after UTC midnight; end < start when the window crosses midnight */
    start_minute: number
    end_minute: number
    /** 0..100 — backtested hit rate of the time window */
    confidence: number
  } | null
}

export interface ExpensePredictionsResponse {
  computed_at: string | null
  predictions: ExpensePrediction[]
}

export interface ExpensePredictionsQueryParams {
  category_uuid?: string
  subcategory_uuid?: string
  from_date?: string
  to_date?: string
  min_amount?: number
  max_amount?: number
  min_confidence?: number
  max_confidence?: number
}

export interface RecalculatePredictionsResponse {
  computed_at: string
  count: number
}
