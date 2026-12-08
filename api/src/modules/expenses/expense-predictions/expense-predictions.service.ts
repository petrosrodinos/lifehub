import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/core/databases/prisma/prisma.service';
import { ExpenseEntryType, ExpensePredictionLevel, Prisma } from '@/generated/prisma';
import { ExpensePredictionsQueryType } from './schemas/expense-predictions-query.schema';
import {
  DAY_MS,
  PREDICTION_CONFIG,
  PredictionResult,
  TimePredictionResult,
  fromUtcDay,
  minuteOfDayUtc,
  predictNext,
  predictTimeWindow,
  toPurchaseEvents,
  toUtcDay,
} from './utils/prediction-engine';

/** Predictions older than this are recomputed on read (safety net if the cron missed a run). */
const STALE_AFTER_MS = 26 * 60 * 60 * 1000;

@Injectable()
export class ExpensePredictionsService {
  private readonly logger = new Logger(ExpensePredictionsService.name);
  private readonly inProgress = new Set<string>();

  constructor(private readonly prisma: PrismaService) { }

  async findAll(user_uuid: string, query: ExpensePredictionsQueryType) {
    const latest = await this.prisma.expensePrediction.findFirst({
      where: { user_uuid },
      orderBy: { computed_at: 'desc' },
      select: { computed_at: true },
    });

    let computedAt = latest?.computed_at ?? null;
    if (!computedAt || Date.now() - computedAt.getTime() > STALE_AFTER_MS) {
      if (!this.inProgress.has(user_uuid)) {
        computedAt = (await this.recalculateForUser(user_uuid)).computed_at;
      }
    }

    const todayStart = fromUtcDay(toUtcDay(new Date()));
    const where: Prisma.ExpensePredictionWhereInput = {
      user_uuid,
      window_end: { gte: todayStart },
    };

    if (query.category_uuid) where.category_uuid = query.category_uuid;
    if (query.subcategory_uuid) where.subcategory_uuid = query.subcategory_uuid;

    // Date range: keep predictions whose window overlaps [from_date, to_date].
    const and: Prisma.ExpensePredictionWhereInput[] = [];
    if (query.from_date) and.push({ window_end: { gte: fromUtcDay(toUtcDay(query.from_date)) } });
    if (query.to_date) and.push({ window_start: { lt: new Date(fromUtcDay(toUtcDay(query.to_date)).getTime() + DAY_MS) } });
    if (and.length) where.AND = and;

    if (query.min_amount !== undefined || query.max_amount !== undefined) {
      where.predicted_amount = {
        ...(query.min_amount !== undefined && { gte: query.min_amount }),
        ...(query.max_amount !== undefined && { lte: query.max_amount }),
      };
    }
    if (query.min_confidence !== undefined || query.max_confidence !== undefined) {
      where.confidence = {
        ...(query.min_confidence !== undefined && { gte: query.min_confidence }),
        ...(query.max_confidence !== undefined && { lte: query.max_confidence }),
      };
    }

    const predictions = await this.prisma.expensePrediction.findMany({
      where,
      orderBy: [{ predicted_date: 'asc' }, { confidence: 'desc' }],
      include: {
        category: { select: { uuid: true, name: true, icon: true, color: true } },
        subcategory: { select: { uuid: true, name: true } },
      },
    });

    return {
      computed_at: computedAt,
      predictions: predictions.map((p) => ({
        uuid: p.uuid,
        level: p.level,
        category: p.category,
        subcategory: p.subcategory,
        predicted_date: p.predicted_date,
        window_start: p.window_start,
        window_end: p.window_end,
        predicted_amount: Number(p.predicted_amount),
        amount_min: Number(p.amount_min),
        amount_max: Number(p.amount_max),
        confidence: Number(p.confidence),
        occurrences: p.occurrences,
        avg_interval_days: Number(p.avg_interval_days),
        last_occurrence_at: p.last_occurrence_at,
        time_window:
          p.time_start_minute !== null && p.time_end_minute !== null
            ? {
                start_minute: p.time_start_minute,
                end_minute: p.time_end_minute,
                confidence: Number(p.time_confidence),
              }
            : null,
      })),
    };
  }

  async recalculate(user_uuid: string) {
    if (this.inProgress.has(user_uuid)) {
      throw new ConflictException('Predictions are already being recalculated');
    }
    return this.recalculateForUser(user_uuid);
  }

