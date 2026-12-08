import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import type { ExpensePredictionsQueryParams } from '../interfaces/expense-predictions.interfaces'
import { getExpensePredictions, recalculateExpensePredictions } from '../services/expense-predictions'

const QUERY_KEYS = {
  all: ['expense-predictions'] as const,
  list: (params: ExpensePredictionsQueryParams) => ['expense-predictions', params] as const,
}

export function useExpensePredictions(params: ExpensePredictionsQueryParams) {
  return useQuery({
    queryKey: QUERY_KEYS.list(params),
    queryFn: () => getExpensePredictions(params),
    placeholderData: keepPreviousData,
  })
}

export function useRecalculateExpensePredictions() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: recalculateExpensePredictions,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.all })
      toast.success(
        data.count === 1 ? '1 prediction calculated' : `${data.count} predictions calculated`,
        { duration: 2000 },
      )
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to recalculate predictions', { duration: 3000 })
    },
  })
}
