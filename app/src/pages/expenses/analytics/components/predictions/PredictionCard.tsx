import { CalendarClock, Clock, History } from "lucide-react";
import type { ExpensePrediction } from "../../../../../features/expenses/expense-predictions/interfaces/expense-predictions.interfaces";
import { formatCurrency } from "../../../../../utils/format-currency.utils";
import {
  confidenceTone,
  formatInterval,
  formatPredictionDate,
  formatRelativeDay,
  formatTimeWindow,
  formatWindow,
} from "./prediction.utils";

export function PredictionCard({ prediction }: { prediction: ExpensePrediction }) {
  const tone = confidenceTone(prediction.confidence);
  const color = prediction.category.color || "#8b5cf6";
  const showAmountRange = prediction.amount_min !== prediction.amount_max;
  const timeWindow = prediction.time_window;

  return (
    <div className="bg-slate-900/50 backdrop-blur-sm rounded-xl border border-slate-800/50 p-5 space-y-4 hover:border-slate-700 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="h-10 w-10 shrink-0 rounded-lg flex items-center justify-center text-lg"
            style={{ backgroundColor: `${color}26`, border: `1px solid ${color}55` }}
          >
            {prediction.category.icon || "💸"}
          </div>
          <div className="min-w-0">
            <p className="text-white font-semibold truncate">
              {prediction.subcategory ? prediction.subcategory.name : prediction.category.name}
            </p>
            <p className="text-xs text-slate-400 truncate">
              {prediction.subcategory ? prediction.category.name : "Whole category"}
            </p>
          </div>
        </div>
        <div className={`shrink-0 px-2.5 py-1 rounded-lg border text-xs font-semibold ${tone.badge} ${tone.text}`}>
          {Math.round(prediction.confidence)}% accuracy
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-xs text-slate-500 mb-1 flex items-center gap-1">
            <CalendarClock className="h-3.5 w-3.5" /> Expected
          </p>
          <p className="text-sm text-white font-medium">{formatWindow(prediction.window_start, prediction.window_end)}</p>
          <p className="text-xs text-violet-400">{formatRelativeDay(prediction.predicted_date)}</p>
          <p className="text-xs text-slate-300 mt-1.5 flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-slate-500" />
            {timeWindow ? (
              <>
                {formatTimeWindow(prediction.predicted_date, timeWindow.start_minute, timeWindow.end_minute)}
                <span className={`${confidenceTone(timeWindow.confidence).text} font-medium`}>
                  · {Math.round(timeWindow.confidence)}%
                </span>
              </>
            ) : (
              <span className="text-slate-500">Any time of day</span>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500 mb-1">Likely amount</p>
          <p className="text-sm text-white font-mono font-semibold">{formatCurrency(prediction.predicted_amount)}</p>
          {showAmountRange && (
            <p className="text-xs text-slate-400 font-mono">
              {formatCurrency(prediction.amount_min)} – {formatCurrency(prediction.amount_max)}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
          <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${Math.max(prediction.confidence, 2)}%` }} />
        </div>
        <p className="text-xs text-slate-500 flex items-center gap-1">
          <History className="h-3.5 w-3.5 shrink-0" />
          {prediction.occurrences} purchases · {formatInterval(prediction.avg_interval_days)} · last on{" "}
          {formatPredictionDate(prediction.last_occurrence_at)}
        </p>
      </div>
    </div>
  );
}
