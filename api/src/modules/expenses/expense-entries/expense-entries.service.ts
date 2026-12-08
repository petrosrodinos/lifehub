import { Injectable, NotFoundException, InternalServerErrorException, BadRequestException } from '@nestjs/common';
import { CreateExpenseEntryDto } from './dto/create-expense-entry.dto';
import { UpdateExpenseEntryDto } from './dto/update-expense-entry.dto';
import { PrismaService } from '../../../core/databases/prisma/prisma.service';
import { ExpenseEntryType } from '@/generated/prisma';
import { ExpenseEntriesQueryType } from './schemas/expense-entries-query.schema';
import { AnalyticsQueryType } from './schemas/analytics-query.schema';
import { CategoryAnalyticsQueryType, TransactionTrendQueryType } from './schemas/category-analytics-query.schema';
import { validateExpenseRelations, validateExpenseTags } from '../utils/expense-relations.utils';
import { calculateMonthlyBudgetProgress, getCurrentMonthUtcDateRange } from '../utils/monthly-budget-progress.helper';
import { MonthlyBudgetProgressQueryType } from './schemas/monthly-budget-progress-query.schema';
import { VatLiabilityQueryType } from './schemas/vat-liability-query.schema';
import { buildVatPaymentWhere, buildVatTransactionsClause, getVatPaymentSettings, resolveVatPeriodFields } from '../utils/vat-payment.utils';

const VAT_RATE = 0.24;

function calculateVatAmount(hasVat: boolean, amount: number, vatAmountOverride?: number | null): number | null {
  if (!hasVat) {
    return null;
  }

  if (vatAmountOverride !== undefined && vatAmountOverride !== null) {
    return Math.round(vatAmountOverride * 100) / 100;
  }

  return Math.round(amount * VAT_RATE * 100) / 100;
}

@Injectable()
export class ExpenseEntriesService {
  constructor(private readonly prisma: PrismaService) { }

  async create(user_uuid: string, createExpenseEntryDto: CreateExpenseEntryDto) {
    try {
      await validateExpenseRelations(this.prisma, user_uuid, {
        ...createExpenseEntryDto,
        has_vat: createExpenseEntryDto.has_vat ?? false,
      });

      const { quantity: quantityInput, tag_uuids, ...entryFields } = createExpenseEntryDto;
      const quantity = quantityInput ?? 1;

      if (tag_uuids?.length) {
        await validateExpenseTags(this.prisma, user_uuid, tag_uuids);
      }

      const hasVat = entryFields.has_vat ?? false;

      const vatPeriod = resolveVatPeriodFields(await getVatPaymentSettings(this.prisma, user_uuid), {
        type: entryFields.type,
        category_uuid: entryFields.category_uuid,
        subcategory_uuid: entryFields.subcategory_uuid,
        vat_period_year: entryFields.vat_period_year,
        vat_period_month: entryFields.vat_period_month,
      });

      const entryData = {
        user_uuid,
        type: entryFields.type,
        amount: entryFields.amount,
        has_vat: hasVat,
        vat_amount: calculateVatAmount(hasVat, entryFields.amount, entryFields.vat_amount),
        vat_period_year: vatPeriod.vat_period_year,
        vat_period_month: vatPeriod.vat_period_month,
        description: entryFields.description,
        from_account_uuid: entryFields.from_account_uuid,
        to_account_uuid: entryFields.to_account_uuid,
        category_uuid: entryFields.category_uuid,
        subcategory_uuid: entryFields.subcategory_uuid,
        preset_uuid: entryFields.preset_uuid,
        entry_date: entryFields.entry_date ? new Date(entryFields.entry_date) : new Date(),
        ...(tag_uuids?.length ? { tags: { connect: tag_uuids.map((tagUuid) => ({ uuid: tagUuid })) } } : {}),
      };

      let lastEntry;

      for (let i = 0; i < quantity; i++) {
        lastEntry = await this.prisma.expenseEntry.create({
          data: entryData,
        });

        await this.updateAccountBalances(createExpenseEntryDto);
      }

      if (!lastEntry) {
        throw new InternalServerErrorException('Failed to create expense entry');
      }

      return this.findOne(user_uuid, lastEntry.uuid);
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new InternalServerErrorException('Failed to create expense entry');
    }
  }

