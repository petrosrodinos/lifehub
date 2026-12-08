import { Fragment } from "react";
import type { BreakdownData } from "../../../../../features/expenses/expense-entries/interfaces/expense-entries.interfaces";
import { formatCurrency } from "../../../../../utils/format-currency.utils";

type BreakdownTableProps = {
  data: BreakdownData[];
  groupBy: "category" | "subcategory";
};

export function BreakdownTable({ data, groupBy }: BreakdownTableProps) {
  if (data.length === 0) {
    return null;
  }

  const total = data.reduce((sum, item) => sum + item.total, 0);
  const totalTransactions = data.reduce((sum, item) => sum + item.count, 0);

  const groups =
    groupBy === "subcategory"
      ? Array.from(
          data
            .reduce((map, item) => {
              const key = item.categoryName || "Uncategorized";
              const group = map.get(key) ?? { name: key, total: 0, count: 0, percentage: 0, items: [] as BreakdownData[] };
              group.total += item.total;
              group.count += item.count;
              group.percentage += item.percentage;
              group.items.push(item);
              map.set(key, group);
              return map;
            }, new Map<string, { name: string; total: number; count: number; percentage: number; items: BreakdownData[] }>())
            .values(),
        ).sort((a, b) => b.total - a.total)
      : [];

  return (
    <div className="bg-slate-900/50 backdrop-blur-sm rounded-xl border border-slate-800/50 p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-white">
          Detailed Breakdown by {groupBy === "category" ? "Category" : "Subcategory"}
        </h3>
        <div className="text-sm text-slate-400">
          {totalTransactions} transactions
        </div>
      </div>
      
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-800">
              <th className="text-left py-3 px-2 text-sm font-medium text-slate-400">
                {groupBy === "category" ? "Category" : "Subcategory"}
              </th>
              <th className="text-right py-3 px-2 text-sm font-medium text-slate-400">Amount</th>
              <th className="text-right py-3 px-2 text-sm font-medium text-slate-400">Count</th>
              <th className="text-right py-3 px-2 text-sm font-medium text-slate-400">%</th>
              <th className="text-right py-3 px-2 text-sm font-medium text-slate-400">Avg</th>
            </tr>
          </thead>
          <tbody>
            {groupBy === "subcategory" && groups.map((group) => (
              <Fragment key={group.name}>
                <tr className="border-b border-slate-800 bg-slate-800/40">
                  <td className="py-3 px-2 text-sm font-semibold text-white">{group.name}</td>
                  <td className="py-3 px-2 text-sm font-semibold text-white text-right font-mono">
                    {formatCurrency(group.total)}
                  </td>
                  <td className="py-3 px-2 text-sm font-semibold text-slate-300 text-right">{group.count}</td>
                  <td className="py-3 px-2 text-sm font-semibold text-slate-300 text-right">
                    {group.percentage.toFixed(1)}%
                  </td>
                  <td className="py-3 px-2 text-sm font-semibold text-slate-300 text-right font-mono">
                    {formatCurrency(group.total / group.count)}
                  </td>
                </tr>
                {group.items.map((item) => (
                  <tr key={item.uuid} className="border-b border-slate-800/50 hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 pl-8 pr-2 text-sm text-white">
                      {item.icon && <span className="mr-2">{item.icon}</span>}
                      {item.name}
                    </td>
                    <td className="py-3 px-2 text-sm text-white text-right font-mono">{formatCurrency(item.total)}</td>
                    <td className="py-3 px-2 text-sm text-slate-400 text-right">{item.count}</td>
                    <td className="py-3 px-2 text-sm text-slate-400 text-right">{item.percentage.toFixed(1)}%</td>
                    <td className="py-3 px-2 text-sm text-slate-400 text-right font-mono">
                      {formatCurrency(item.total / item.count)}
                    </td>
                  </tr>
                ))}
              </Fragment>
            ))}
            {groupBy === "category" && data.map((item) => (
              <tr key={item.uuid} className="border-b border-slate-800/50 hover:bg-slate-800/30 transition-colors">
                <td className="py-3 px-2 text-sm text-white font-medium">
                  {item.icon && <span className="mr-2">{item.icon}</span>}
                  {item.name}
                </td>
                <td className="py-3 px-2 text-sm text-white text-right font-mono">
                  {formatCurrency(item.total)}
                </td>
                <td className="py-3 px-2 text-sm text-slate-400 text-right">{item.count}</td>
                <td className="py-3 px-2 text-sm text-slate-400 text-right">
                  {item.percentage.toFixed(1)}%
                </td>
                <td className="py-3 px-2 text-sm text-slate-400 text-right font-mono">
                  {formatCurrency(item.total / item.count)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-700">
              <td className="py-3 px-2 text-sm font-semibold text-white">
                Total
              </td>
              <td className="py-3 px-2 text-sm font-semibold text-white text-right font-mono">
                {formatCurrency(total)}
              </td>
              <td className="py-3 px-2 text-sm font-semibold text-white text-right">{totalTransactions}</td>
              <td className="py-3 px-2 text-sm font-semibold text-white text-right">100%</td>
              <td className="py-3 px-2 text-sm font-semibold text-white text-right font-mono">
                {formatCurrency(total / totalTransactions)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