  async recalculateForUser(user_uuid: string): Promise<{ computed_at: Date; count: number }> {
    this.inProgress.add(user_uuid);
    try {
      const now = new Date();
      const todayDay = toUtcDay(now);
      const since = fromUtcDay(todayDay - PREDICTION_CONFIG.lookbackDays);

      const entries = await this.prisma.expenseEntry.findMany({
        where: {
          user_uuid,
          type: ExpenseEntryType.EXPENSE,
          category_uuid: { not: null },
          entry_date: { gte: since, lte: now },
        },
        select: { category_uuid: true, subcategory_uuid: true, amount: true, entry_date: true },
        orderBy: { entry_date: 'asc' },
      });

      const byCategory = new Map<string, { date: Date; amount: number }[]>();
      const bySubcategory = new Map<string, { category_uuid: string; items: { date: Date; amount: number }[] }>();

      for (const entry of entries) {
        const item = { date: entry.entry_date, amount: Number(entry.amount) };
        const categoryUuid = entry.category_uuid as string;

        const categoryItems = byCategory.get(categoryUuid) ?? [];
        categoryItems.push(item);
        byCategory.set(categoryUuid, categoryItems);

        if (entry.subcategory_uuid) {
          const group = bySubcategory.get(entry.subcategory_uuid) ?? { category_uuid: categoryUuid, items: [] };
          group.items.push(item);
          bySubcategory.set(entry.subcategory_uuid, group);
        }
      }

      const rows: Prisma.ExpensePredictionCreateManyInput[] = [];
      const toRow = (
        result: PredictionResult,
        time: TimePredictionResult | null,
        level: ExpensePredictionLevel,
        category_uuid: string,
        subcategory_uuid: string | null,
      ): Prisma.ExpensePredictionCreateManyInput => ({
        user_uuid,
        level,
        category_uuid,
        subcategory_uuid,
        predicted_date: fromUtcDay(result.predictedDay),
        window_start: fromUtcDay(result.windowStartDay),
        window_end: fromUtcDay(result.windowEndDay),
        predicted_amount: result.predictedAmount,
        amount_min: result.amountMin,
        amount_max: result.amountMax,
        confidence: result.confidence,
        occurrences: result.occurrences,
        avg_interval_days: result.avgIntervalDays,
        last_occurrence_at: fromUtcDay(result.lastOccurrenceDay),
        time_start_minute: time?.startMinute ?? null,
        time_end_minute: time?.endMinute ?? null,
        time_confidence: time?.confidence ?? null,
        computed_at: now,
      });

      // Entries are ordered by date, so each group's items are chronological.
      const predictTime = (items: { date: Date }[]) => predictTimeWindow(items.map((item) => minuteOfDayUtc(item.date)));

      for (const [categoryUuid, items] of byCategory) {
        const result = predictNext(toPurchaseEvents(items), todayDay);
        if (result) rows.push(toRow(result, predictTime(items), ExpensePredictionLevel.CATEGORY, categoryUuid, null));
      }
      for (const [subcategoryUuid, group] of bySubcategory) {
        const result = predictNext(toPurchaseEvents(group.items), todayDay);
        if (result) {
          rows.push(
            toRow(result, predictTime(group.items), ExpensePredictionLevel.SUBCATEGORY, group.category_uuid, subcategoryUuid),
          );
        }
      }

      await this.prisma.$transaction([
        this.prisma.expensePrediction.deleteMany({ where: { user_uuid } }),
        this.prisma.expensePrediction.createMany({ data: rows }),
      ]);

      return { computed_at: now, count: rows.length };
    } finally {
      this.inProgress.delete(user_uuid);
    }
  }

  /** Recomputes predictions for every user that has expense history. */
  async recalculateAll() {
    const users = await this.prisma.expenseEntry.findMany({
      where: { type: ExpenseEntryType.EXPENSE },
      distinct: ['user_uuid'],
      select: { user_uuid: true },
    });

    let succeeded = 0;
    for (const { user_uuid } of users) {
      if (this.inProgress.has(user_uuid)) continue;
      try {
        await this.recalculateForUser(user_uuid);
        succeeded++;
      } catch (error) {
        this.logger.error(`Failed to recalculate predictions for user ${user_uuid}`, error as Error);
      }
    }
    this.logger.log(`Expense predictions recalculated for ${succeeded}/${users.length} users`);
  }
}