  async findAll(user_uuid: string, query: ExpenseEntriesQueryType) {
    try {
      const { page, limit, type, category_uuid, subcategory_uuid, from_account_uuid, to_account_uuid, account_uuids, from_date, to_date, search, tag_uuid, has_vat, vat_period_year, vat_period_month } = query;

      const skip = (page - 1) * limit;

      const where: any = { user_uuid };

      if (type) {
        where.type = type;
      }

      if (has_vat !== undefined) {
        where.has_vat = has_vat;
      }

      if (category_uuid) {
        where.category_uuid = category_uuid;
      }

      if (subcategory_uuid) {
        where.subcategory_uuid = subcategory_uuid;
      }

      const accountUuids = account_uuids ? account_uuids.split(',').filter(Boolean) : [];

      if (accountUuids.length > 0) {
        where.OR = [
          { from_account_uuid: { in: accountUuids } },
          { to_account_uuid: { in: accountUuids } },
        ];
      } else if (from_account_uuid) {
        where.from_account_uuid = from_account_uuid;
      }

      if (to_account_uuid) {
        where.to_account_uuid = to_account_uuid;
      }

      if (from_date || to_date) {
        where.entry_date = {};

        if (from_date) {
          where.entry_date.gte = from_date;
        }

        if (to_date) {
          where.entry_date.lte = to_date;
        }
      }

      if (search) {
        where.description = {
          contains: search,
          mode: 'insensitive',
        };
      }

      if (tag_uuid) {
        where.tags = {
          some: { uuid: tag_uuid },
        };
      }

      const excludeHidden = await this.getExcludeHiddenWhere(user_uuid);
      Object.assign(where, excludeHidden);

      if (has_vat === true && vat_period_year !== undefined && vat_period_month !== undefined) {
        const paymentWhere = buildVatPaymentWhere(await getVatPaymentSettings(this.prisma, user_uuid));

        if (paymentWhere) {
          const clause = buildVatTransactionsClause(paymentWhere, { year: vat_period_year, month: vat_period_month }, where.entry_date);

          delete where.has_vat;
          delete where.entry_date;
          where.AND = [...(Array.isArray(where.AND) ? where.AND : []), clause];
        }
      }

      const [data, total] = await Promise.all([
        this.prisma.expenseEntry.findMany({
          where,
          skip,
          take: limit,
          orderBy: { entry_date: 'desc' },
          include: this.getEntryIncludes(),
        }),
        this.prisma.expenseEntry.count({ where }),
      ]);

      const totalPages = Math.ceil(total / limit);

      return {
        data,
        pagination: {
          total,
          page,
          limit,
          totalPages,
          hasNextPage: page < totalPages,
          hasPreviousPage: page > 1,
        },
      };
    } catch (error) {
      throw new InternalServerErrorException('Failed to fetch expense entries');
    }
  }

  async findOne(user_uuid: string, uuid: string) {
    try {
      const excludeHidden = await this.getExcludeHiddenWhere(user_uuid);
      const where = { uuid, user_uuid, ...excludeHidden };
      const entry = await this.prisma.expenseEntry.findFirst({
        where,
        include: this.getEntryIncludes(),
      });

      if (!entry) {
        throw new NotFoundException('Expense entry not found');
      }

      return entry;
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      throw new InternalServerErrorException('Failed to fetch expense entry');
    }
  }

