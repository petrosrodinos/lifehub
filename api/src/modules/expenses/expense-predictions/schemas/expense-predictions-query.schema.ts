import { z } from 'zod';

const optionalDate = z
  .string()
  .optional()
  .transform((val) => (val && val.length > 0 ? new Date(val) : undefined));

const optionalNumber = z
  .string()
  .optional()
  .transform((val) => (val !== undefined && val.length > 0 ? Number(val) : undefined))
  .refine((val) => val === undefined || Number.isFinite(val), { message: 'Must be a number' });

export const ExpensePredictionsQuerySchema = z
  .object({
    category_uuid: z.string().uuid().optional(),
    subcategory_uuid: z.string().uuid().optional(),
    from_date: optionalDate,
    to_date: optionalDate,
    min_amount: optionalNumber,
    max_amount: optionalNumber,
    min_confidence: optionalNumber,
    max_confidence: optionalNumber,
  })
  .refine((q) => !q.from_date || !q.to_date || q.from_date <= q.to_date, {
    message: 'from_date must be before to_date',
    path: ['from_date'],
  })
  .refine((q) => q.min_amount === undefined || q.max_amount === undefined || q.min_amount <= q.max_amount, {
    message: 'min_amount must be less than or equal to max_amount',
    path: ['min_amount'],
  })
  .refine(
    (q) => q.min_confidence === undefined || q.max_confidence === undefined || q.min_confidence <= q.max_confidence,
    { message: 'min_confidence must be less than or equal to max_confidence', path: ['min_confidence'] },
  );

export type ExpensePredictionsQueryType = z.infer<typeof ExpensePredictionsQuerySchema>;
