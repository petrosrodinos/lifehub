export type PredictionFiltersState = {
  categoryUuid: string;
  subcategoryUuid: string;
  fromDate: string;
  toDate: string;
  minAmount: string;
  maxAmount: string;
  confidence: [number, number];
};

export const DEFAULT_PREDICTION_FILTERS: PredictionFiltersState = {
  categoryUuid: "",
  subcategoryUuid: "",
  fromDate: "",
  toDate: "",
  minAmount: "",
  maxAmount: "",
  confidence: [0, 100],
};