  async update(user_uuid: string, uuid: string, updateExpenseEntryDto: UpdateExpenseEntryDto) {
    try {
      const existingEntry = await this.findOne(user_uuid, uuid);

      if (Object.keys(updateExpenseEntryDto).length > 0) {
        await validateExpenseRelations(this.prisma, user_uuid, updateExpenseEntryDto);
      }

      const { tag_uuids, entry_date, quantity, ...updateFields } = updateExpenseEntryDto;

      if (tag_uuids?.length) {
        await validateExpenseTags(this.prisma, user_uuid, tag_uuids);
      }

      const vatPeriod = resolveVatPeriodFields(await getVatPaymentSettings(this.prisma, user_uuid), {
        type: updateFields.type ?? existingEntry.type,
        category_uuid: updateFields.category_uuid ?? existingEntry.category_uuid,
        subcategory_uuid: updateFields.subcategory_uuid ?? existingEntry.subcategory_uuid,
        vat_period_year: updateFields.vat_period_year ?? existingEntry.vat_period_year,
        vat_period_month: updateFields.vat_period_month ?? existingEntry.vat_period_month,
      });

      await this.revertAccountBalances(existingEntry);

      const nextHasVat = updateFields.has_vat ?? existingEntry.has_vat;
      const nextAmount = updateFields.amount ?? Number(existingEntry.amount);

      const updatedEntry = await this.prisma.expenseEntry.update({
        where: { uuid },
        data: {
          ...updateFields,
          vat_amount: calculateVatAmount(nextHasVat, nextAmount, updateFields.vat_amount),
          vat_period_year: vatPeriod.vat_period_year,
          vat_period_month: vatPeriod.vat_period_month,
          entry_date: entry_date ? new Date(entry_date) : undefined,
          ...(tag_uuids !== undefined ? { tags: { set: tag_uuids.map((tagUuid) => ({ uuid: tagUuid })) } } : {}),
        },
      });

      await this.updateAccountBalances({
        type: updatedEntry.type,
        amount: Number(updatedEntry.amount),
        from_account_uuid: updatedEntry.from_account_uuid,
        to_account_uuid: updatedEntry.to_account_uuid,
      });

      return this.findOne(user_uuid, uuid);
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof BadRequestException) {
        throw error;
      }
      throw new InternalServerErrorException('Failed to update expense entry');
    }
  }

  async remove(user_uuid: string, uuid: string) {
    try {
      const entry = await this.findOne(user_uuid, uuid);

      await this.revertAccountBalances(entry);

      return await this.prisma.expenseEntry.delete({
        where: { uuid },
      });
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      throw new InternalServerErrorException('Failed to delete expense entry');
    }
  }

  private getEntryIncludes() {
    return {
      from_account: true,
      to_account: true,
      category: true,
      subcategory: true,
      expense_receipt: true,
      tags: true,
    };
  }

  private async updateAccountBalances(data: { type: ExpenseEntryType; amount: number; from_account_uuid: string; to_account_uuid?: string | null }) {
    if (data.type === ExpenseEntryType.EXPENSE) {
      await this.prisma.expenseAccount.update({
        where: { uuid: data.from_account_uuid },
        data: { balance: { decrement: data.amount } },
      });
    } else if (data.type === ExpenseEntryType.INCOME) {
      await this.prisma.expenseAccount.update({
        where: { uuid: data.from_account_uuid },
        data: { balance: { increment: data.amount } },
      });
    } else if (data.type === ExpenseEntryType.TRANSFER && data.to_account_uuid) {
      await this.prisma.expenseAccount.update({
        where: { uuid: data.from_account_uuid },
        data: { balance: { decrement: data.amount } },
      });

      await this.prisma.expenseAccount.update({
        where: { uuid: data.to_account_uuid },
        data: { balance: { increment: data.amount } },
      });
    }
  }

  private async revertAccountBalances(entry: any) {
    const amount = Number(entry.amount);

    if (entry.type === ExpenseEntryType.EXPENSE) {
      await this.prisma.expenseAccount.update({
        where: { uuid: entry.from_account_uuid },
        data: { balance: { increment: amount } },
      });
    } else if (entry.type === ExpenseEntryType.INCOME) {
      await this.prisma.expenseAccount.update({
        where: { uuid: entry.from_account_uuid },
        data: { balance: { decrement: amount } },
      });
    } else if (entry.type === ExpenseEntryType.TRANSFER && entry.to_account_uuid) {
      await this.prisma.expenseAccount.update({
        where: { uuid: entry.from_account_uuid },
        data: { balance: { increment: amount } },
      });

      await this.prisma.expenseAccount.update({
        where: { uuid: entry.to_account_uuid },
        data: { balance: { decrement: amount } },
      });
    }
  }

  async getBalanceTrend(user_uuid: string, query: AnalyticsQueryType) {
    try {
      const accountUuids = query.account_uuids ? query.account_uuids.split(',') : [];
      const excludeHidden = await this.getExcludeHiddenWhere(user_uuid);

      const accountWhere: Record<string, unknown> = { user_uuid };

      if (accountUuids.length > 0) {
        accountWhere.uuid = { in: accountUuids };
      }

      const accountBalances = await this.prisma.expenseAccount.aggregate({
        where: accountWhere,
        _sum: { balance: true },
      });

      const currentTotalBalance = Number(accountBalances._sum.balance || 0);

      const signedAmountForAccountSet = (entry: { type: ExpenseEntryType; amount: unknown; from_account_uuid: string; to_account_uuid: string | null }): number => {
        const amount = Number(entry.amount);

        if (entry.type === ExpenseEntryType.INCOME) {
          return amount;
        }

        if (entry.type === ExpenseEntryType.EXPENSE) {
          return -amount;
        }

        if (accountUuids.length === 0) {
          return 0;
        }

        const fromInSet = accountUuids.includes(entry.from_account_uuid);
        const toInSet = entry.to_account_uuid ? accountUuids.includes(entry.to_account_uuid) : false;

        if (fromInSet && toInSet) {
          return 0;
        }

        if (toInSet) {
          return amount;
        }

        if (fromInSet) {
          return -amount;
        }

        return 0;
      };

      const entryWhere: Record<string, unknown> = {
        user_uuid,
        type: { in: [ExpenseEntryType.INCOME, ExpenseEntryType.EXPENSE, ExpenseEntryType.TRANSFER] },
        ...excludeHidden,
      };

      if (accountUuids.length > 0) {
        entryWhere.OR = [
          { from_account_uuid: { in: accountUuids } },
          { to_account_uuid: { in: accountUuids } },
        ];
      }

      if (query.from_date || query.to_date) {
        const dateFilter: Record<string, Date> = {};

        if (query.from_date) {
          dateFilter.gte = query.from_date;
        }

        if (query.to_date) {
          dateFilter.lte = query.to_date;
        }

        entryWhere.entry_date = dateFilter;
      }

      const entries = await this.prisma.expenseEntry.findMany({
        where: entryWhere,
        orderBy: { entry_date: 'asc' },
        select: {
          entry_date: true,
          amount: true,
          type: true,
          from_account_uuid: true,
          to_account_uuid: true,
        },
      });

      const fromDateEntriesWhere: Record<string, unknown> = {
        user_uuid,
        type: { in: [ExpenseEntryType.INCOME, ExpenseEntryType.EXPENSE, ExpenseEntryType.TRANSFER] },
        ...excludeHidden,
      };

      if (accountUuids.length > 0) {
        fromDateEntriesWhere.OR = [
          { from_account_uuid: { in: accountUuids } },
          { to_account_uuid: { in: accountUuids } },
        ];
      }

      if (query.from_date) {
        fromDateEntriesWhere.entry_date = { gte: query.from_date };
      }

      const entriesFromDateOnward = await this.prisma.expenseEntry.findMany({
        where: fromDateEntriesWhere,
        select: {
          amount: true,
          type: true,
          from_account_uuid: true,
          to_account_uuid: true,
        },
      });

      const netFromDateOnward = entriesFromDateOnward.reduce((sum, entry) => sum + signedAmountForAccountSet(entry), 0);

      const startingBalance = currentTotalBalance - netFromDateOnward;

      const dateMap = new Map<string, number>();

      entries.forEach((entry) => {
        const date = entry.entry_date.toISOString().split('T')[0];

        if (!dateMap.has(date)) {
          dateMap.set(date, 0);
        }

        dateMap.set(date, dateMap.get(date)! + signedAmountForAccountSet(entry));
      });

      const sortedDates = Array.from(dateMap.keys()).sort();
      let runningBalance = startingBalance;

      const data = sortedDates.map((date) => {
        runningBalance += dateMap.get(date)!;
        return {
          date,
          balance: runningBalance,
        };
      });

      return data;
    } catch (error) {
      throw new InternalServerErrorException('Failed to fetch balance trend');
    }
  }

  async getIncomeExpense(user_uuid: string, query: AnalyticsQueryType) {
    try {
      const accountUuids = query.account_uuids ? query.account_uuids.split(',') : [];
      const excludeHidden = await this.getExcludeHiddenWhere(user_uuid);

      const where: any = { user_uuid, ...excludeHidden };

      if (accountUuids.length > 0) {
        where.from_account_uuid = { in: accountUuids };
      }

      if (query.from_date || query.to_date) {
        where.entry_date = {};

        if (query.from_date) {
          where.entry_date.gte = query.from_date;
        }

        if (query.to_date) {
          where.entry_date.lte = query.to_date;
        }
      }

      where.type = { in: [ExpenseEntryType.INCOME, ExpenseEntryType.EXPENSE] };

      const entries = await this.prisma.expenseEntry.findMany({
        where,
        orderBy: { entry_date: 'asc' },
        select: {
          entry_date: true,
          amount: true,
          type: true,
        },
      });

      const dateMap = new Map<string, { income: number; expense: number }>();

      entries.forEach((entry) => {
        const date = entry.entry_date.toISOString().split('T')[0];
        const amount = Number(entry.amount);

        if (!dateMap.has(date)) {
          dateMap.set(date, { income: 0, expense: 0 });
        }

        const current = dateMap.get(date)!;
        if (entry.type === ExpenseEntryType.INCOME) {
          current.income += amount;
        } else if (entry.type === ExpenseEntryType.EXPENSE) {
          current.expense += amount;
        }
      });

      const data = Array.from(dateMap.entries())
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
        .map(([date, values]) => ({
          date,
          income: values.income,
          expense: values.expense,
        }));

      return data;
    } catch (error) {
      throw new InternalServerErrorException('Failed to fetch income and expense data');
    }
  }

  async getMonthlyBudgetProgress(user_uuid: string, query: MonthlyBudgetProgressQueryType) {
    try {
      const { monthStart, monthEndExclusive, monthStartKey, monthEndKey } = getCurrentMonthUtcDateRange(
        query.year,
        query.month,
      );
      const excludeHidden = await this.getExcludeHiddenWhere(user_uuid);

      const incomeEntries = await this.prisma.expenseEntry.findMany({
        where: {
          user_uuid,
          type: ExpenseEntryType.INCOME,
          entry_date: { gte: monthStart, lt: monthEndExclusive },
        },
        orderBy: { entry_date: 'asc' },
        select: { amount: true, entry_date: true },
      });

      const totalIncome = incomeEntries.reduce((sum, entry) => sum + Number(entry.amount), 0);
      const firstIncomeDate = incomeEntries.length > 0 ? incomeEntries[0].entry_date : null;

      let totalExpense = 0;

      if (firstIncomeDate) {
        const expenseEntries = await this.prisma.expenseEntry.findMany({
          where: {
            user_uuid,
            ...excludeHidden,
            type: ExpenseEntryType.EXPENSE,
            entry_date: { gte: firstIncomeDate, lt: monthEndExclusive },
          },
          select: { amount: true },
        });

        totalExpense = expenseEntries.reduce((sum, entry) => sum + Number(entry.amount), 0);
      }

      const allEntries = await this.prisma.expenseEntry.findMany({
        where: {
          user_uuid,
          ...excludeHidden,
          type: { in: [ExpenseEntryType.INCOME, ExpenseEntryType.EXPENSE] },
        },
        select: { amount: true, entry_date: true, type: true },
      });

      const monthTotals = new Map<string, { income: number; expense: number }>();
      allEntries.forEach((entry) => {
        const key = entry.entry_date.toISOString().slice(0, 7);
        const current = monthTotals.get(key) ?? { income: 0, expense: 0 };
        if (entry.type === ExpenseEntryType.INCOME) {
          current.income += Number(entry.amount);
        } else {
          current.expense += Number(entry.amount);
        }
        monthTotals.set(key, current);
      });

      const trackedMonths = monthTotals.size;
      const sums = Array.from(monthTotals.values()).reduce(
        (acc, m) => ({ income: acc.income + m.income, expense: acc.expense + m.expense }),
        { income: 0, expense: 0 },
      );
      const averageIncome = trackedMonths > 0 ? sums.income / trackedMonths : 0;
      const averageExpense = trackedMonths > 0 ? sums.expense / trackedMonths : 0;

      return {
        ...calculateMonthlyBudgetProgress({
          totalIncome,
          totalExpense,
          firstIncomeDate,
          monthStartKey,
          monthEndKey,
        }),
        trackedMonths,
        averageIncome,
        averageExpense,
        averageRemaining: averageIncome - averageExpense,
      };
    } catch (error) {
      throw new InternalServerErrorException('Failed to fetch monthly budget progress');
    }
  }

  async getVatLiability(user_uuid: string, query: VatLiabilityQueryType) {
    try {
      const { monthStart, monthEndExclusive, monthStartKey, monthEndKey } = getCurrentMonthUtcDateRange(
        query.year,
        query.month,
      );

      const paymentWhere = buildVatPaymentWhere(await getVatPaymentSettings(this.prisma, user_uuid));
      const periodYear = Number(monthStartKey.slice(0, 4));
      const periodMonth = Number(monthStartKey.slice(5, 7));

      const [incomeVat, expenseVat, vatPayments] = await Promise.all([
        this.prisma.expenseEntry.aggregate({
          where: {
            user_uuid,
            has_vat: true,
            type: ExpenseEntryType.INCOME,
            entry_date: { gte: monthStart, lt: monthEndExclusive },
          },
          _sum: { vat_amount: true },
        }),
        this.prisma.expenseEntry.aggregate({
          where: {
            user_uuid,
            has_vat: true,
            type: ExpenseEntryType.EXPENSE,
            entry_date: { gte: monthStart, lt: monthEndExclusive },
          },
          _sum: { vat_amount: true },
        }),
        paymentWhere
          ? this.prisma.expenseEntry.aggregate({
            where: {
              user_uuid,
              ...paymentWhere,
              vat_period_year: periodYear,
              vat_period_month: periodMonth,
            },
            _sum: { amount: true },
            _count: { _all: true },
          })
          : null,
      ]);

      const vatCollected = Number(incomeVat._sum.vat_amount || 0);
      const vatPaid = Number(expenseVat._sum.vat_amount || 0);

      return {
        vatCollected,
        vatPaid,
        vatToPay: vatCollected - vatPaid,
        vatPaymentConfigured: paymentWhere !== null,
        vatPaymentsTotal: Number(vatPayments?._sum.amount || 0),
        vatPaymentsCount: vatPayments?._count._all ?? 0,
        monthStart: monthStartKey,
        monthEnd: monthEndKey,
      };
    } catch (error) {
      throw new InternalServerErrorException('Failed to fetch VAT liability');
    }
  }

  async getStats(user_uuid: string, query: AnalyticsQueryType) {
    try {
      const accountUuids = query.account_uuids ? query.account_uuids.split(',') : [];
      const excludeHidden = await this.getExcludeHiddenWhere(user_uuid);

      const accountWhere: Record<string, unknown> = { user_uuid };

      if (accountUuids.length > 0) {
        accountWhere.uuid = { in: accountUuids };
      }

      const accountBalances = await this.prisma.expenseAccount.aggregate({
        where: accountWhere,
        _sum: { balance: true },
      });

      const accountsBalance = Number(accountBalances._sum.balance || 0);

      const entryDateFilter: Record<string, Date> = {};

      if (query.from_date) {
        entryDateFilter.gte = query.from_date;
      }

      if (query.to_date) {
        entryDateFilter.lte = query.to_date;
      }

      const hasDateFilter = Object.keys(entryDateFilter).length > 0;

      const where: any = { user_uuid, ...excludeHidden };

      if (accountUuids.length > 0) {
        where.from_account_uuid = { in: accountUuids };
      }

      if (hasDateFilter) {
        where.entry_date = entryDateFilter;
      }

      if (query.tag_uuid) {
        where.tags = {
          some: { uuid: query.tag_uuid },
        };
      }

      if (query.has_vat !== undefined) {
        where.has_vat = query.has_vat;
      }

      if (query.has_vat === true && query.include_vat_payments) {
        const paymentWhere = buildVatPaymentWhere(await getVatPaymentSettings(this.prisma, user_uuid));

        if (paymentWhere) {
          delete where.has_vat;
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : []),
            { OR: [{ has_vat: true }, paymentWhere] },
          ];
        }
      }

      where.type = { in: [ExpenseEntryType.INCOME, ExpenseEntryType.EXPENSE] };

      const entries = await this.prisma.expenseEntry.findMany({
        where,
        select: {
          amount: true,
          type: true,
        },
      });

      let totalIncome = 0;
      let totalExpense = 0;

      entries.forEach((entry) => {
        const amount = Number(entry.amount);

        if (entry.type === ExpenseEntryType.INCOME) {
          totalIncome += amount;
        } else if (entry.type === ExpenseEntryType.EXPENSE) {
          totalExpense += amount;
        }
      });

      let transfersIn = 0;
      let transfersOut = 0;

      if (accountUuids.length > 0) {
        const transferWhere: any = {
          user_uuid,
          type: ExpenseEntryType.TRANSFER,
          OR: [
            { from_account_uuid: { in: accountUuids } },
            { to_account_uuid: { in: accountUuids } },
          ],
        };

        if (hasDateFilter) {
          transferWhere.entry_date = entryDateFilter;
        }

        if (query.tag_uuid) {
          transferWhere.tags = {
            some: { uuid: query.tag_uuid },
          };
        }

        const transfers = await this.prisma.expenseEntry.findMany({
          where: transferWhere,
          select: {
            amount: true,
            from_account_uuid: true,
            to_account_uuid: true,
          },
        });

        transfers.forEach((transfer) => {
          const amount = Number(transfer.amount);
          const fromInSet = accountUuids.includes(transfer.from_account_uuid);
          const toInSet = transfer.to_account_uuid ? accountUuids.includes(transfer.to_account_uuid) : false;

          if (fromInSet && toInSet) {
            return;
          }

          if (toInSet) {
            transfersIn += amount;
          } else if (fromInSet) {
            transfersOut += amount;
          }
        });
      }

      return {
        totalIncome,
        totalExpense,
        accountsBalance,
        netBalance: totalIncome - totalExpense + transfersIn - transfersOut,
      };
    } catch (error) {
      throw new InternalServerErrorException('Failed to fetch stats');
    }
  }

  async getExpensesBySubcategory(user_uuid: string, query: CategoryAnalyticsQueryType) {
    try {
      const excludeHidden = await this.getExcludeHiddenWhere(user_uuid);
      const where: any = {
        user_uuid,
        type: query.type || ExpenseEntryType.EXPENSE,
        ...excludeHidden,
      };

      if (query.from_date || query.to_date) {
        where.entry_date = {};

        if (query.from_date) {
          where.entry_date.gte = query.from_date;
        }

        if (query.to_date) {
          where.entry_date.lte = query.to_date;
        }
      }

      const entries = await this.prisma.expenseEntry.findMany({
        where,
        include: {
          subcategory: {
            include: {
              category: true,
            },
          },
        },
      });

      if (query.group_by === 'category') {
        const categoryMap = new Map<string, { name: string; icon: string; color: string; total: number; count: number }>();

        entries.forEach((entry) => {
          if (entry.subcategory?.category) {
            const key = entry.subcategory.category.uuid;
            const amount = Number(entry.amount);

            if (!categoryMap.has(key)) {
              categoryMap.set(key, {
                name: entry.subcategory.category.name,
                icon: entry.subcategory.category.icon || '',
                color: entry.subcategory.category.color || '#8b5cf6',
                total: 0,
                count: 0,
              });
            }

            const current = categoryMap.get(key)!;
            current.total += amount;
            current.count += 1;
          }
        });

        const data = Array.from(categoryMap.entries())
          .map(([uuid, values]) => ({
            uuid,
            name: values.name,
            icon: values.icon,
            color: values.color,
            total: values.total,
            count: values.count,
          }))
          .sort((a, b) => b.total - a.total);

        const total = data.reduce((sum, item) => sum + item.total, 0);

        return data.map((item) => ({
          ...item,
          percentage: total > 0 ? (item.total / total) * 100 : 0,
        }));
      } else {
        const subcategoryMap = new Map<string, { name: string; categoryName: string; categoryColor: string; total: number; count: number }>();

        entries.forEach((entry) => {
          if (entry.subcategory) {
            const key = entry.subcategory.uuid;
            const amount = Number(entry.amount);

            if (!subcategoryMap.has(key)) {
              subcategoryMap.set(key, {
                name: entry.subcategory.name,
                categoryName: entry.subcategory.category?.name || '',
                categoryColor: entry.subcategory.category?.color || '#8b5cf6',
                total: 0,
                count: 0,
              });
            }

            const current = subcategoryMap.get(key)!;
            current.total += amount;
            current.count += 1;
          }
        });

        const data = Array.from(subcategoryMap.entries())
          .map(([uuid, values]) => ({
            uuid,
            name: values.name,
            categoryName: values.categoryName,
            color: values.categoryColor,
            total: values.total,
            count: values.count,
          }))
          .sort((a, b) => b.total - a.total);

        const total = data.reduce((sum, item) => sum + item.total, 0);

        return data.map((item) => ({
          ...item,
          percentage: total > 0 ? (item.total / total) * 100 : 0,
        }));
      }
    } catch (error) {
      throw new InternalServerErrorException('Failed to fetch by subcategory');
    }
  }

  async getTransactionTrend(user_uuid: string, query: TransactionTrendQueryType) {
    try {
      const excludeHidden = await this.getExcludeHiddenWhere(user_uuid);
      const where: any = {
        user_uuid,
        type: query.type,
        ...excludeHidden,
      };

      if (query.category_uuid) {
        where.category_uuid = query.category_uuid;
      }

      if (query.subcategory_uuid) {
        where.subcategory_uuid = query.subcategory_uuid;
      }

      if (query.from_date || query.to_date) {
        where.entry_date = {};

        if (query.from_date) {
          where.entry_date.gte = query.from_date;
        }

        if (query.to_date) {
          where.entry_date.lte = query.to_date;
        }
      }

      const entries = await this.prisma.expenseEntry.findMany({
        where,
        orderBy: { entry_date: 'asc' },
        select: {
          entry_date: true,
          amount: true,
        },
      });

      const dateMap = new Map<string, number>();

      entries.forEach((entry) => {
        const date = entry.entry_date.toISOString().split('T')[0];
        const amount = Number(entry.amount);

        if (!dateMap.has(date)) {
          dateMap.set(date, 0);
        }

        dateMap.set(date, dateMap.get(date)! + amount);
      });

      return Array.from(dateMap.entries())
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
        .map(([date, total]) => ({
          date,
          total,
        }));
    } catch (error) {
      throw new InternalServerErrorException('Failed to fetch transaction trend');
    }
  }

  private async getExcludeHiddenWhere(user_uuid: string): Promise<Record<string, unknown>> {
    const [hiddenCategories, hiddenSubcategories] = await Promise.all([
      this.prisma.hiddenCategory.findMany({ where: { user_uuid }, select: { category_uuid: true } }),
      this.prisma.hiddenSubcategory.findMany({ where: { user_uuid }, select: { subcategory_uuid: true } }),
    ]);
    const hiddenCategoryUuids = hiddenCategories.map((h) => h.category_uuid);
    const hiddenSubcategoryUuids = hiddenSubcategories.map((h) => h.subcategory_uuid);
    const and: Record<string, unknown>[] = [];
    if (hiddenCategoryUuids.length > 0) {
      and.push({
        OR: [
          { category_uuid: null },
          { category_uuid: { notIn: hiddenCategoryUuids } },
        ],
      });
    }
    if (hiddenSubcategoryUuids.length > 0) {
      and.push({
        OR: [
          { subcategory_uuid: null },
          { subcategory_uuid: { notIn: hiddenSubcategoryUuids } },
        ],
      });
    }
    return and.length > 0 ? { AND: and } : {};
  }


}
