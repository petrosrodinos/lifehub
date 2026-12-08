import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import {
  useExpensePredictions,
  useRecalculateExpensePredictions,
} from "../../../../../features/expenses/expense-predictions/hooks/use-expense-predictions";
import type { ExpensePredictionsQueryParams } from "../../../../../features/expenses/expense-predictions/interfaces/expense-predictions.interfaces";
import { formatCurrency } from "../../../../../utils/format-currency.utils";
import { StatsCardSkeleton } from "../account-overview/StatsCardSkeleton";
import { PredictionCard } from "./PredictionCard";
import { PredictionFilters } from "./PredictionFilters";
import { DEFAULT_PREDICTION_FILTERS, type PredictionFiltersState } from "./prediction-filters";
import { formatComputedAt, formatTimeWindow, formatWindow } from "./prediction.utils";

function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

const toNumber = (value: string) => {
  if (value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

const toQueryParams = (filters: PredictionFiltersState): ExpensePredictionsQueryParams => {
  const minAmount = toNumber(filters.minAmount);
  const maxAmount = toNumber(filters.maxAmount);
  const [minConfidence, maxConfidence] = filters.confidence;
  const swapAmounts = minAmount !== undefined && maxAmount !== undefined && minAmount > maxAmount;
  const swapDates = filters.fromDate && filters.toDate && filters.fromDate > filters.toDate;

  return {
    category_uuid: filters.categoryUuid || undefined,
    subcategory_uuid: filters.subcategoryUuid || undefined,
    from_date: (swapDates ? filters.toDate : filters.fromDate) || undefined,
    to_date: (swapDates ? filters.fromDate : filters.toDate) || undefined,
    min_amount: swapAmounts ? maxAmount : minAmount,
    max_amount: swapAmounts ? minAmount : maxAmount,
    min_confidence: minConfidence > 0 ? minConfidence : undefined,
    max_confidence: maxConfidence < 100 ? maxConfidence : undefined,
  };
};

export function ExpensePredictions() {
  const [filters, setFilters] = useState<PredictionFiltersState>(DEFAULT_PREDICTION_FILTERS);
  const debouncedFilters = useDebouncedValue(filters);
  const params = useMemo(() => toQueryParams(debouncedFilters), [debouncedFilters]);

  const { data, isLoading, isFetching, isError, error } = useExpensePredictions(params);
  const recalculate = useRecalculateExpensePredictions();

  const predictions = data?.predictions ?? [];
  const totalExpected = predictions
    .filter((p) => p.level === "CATEGORY" || !predictions.some((c) => c.level === "CATEGORY" && c.category.uuid === p.category.uuid))
    .reduce((sum, p) => sum + p.predicted_amount, 0);
  const highConfidenceCount = predictions.filter((p) => p.confidence >= 70).length;
  const nextUp = predictions[0];

  return (
    <div className="space-y-6">
      <div className="bg-slate-900/50 backdrop-blur-sm rounded-xl border border-slate-800/50 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-lg bg-violet-600/20 border border-violet-500/30 flex items-center justify-center">
            <Sparkles className="h-5 w-5 text-violet-400" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-white">Upcoming Expense Predictions</h3>
            <p className="text-sm text-slate-400">
              Based on your purchase patterns · accuracy is measured by replaying your own history
            </p>
            <p className="text-xs text-slate-500 mt-1">Last calculated: {formatComputedAt(data?.computed_at ?? null)}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => recalculate.mutate()}
          disabled={recalculate.isPending}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-violet-600 text-white text-sm font-medium shadow-lg shadow-violet-600/30 hover:bg-violet-500 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <RefreshCw className={`h-4 w-4 ${recalculate.isPending ? "animate-spin" : ""}`} />
          {recalculate.isPending ? "Recalculating…" : "Recalculate"}
        </button>
      </div>

      <PredictionFilters value={filters} onChange={setFilters} />

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatsCardSkeleton />
          <StatsCardSkeleton />
          <StatsCardSkeleton />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <SummaryTile
            label="Predicted purchases"
            value={String(predictions.length)}
            hint={`${highConfidenceCount} with ≥70% accuracy`}
          />
          <SummaryTile label="Expected spend" value={formatCurrency(totalExpected)} hint="each category counted once" />
          <SummaryTile
            label="Next up"
            value={nextUp ? nextUp.subcategory?.name ?? nextUp.category.name : "—"}
            hint={
              nextUp
                ? [
                    formatWindow(nextUp.window_start, nextUp.window_end),
                    nextUp.time_window &&
                      formatTimeWindow(nextUp.predicted_date, nextUp.time_window.start_minute, nextUp.time_window.end_minute),
                    `${Math.round(nextUp.confidence)}% accuracy`,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : undefined
            }
          />
        </div>
      )}

      {isError ? (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-6 text-rose-300 text-sm">
          {(error as Error)?.message || "Failed to load predictions"}
        </div>
      ) : isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-48 bg-slate-900/50 rounded-xl border border-slate-800/50 animate-pulse" />
          ))}
        </div>
      ) : predictions.length === 0 ? (
        <div className="bg-slate-900/50 backdrop-blur-sm rounded-xl border border-slate-800/50 p-10 text-center space-y-2">
          <p className="text-white font-medium">No predictions match these filters</p>
          <p className="text-sm text-slate-400">
            A category or subcategory needs at least 3 purchases on different days before it can be predicted.
          </p>
        </div>
      ) : (
        <div className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 transition-opacity ${isFetching ? "opacity-60" : ""}`}>
          {predictions.map((prediction) => (
            <PredictionCard key={prediction.uuid} prediction={prediction} />
          ))}
        </div>
      )}
    </div>
  );
}

function SummaryTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-slate-900/50 backdrop-blur-sm rounded-xl border border-slate-800/50 p-5">
      <p className="text-sm text-slate-400">{label}</p>
      <p className="text-2xl font-bold text-white mt-1 truncate">{value}</p>
      {hint && <p className="text-xs text-slate-500 mt-1">{hint}</p>}
    </div>
  );
}
