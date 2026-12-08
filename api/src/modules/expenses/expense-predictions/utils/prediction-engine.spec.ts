import {
  PurchaseEvent,
  backtestHitRate,
  findTimeWindow,
  forecastWindow,
  isMinuteInWindow,
  predictNext,
  predictTimeWindow,
  toPurchaseEvents,
  toUtcDay,
} from './prediction-engine';

const series = (startDay: number, intervals: number[], amount = 10): PurchaseEvent[] => {
  const events: PurchaseEvent[] = [{ day: startDay, amount }];
  for (const interval of intervals) events.push({ day: events[events.length - 1].day + interval, amount });
  return events;
};

describe('prediction-engine', () => {
  it('merges same-day entries into one event', () => {
    const d = new Date('2026-01-05T09:00:00Z');
    const events = toPurchaseEvents([
      { date: d, amount: 5 },
      { date: new Date('2026-01-05T18:00:00Z'), amount: -7 },
      { date: new Date('2026-01-08T10:00:00Z'), amount: 3 },
    ]);
    expect(events).toEqual([
      { day: toUtcDay(d), amount: 12 },
      { day: toUtcDay(d) + 3, amount: 3 },
    ]);
  });

  it('returns null with fewer than 3 events', () => {
    expect(predictNext(series(1000, [7]), 1010)).toBeNull();
  });

  it('predicts a perfectly regular monthly pattern with high confidence', () => {
    const events = series(1000, Array(11).fill(30), 50);
    const last = events[events.length - 1].day;
    const result = predictNext(events, last + 5)!;
    expect(result.predictedDay).toBe(last + 30);
    expect(result.windowStartDay).toBeLessThanOrEqual(last + 30);
    expect(result.windowEndDay).toBeGreaterThanOrEqual(last + 30);
    expect(result.predictedAmount).toBe(50);
    expect(result.confidence).toBeGreaterThan(80);
  });

  it('gives chaotic patterns low confidence', () => {
    const events = series(1000, [2, 40, 5, 60, 1, 25, 90, 3, 14, 70]);
    const last = events[events.length - 1].day;
    const result = predictNext(events, last + 1)!;
    expect(result.confidence).toBeLessThan(40);
  });

  it('backtest counts hits inside the forecast window', () => {
    const { hits, tests } = backtestHitRate(series(0, Array(8).fill(7)));
    expect(tests).toBe(6);
    expect(hits).toBe(6);
  });

  it('rolls an overdue prediction forward and penalises confidence', () => {
    const events = series(1000, Array(9).fill(10));
    const last = events[events.length - 1].day;
    const onTime = predictNext(events, last + 1)!;
    const overdue = predictNext(events, last + 25)!;
    expect(overdue.windowEndDay).toBeGreaterThanOrEqual(last + 25);
    expect(overdue.windowStartDay).toBeGreaterThanOrEqual(last + 25);
    expect(overdue.confidence).toBeLessThan(onTime.confidence);
  });

  it('drops patterns abandoned for too many cycles', () => {
    const events = series(1000, Array(9).fill(10));
    const last = events[events.length - 1].day;
    expect(predictNext(events, last + 200)).toBeNull();
  });

  it('never produces a window that starts in the past', () => {
    const events = series(1000, [30, 30, 30, 30]);
    const last = events[events.length - 1].day;
    const today = last + 29;
    const result = predictNext(events, today)!;
    expect(result.windowStartDay).toBeGreaterThanOrEqual(today);
    expect(result.predictedDay).toBeGreaterThanOrEqual(result.windowStartDay);
    expect(forecastWindow(events)!.medianInterval).toBe(30);
  });

  describe('time window', () => {
    const at = (h: number, m = 0) => h * 60 + m;

    it('returns null with fewer than 3 purchases', () => {
      expect(predictTimeWindow([at(18), at(19)])).toBeNull();
    });

    it('finds a tight evening window with high confidence', () => {
      const times = [at(18, 10), at(18, 40), at(19), at(18, 20), at(18, 55), at(18, 30), at(19, 5), at(18, 45)];
      const result = predictTimeWindow(times)!;
      const covered = times.filter((t) => isMinuteInWindow(t, result)).length;
      expect(covered / times.length).toBeGreaterThanOrEqual(0.7);
      expect(result.endMinute - result.startMinute).toBeLessThanOrEqual(at(2));
      expect(result.confidence).toBeGreaterThan(70);
    });

    it('handles habits that cross midnight', () => {
      const window = findTimeWindow([at(23, 30), at(0, 10), at(23, 50), at(0, 20), at(23, 40)])!;
      expect(window.startMinute).toBeGreaterThan(window.endMinute);
      expect(isMinuteInWindow(at(23, 55), window)).toBe(true);
      expect(isMinuteInWindow(at(0, 5), window)).toBe(true);
      expect(isMinuteInWindow(at(12), window)).toBe(false);
    });

    it('returns null when purchases happen at any time of day', () => {
      expect(findTimeWindow([at(1), at(5), at(9), at(13), at(17), at(21)])).toBeNull();
    });

    it('enforces a minimum window width', () => {
      const window = findTimeWindow([at(12), at(12), at(12)])!;
      expect(window.endMinute - window.startMinute).toBeGreaterThanOrEqual(60);
    });
  });
});
