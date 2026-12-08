import { isAxiosError } from 'axios'
import axiosInstance from '../../../../config/api/axios'
import { ApiRoutes } from '../../../../config/api/routes'
import type {
  ExpensePredictionsQueryParams,
  ExpensePredictionsResponse,
  RecalculatePredictionsResponse,
} from '../interfaces/expense-predictions.interfaces'

const errorMessage = (error: unknown): string | undefined =>
  isAxiosError(error) ? error.response?.data?.message : undefined

export const getExpensePredictions = async (
  params: ExpensePredictionsQueryParams,
): Promise<ExpensePredictionsResponse> => {
  try {
    const response = await axiosInstance.get(ApiRoutes.expenses.predictions.list, { params })
    return response.data
  } catch (error) {
    throw new Error(errorMessage(error) || 'Failed to fetch expense predictions')
  }
}

export const recalculateExpensePredictions = async (): Promise<RecalculatePredictionsResponse> => {
  try {
    const response = await axiosInstance.post(ApiRoutes.expenses.predictions.recalculate)
    return response.data
  } catch (error) {
    throw new Error(errorMessage(error) || 'Failed to recalculate predictions')
  }
}
