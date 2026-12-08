import { useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useExpenseCategories } from "../../../../../features/expenses/expense-categories/hooks/use-expense-categories";
import { useExpenseSubcategories } from "../../../../../features/expenses/expense-subcategories/hooks/use-expense-subcategories";
import { RangeSlider } from "./RangeSlider";
import { DEFAULT_PREDICTION_FILTERS, type PredictionFiltersState } from "./prediction-filters";

type PredictionFiltersProps = {
  value: PredictionFiltersState;
  onChange: (value: PredictionFiltersState) => void;
};

const inputClasses =
  "w-full px-4 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-violet-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

export function PredictionFilters({ value, onChange }: PredictionFiltersProps) {
  const { data: categories = [] } = useExpenseCategories();
  const { data: subcategories = [] } = useExpenseSubcategories();
  const filteredSubcategories = value.categoryUuid
    ? subcategories.filter((sub) => sub.category_uuid === value.categoryUuid)
    : [];

  const set = <K extends keyof PredictionFiltersState>(key: K, v: PredictionFiltersState[K]) =>
    onChange({ ...value, [key]: v });

  const [isOpen, setIsOpen] = useState(false);

  const activeCount = [
    value.categoryUuid,
    value.subcategoryUuid,
    value.fromDate || value.toDate,
    value.minAmount || value.maxAmount,
    value.confidence[0] > 0 || value.confidence[1] < 100,
  ].filter(Boolean).length;

  return (
    <div className="bg-slate-900/50 backdrop-blur-sm rounded-xl border border-slate-800/50">
      <div className="flex items-center justify-between gap-3 p-4 sm:px-6">
        <button
          type="button"
          onClick={() => setIsOpen((open) => !open)}
          aria-expanded={isOpen}
          className="flex items-center gap-2 text-white hover:text-violet-300 transition-colors"
        >
          <SlidersHorizontal className="h-4 w-4 text-violet-400" />
          <span className="text-lg font-semibold">Filters</span>
          {activeCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-violet-600 text-xs font-semibold text-white">
              {activeCount}
            </span>
          )}
          <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
        </button>
        {activeCount > 0 && (
          <button
            type="button"
            onClick={() => onChange(DEFAULT_PREDICTION_FILTERS)}
            className="text-sm text-violet-400 hover:text-violet-300 transition-colors"
          >
            Clear filters
          </button>
        )}
      </div>

      {isOpen && (
        <div className="px-4 sm:px-6 pb-6 pt-5 space-y-6 border-t border-slate-800/50">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">Category (Optional)</label>
              <select
                value={value.categoryUuid}
                onChange={(e) => onChange({ ...value, categoryUuid: e.target.value, subcategoryUuid: "" })}
                className={inputClasses}
              >
                <option value="">All categories</option>
                {categories.map((category) => (
                  <option key={category.uuid} value={category.uuid}>
                    {category.icon} {category.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">Subcategory (Optional)</label>
              <select
                value={value.subcategoryUuid}
                onChange={(e) => set("subcategoryUuid", e.target.value)}
                disabled={!value.categoryUuid}
                className={inputClasses}
              >
                <option value="">All subcategories</option>
                {filteredSubcategories.map((sub) => (
                  <option key={sub.uuid} value={sub.uuid}>
                    {sub.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">Expected From (Optional)</label>
              <input
                type="date"
                value={value.fromDate}
                onChange={(e) => set("fromDate", e.target.value)}
                className={inputClasses}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">Expected To (Optional)</label>
              <input
                type="date"
                value={value.toDate}
                min={value.fromDate || undefined}
                onChange={(e) => set("toDate", e.target.value)}
                className={inputClasses}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">Min Amount € (Optional)</label>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                placeholder="0.00"
                value={value.minAmount}
                onChange={(e) => set("minAmount", e.target.value)}
                className={inputClasses}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">Max Amount € (Optional)</label>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                placeholder="No limit"
                value={value.maxAmount}
                onChange={(e) => set("maxAmount", e.target.value)}
                className={inputClasses}
              />
            </div>
          </div>

          <div className="space-y-3">
            <label className="block text-sm font-medium text-slate-300">
              Accuracy{" "}
              <span className="text-slate-500 font-normal">
                ({value.confidence[0]}% – {value.confidence[1]}%)
              </span>
            </label>
            <RangeSlider
              min={0}
              max={100}
              step={5}
              value={value.confidence}
              onChange={(v) => set("confidence", v)}
              formatValue={(v) => `${v}%`}
            />
          </div>
        </div>
      )}
    </div>
  );
}
