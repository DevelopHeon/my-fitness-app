import { Dashboard, DashboardDailyVolume } from "@/lib/dashboard-api";

export type DashboardPeriod = 7 | 30;

export const dashboardPeriods: DashboardPeriod[] = [7, 30];

export type DashboardPeriodRange = {
  startDate: string;
  endDate: string;
  dayCount: DashboardPeriod;
};

export type DashboardPeriodSummary = {
  workoutCount: number;
  volume: number;
  previousVolume: number;
  volumeChange: number;
  volumeChangePercentage: number | null;
};

const DAY_MS = 86_400_000;

// The API's generatedDate is the only period anchor; a local Date would shift it across time zones.
export function periodRange(
  generatedDate: string,
  period: DashboardPeriod,
): DashboardPeriodRange {
  return {
    startDate: shiftDate(generatedDate, -(period - 1)),
    endDate: generatedDate,
    dayCount: period,
  };
}

export function selectPeriodSeries(
  series: DashboardDailyVolume[],
  range: DashboardPeriodRange,
) {
  return series
    .filter(
      (point) =>
        point.date >= range.startDate && point.date <= range.endDate,
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function periodSummary(
  workout: Dashboard["workout"],
  period: DashboardPeriod,
): DashboardPeriodSummary {
  const summary =
    period === 7
      ? {
          workoutCount: workout.last7DaysWorkoutCount,
          volume: workout.last7DaysVolume,
          previousVolume: workout.previous7DaysVolume,
          volumeChangePercentage:
            workout.last7DaysVolumeChangePercentage,
        }
      : {
          workoutCount: workout.last30DaysWorkoutCount,
          volume: workout.last30DaysVolume,
          previousVolume: workout.previous30DaysVolume,
          volumeChangePercentage:
            workout.last30DaysVolumeChangePercentage,
        };
  return {
    ...summary,
    volumeChange: summary.volume - summary.previousVolume,
  };
}

export function dateDayNumber(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

function shiftDate(date: string, days: number) {
  return new Date((dateDayNumber(date) + days) * DAY_MS)
    .toISOString()
    .slice(0, 10);
}
