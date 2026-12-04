"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dashboard,
  DashboardBodyPoint,
  DashboardExercise,
  dashboardApi,
} from "@/lib/dashboard-api";
import {
  localDateString,
  localTimeString,
} from "@/lib/input-utils";
import {
  ExerciseCategory,
  categoryLabel,
  exerciseCategories,
  exerciseKey,
} from "@/lib/workout-api";
import {
  DashboardPeriod,
  DashboardPeriodSummary,
  dashboardPeriods,
  dateDayNumber,
  periodRange,
  periodSummary,
  selectPeriodSeries,
} from "./dashboard-period";

type ChartPoint = {
  // Horizontal coordinate in the series' own unit (day number or epoch ms), so gaps keep their length.
  position: number;
  label: string;
  detail?: string;
  value: number;
};

export default function DashboardScreen({
  onOpenWorkoutDate,
}: {
  onOpenWorkoutDate: (date: string) => void;
}) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [selectedExerciseKey, setSelectedExerciseKey] =
    useState<string>("");
  const [selectedVolumeCategory, setSelectedVolumeCategory] =
    useState<"ALL" | ExerciseCategory>("ALL");
  const [selectedPeriod, setSelectedPeriod] =
    useState<DashboardPeriod>(30);
  // A confirmed pick, unlike the hover/focus tooltip. Period and category changes clear it; the scope check
  // only guards against a pick that no longer matches the rendered series.
  const [pickedVolumeDate, setPickedVolumeDate] = useState<{
    scope: string;
    date: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setBusy(true);
      setError(null);
      try {
        const result = await dashboardApi.get();
        if (cancelled) return;

        setDashboard(result);
        setSelectedExerciseKey((current) => {
          if (
            current &&
            result.exercises.some(
              (exercise) =>
                exerciseKey(
                  exercise.exerciseType,
                  exercise.exerciseId,
                ) === current,
            )
          ) {
            return current;
          }
          const first = result.exercises[0];
          return first
            ? exerciseKey(first.exerciseType, first.exerciseId)
            : "";
        });
      } catch (caught) {
        if (!cancelled) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Dashboard를 불러오지 못했습니다.",
          );
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedExercise = useMemo(
    () =>
      dashboard?.exercises.find(
        (exercise) =>
          exerciseKey(
            exercise.exerciseType,
            exercise.exerciseId,
          ) === selectedExerciseKey,
      ) ?? null,
    [dashboard, selectedExerciseKey],
  );

  if (busy && !dashboard) {
    return (
      <main className="mx-auto min-h-screen w-full max-w-3xl px-4 py-8 sm:px-6">
        <div className="rounded-3xl border border-zinc-200 bg-white px-5 py-12 text-center text-sm text-zinc-400">
          Dashboard를 계산하고 있습니다.
        </div>
      </main>
    );
  }

  if (error && !dashboard) {
    return (
      <main className="mx-auto min-h-screen w-full max-w-3xl px-4 py-8 sm:px-6">
        <div className="rounded-3xl border border-red-200 bg-red-50 px-5 py-5 text-sm text-red-700">
          {error}
        </div>
      </main>
    );
  }

  if (!dashboard) return null;

  const workout = dashboard.workout;
  const body = dashboard.body;

  const range = periodRange(
    dashboard.generatedDate,
    selectedPeriod,
  );
  const summary = periodSummary(workout, selectedPeriod);
  const periodLabel = "최근 " + selectedPeriod + "일";

  const selectedVolumeSeries = selectPeriodSeries(
    selectedVolumeCategory === "ALL"
      ? workout.dailyVolumes
      : workout.categoryDailyVolumes.find(
          (series) =>
            series.category === selectedVolumeCategory,
        )?.dailyVolumes ?? [],
    range,
  );
  // Volume can legitimately be 0 (0kg or time-based sets), so only completed sets decide "no record".
  const hasCompletedSets = selectedVolumeSeries.some(
    (point) => point.completedSetCount > 0,
  );
  const volumePoints: ChartPoint[] = hasCompletedSets
    ? selectedVolumeSeries.map((point) => ({
        position: dateDayNumber(point.date),
        label: point.date,
        detail: "완료 세트 " + point.completedSetCount + "개",
        value: point.volume,
      }))
    : [];

  const volumeScope =
    selectedPeriod + ":" + selectedVolumeCategory;
  const pickedVolumePoint =
    hasCompletedSets && pickedVolumeDate?.scope === volumeScope
      ? selectedVolumeSeries.find(
          (point) => point.date === pickedVolumeDate.date,
        ) ?? null
      : null;

  const selectedVolumeTotal = selectedVolumeSeries.reduce(
    (total, point) => total + point.volume,
    0,
  );
  const selectedVolumeLabel =
    selectedVolumeCategory === "ALL"
      ? "전체"
      : categoryLabel(selectedVolumeCategory);

  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl px-4 py-6 sm:px-6">
      <header className="mb-6">
        <p className="text-xs font-semibold tracking-[0.18em] text-zinc-400">
          MY FITNESS
        </p>
        <div className="mt-2 flex items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-zinc-950">
              Dashboard
            </h1>
            <p className="mt-2 text-sm leading-6 text-zinc-500">
              최근 운동량과 신체 변화, 종목별 기록을 한 번에 확인합니다.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white">
            {dashboard.generatedDate}
          </span>
        </div>
      </header>

      {error && (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <section>
        <SectionHeading
          title="운동 요약"
          description="완료된 Workout만 집계합니다. 비교는 전체 부위 기준입니다."
        />
        <div
          role="group"
          aria-label="조회 기간"
          className="mb-3 flex items-center gap-2"
        >
          {dashboardPeriods.map((period) => (
            <button
              key={period}
              type="button"
              aria-pressed={selectedPeriod === period}
              onClick={() => {
                setSelectedPeriod(period);
                setPickedVolumeDate(null);
              }}
              className={
                "rounded-full px-3 py-1.5 text-xs font-semibold transition " +
                (selectedPeriod === period
                  ? "bg-zinc-950 text-white"
                  : "bg-zinc-100 text-zinc-500")
              }
            >
              {"최근 " + period + "일"}
            </button>
          ))}
          <span className="ml-auto text-xs text-zinc-400">
            {range.startDate +
              " ~ " +
              range.endDate +
              " · " +
              range.dayCount +
              "일"}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <MetricCard
            label="Workout"
            value={summary.workoutCount + "회"}
            detail={periodLabel + " 완료 횟수"}
          />
          <MetricCard
            label="Volume"
            value={formatVolume(summary.volume)}
            detail={periodLabel + " 전체 부위"}
          />
          <MetricCard
            label={"직전 " + selectedPeriod + "일"}
            value={formatVolume(summary.previousVolume)}
            detail="바로 앞 같은 길이의 기간"
          />
        </div>
        <p className="mt-3 rounded-2xl bg-zinc-50 px-4 py-3 text-xs text-zinc-600">
          {"직전 " +
            selectedPeriod +
            "일 대비 " +
            signedVolume(summary.volumeChange) +
            " · " +
            volumeChangeRateText(summary)}
        </p>

        <div className="mt-3 rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h3 className="font-semibold">
                {periodLabel + " Volume"}
              </h3>
              <p className="mt-1 text-xs text-zinc-400">
                선택한 부위의 중량 × 반복 횟수 일별 합계. 부위
                선택은 이 그래프와 합계에만 적용됩니다.
              </p>
            </div>
            <span className="shrink-0 text-right text-xs font-medium text-zinc-400">
              {selectedVolumeLabel +
                " 합계 " +
                formatVolume(selectedVolumeTotal)}
            </span>
          </div>

          <div
            role="group"
            aria-label="Volume 부위"
            className="mt-4 flex gap-2 overflow-x-auto pb-1"
          >
            <button
              type="button"
              aria-pressed={selectedVolumeCategory === "ALL"}
              onClick={() => {
                setSelectedVolumeCategory("ALL");
                setPickedVolumeDate(null);
              }}
              className={
                "shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition " +
                (selectedVolumeCategory === "ALL"
                  ? "bg-zinc-950 text-white"
                  : "bg-zinc-100 text-zinc-500")
              }
            >
              전체
            </button>
            {exerciseCategories.map((category) => (
              <button
                key={category.value}
                type="button"
                aria-pressed={
                  selectedVolumeCategory === category.value
                }
                onClick={() => {
                  setSelectedVolumeCategory(category.value);
                  setPickedVolumeDate(null);
                }}
                className={
                  "shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition " +
                  (selectedVolumeCategory === category.value
                    ? "bg-zinc-950 text-white"
                    : "bg-zinc-100 text-zinc-500")
                }
              >
                {category.label}
              </button>
            ))}
          </div>

          <LineChart
            title={periodLabel + " Volume"}
            points={volumePoints}
            selectionScope={volumeScope}
            pickedIndex={
              pickedVolumePoint
                ? selectedVolumeSeries.indexOf(pickedVolumePoint)
                : null
            }
            onPick={(index) =>
              setPickedVolumeDate({
                scope: volumeScope,
                date: selectedVolumeSeries[index].date,
              })
            }
            emptyText={
              periodLabel +
              " " +
              selectedVolumeLabel +
              " 수행 기록이 없습니다."
            }
            valueFormatter={formatVolume}
          />

          {/* Kept mounted so screen readers announce a newly confirmed date. */}
          <div aria-live="polite">
            {pickedVolumePoint && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-zinc-50 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-700">
                    {"선택한 날짜 " +
                      pickedVolumePoint.date +
                      " · " +
                      formatVolume(pickedVolumePoint.volume) +
                      " · 완료 세트 " +
                      pickedVolumePoint.completedSetCount +
                      "개"}
                  </p>
                  <p className="mt-1 text-[11px] leading-4 text-zinc-400">
                    부위와 관계없이 그날의 전체 Workout 목록을 엽니다.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onOpenWorkoutDate(pickedVolumePoint.date)
                  }
                  className="min-h-11 shrink-0 rounded-xl bg-zinc-950 px-3 py-2 text-xs font-semibold text-white"
                >
                  운동 기록 보기
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="mt-8">
        <SectionHeading
          title="Body"
          description="최근 측정값과 바로 이전 측정값의 차이입니다."
        />

        {body.latest ? (
          <>
            <div className="grid grid-cols-3 gap-3">
              <BodyMetricCard
                label="체중"
                value={body.latest.weightKg}
                unit="kg"
                delta={body.changeFromPrevious?.weightKg ?? null}
              />
              <BodyMetricCard
                label="체지방"
                value={body.latest.bodyFatPercentage}
                unit="%"
                delta={
                  body.changeFromPrevious
                    ?.bodyFatPercentage ?? null
                }
              />
              <BodyMetricCard
                label="골격근"
                value={body.latest.skeletalMuscleKg}
                unit="kg"
                delta={
                  body.changeFromPrevious
                    ?.skeletalMuscleKg ?? null
                }
              />
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <BodyTrendCard
                title="체중 추이"
                points={body.history}
                selector={(point) => point.weightKg}
                unit="kg"
              />
              <BodyTrendCard
                title="체지방 추이"
                points={body.history}
                selector={(point) => point.bodyFatPercentage}
                unit="%"
              />
              <BodyTrendCard
                title="골격근 추이"
                points={body.history}
                selector={(point) => point.skeletalMuscleKg}
                unit="kg"
              />
            </div>
          </>
        ) : (
          <EmptyCard text="아직 Body 기록이 없습니다. Body 탭에서 첫 측정값을 등록해주세요." />
        )}
      </section>

      <section className="mt-8">
        <SectionHeading
          title="종목별 기록"
          description="완료된 전체 기록에서 최고 중량과 Epley 추정 1RM을 계산합니다."
        />

        {dashboard.exercises.length === 0 ? (
          <EmptyCard text="완료된 운동 기록이 쌓이면 종목별 PR과 추이가 표시됩니다." />
        ) : (
          <>
            <div className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm">
              <label className="text-xs font-medium text-zinc-500">
                운동 종목
                <select
                  value={selectedExerciseKey}
                  onChange={(event) =>
                    setSelectedExerciseKey(event.target.value)
                  }
                  className="mt-2 w-full rounded-xl border border-zinc-200 bg-white px-3 py-3 text-sm font-semibold outline-none focus:border-zinc-500"
                >
                  {dashboard.exercises.map((exercise) => (
                    <option
                      key={exerciseKey(
                        exercise.exerciseType,
                        exercise.exerciseId,
                      )}
                      value={exerciseKey(
                        exercise.exerciseType,
                        exercise.exerciseId,
                      )}
                    >
                      {exercise.exerciseName} ·{" "}
                      {categoryLabel(exercise.category)}
                    </option>
                  ))}
                </select>
              </label>

              {selectedExercise && (
                <ExerciseDetail exercise={selectedExercise} />
              )}
            </div>

            <div className="mt-3 rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm">
              <h3 className="font-semibold">최근 사용 종목 PR</h3>
              <div className="mt-3 divide-y divide-zinc-100">
                {dashboard.exercises.slice(0, 6).map((exercise) => (
                  <div
                    key={exerciseKey(
                      exercise.exerciseType,
                      exercise.exerciseId,
                    )}
                    className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {exercise.exerciseName}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {categoryLabel(exercise.category)} · 최근{" "}
                        {exercise.latestWorkoutDate}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold">
                        {formatDecimal(exercise.maxWeightKg)} kg
                      </p>
                      <p className="text-xs text-zinc-400">
                        1RM{" "}
                        {formatDecimal(
                          exercise.maxEstimatedOneRepMax,
                        )}{" "}
                        kg
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function ExerciseDetail({
  exercise,
}: {
  exercise: DashboardExercise;
}) {
  const orderedRecords = [...exercise.recentRecords].sort(
    (a, b) => a.workoutDate.localeCompare(b.workoutDate),
  );
  const maxWeightPoints = orderedRecords.map(
    (record) => ({
      position: dateDayNumber(record.workoutDate),
      label: record.workoutDate,
      value: record.maxWeightKg,
    }),
  );
  const oneRepMaxPoints = orderedRecords.map(
    (record) => ({
      position: dateDayNumber(record.workoutDate),
      label: record.workoutDate,
      value: record.maxEstimatedOneRepMax,
    }),
  );

  return (
    <div className="mt-5">
      <div className="grid grid-cols-2 gap-3">
        <MetricCard
          label="최고 중량"
          value={formatDecimal(exercise.maxWeightKg) + " kg"}
          detail="전체 완료 기록"
        />
        <MetricCard
          label="최고 추정 1RM"
          value={
            formatDecimal(
              exercise.maxEstimatedOneRepMax,
            ) + " kg"
          }
          detail="Epley 공식"
        />
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <ChartCard
          title="최근 최고 중량"
          points={maxWeightPoints}
          unit="kg"
        />
        <ChartCard
          title="최근 추정 1RM"
          points={oneRepMaxPoints}
          unit="kg"
        />
      </div>

      <div className="mt-4">
        <p className="text-xs font-semibold text-zinc-500">
          최근 기록
        </p>
        <div className="mt-2 space-y-2">
          {[...orderedRecords]
            .reverse()
            .slice(0, 5)
            .map((record, index) => (
              <div
                key={record.workoutDate + "-" + index}
                className="grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-xl bg-zinc-50 px-3 py-2.5 text-xs"
              >
                <span className="font-medium text-zinc-600">
                  {record.workoutDate}
                </span>
                <span className="text-zinc-500">
                  {formatMeasure(record.maxWeightKg, "kg")}
                </span>
                <span className="font-semibold text-zinc-700">
                  1RM{" "}
                  {formatDecimal(
                    record.maxEstimatedOneRepMax,
                  )}
                </span>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}

function BodyTrendCard({
  title,
  points,
  selector,
  unit,
}: {
  title: string;
  points: DashboardBodyPoint[];
  selector: (point: DashboardBodyPoint) => number;
  unit: string;
}) {
  const chartPoints = points.map((point) => {
    const measuredAt = new Date(point.measuredAt);
    return {
      position: measuredAt.getTime(),
      label:
        localDateString(measuredAt) +
        " " +
        localTimeString(measuredAt),
      value: selector(point),
    };
  });

  return (
    <ChartCard
      title={title}
      points={chartPoints}
      unit={unit}
    />
  );
}

function ChartCard({
  title,
  points,
  unit,
}: {
  title: string;
  points: ChartPoint[];
  unit: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{title}</p>
        {points.length > 0 && (
          <span className="text-xs text-zinc-400">
            {formatDecimal(points.at(-1)?.value ?? 0)} {unit}
          </span>
        )}
      </div>
      <LineChart
        title={title}
        points={points}
        selectionScope={title}
        compact
        emptyText="기록 없음"
        valueFormatter={(value) => formatMeasure(value, unit)}
      />
    </div>
  );
}

function LineChart({
  title,
  points,
  selectionScope,
  emptyText,
  valueFormatter,
  compact = false,
  pickedIndex = null,
  onPick,
}: {
  title: string;
  points: ChartPoint[];
  // Changes whenever the caller's period or filter changes, so a selection never outlives its series.
  selectionScope: string;
  emptyText: string;
  valueFormatter: (value: number) => string;
  compact?: boolean;
  // Click, tap and keyboard activation confirm a point; hover and focus only preview it.
  pickedIndex?: number | null;
  onPick?: (index: number) => void;
}) {
  const [selection, setSelection] = useState<{
    seriesKey: string;
    index: number;
  } | null>(null);
  // Dropping the selection when the scope changes keeps a tooltip without mouseleave/blur (touch) from returning
  // once the user switches back to the same period and category.
  const [selectionOwnerScope, setSelectionOwnerScope] =
    useState(selectionScope);
  if (selectionOwnerScope !== selectionScope) {
    setSelectionOwnerScope(selectionScope);
    setSelection(null);
  }
  const seriesKey =
    selectionScope +
    "|" +
    points
      .map((point) => point.position + ":" + point.value)
      .join("|");
  const activeIndex =
    selection?.seriesKey === seriesKey
      ? selection.index
      : null;

  if (points.length === 0) {
    return (
      <figure
        aria-label={title}
        className={
          "mt-4 flex items-center justify-center rounded-xl bg-zinc-50 text-center text-xs text-zinc-400 " +
          (compact ? "h-24" : "h-40")
        }
      >
        {emptyText}
      </figure>
    );
  }

  const width = 600;
  const height = compact ? 120 : 180;
  const paddingX = 18;
  const paddingY = 18;
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const positions = points.map((point) => point.position);
  const firstPosition = Math.min(...positions);
  const positionSpan = Math.max(...positions) - firstPosition;

  const coordinates = points.map((point) => {
    const x =
      positionSpan === 0
        ? width / 2
        : paddingX +
          ((point.position - firstPosition) / positionSpan) *
            (width - paddingX * 2);
    const y =
      max === min
        ? height / 2
        : height -
          paddingY -
          ((point.value - min) / (max - min)) *
            (height - paddingY * 2);
    return { x, y };
  });

  const polyline = coordinates
    .map((point) => point.x + "," + point.y)
    .join(" ");
  const describe = (point: ChartPoint) =>
    point.label +
    " " +
    valueFormatter(point.value) +
    (point.detail ? " · " + point.detail : "");

  return (
    <figure aria-label={title} className="mt-4">
      <div className="relative text-zinc-900">
        <svg
          viewBox={"0 0 " + width + " " + height}
          className={compact ? "h-24 w-full" : "h-40 w-full"}
          role="img"
          aria-label={title + " 추이"}
          preserveAspectRatio="none"
        >
          <line
            x1={paddingX}
            y1={height - paddingY}
            x2={width - paddingX}
            y2={height - paddingY}
            stroke="currentColor"
            strokeOpacity="0.08"
          />
          <line
            x1={paddingX}
            y1={paddingY}
            x2={width - paddingX}
            y2={paddingY}
            stroke="currentColor"
            strokeOpacity="0.05"
          />
          <polyline
            points={polyline}
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {coordinates.map((point, index) => (
            <circle
              key={index}
              cx={point.x}
              cy={point.y}
              r={activeIndex === index || pickedIndex === index ? (compact ? 4 : 4.5) : compact ? 2.5 : 3}
              fill="currentColor"
            />
          ))}
        </svg>

        {coordinates.map((coordinate, index) => {
          const point = points[index];
          const active = activeIndex === index;
          const showBelow = coordinate.y < height * 0.32;
          const horizontalAlignment =
            coordinates.length === 1
              ? "left-1/2 -translate-x-1/2"
              : index === 0
                ? "left-1/2"
                : index === coordinates.length - 1
                  ? "right-1/2"
                  : "left-1/2 -translate-x-1/2";

          return (
            <button
              key={point.label + "-" + index}
              type="button"
              aria-label={describe(point)}
              aria-pressed={
                onPick ? pickedIndex === index : active
              }
              onClick={() => {
                setSelection({ seriesKey, index });
                onPick?.(index);
              }}
              onMouseEnter={() =>
                setSelection({ seriesKey, index })
              }
              onMouseLeave={() =>
                setSelection((current) =>
                  current?.seriesKey === seriesKey &&
                  current.index === index
                    ? null
                    : current,
                )
              }
              onFocus={() =>
                setSelection({ seriesKey, index })
              }
              onBlur={() =>
                setSelection((current) =>
                  current?.seriesKey === seriesKey &&
                  current.index === index
                    ? null
                    : current,
                )
              }
              className="absolute z-10 h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
              style={{
                left: (coordinate.x / width) * 100 + "%",
                top: (coordinate.y / height) * 100 + "%",
              }}
            >
              {active && (
                <span
                  role="tooltip"
                  className={
                    "pointer-events-none absolute z-20 min-w-max rounded-lg bg-zinc-950 px-2.5 py-1.5 text-left text-[11px] font-medium leading-4 text-white shadow-lg " +
                    horizontalAlignment +
                    (showBelow
                      ? " top-[calc(100%+4px)]"
                      : " bottom-[calc(100%+4px)]")
                  }
                >
                  <span className="block text-zinc-300">
                    {point.label}
                  </span>
                  <span className="block text-xs font-bold text-white">
                    {valueFormatter(point.value)}
                  </span>
                  {point.detail && (
                    <span className="block text-zinc-300">
                      {point.detail}
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-[10px] text-zinc-400">
        <span>{points[0].label}</span>
        <span>
          {"최고 " +
            valueFormatter(max) +
            " / 최저 " +
            valueFormatter(min)}
        </span>
        <span>{points[points.length - 1].label}</span>
      </div>

      <details className="mt-2 text-[11px] text-zinc-500">
        <summary className="cursor-pointer">
          {"기록 " + points.length + "개 보기"}
        </summary>
        <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
          {points.map((point, index) => (
            <li key={point.label + "-" + index}>
              {describe(point)}
            </li>
          ))}
        </ul>
      </details>
    </figure>
  );
}

function SectionHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="mb-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-xs leading-5 text-zinc-400">
        {description}
      </p>
    </div>
  );
}

function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium text-zinc-400">
        {label}
      </p>
      <p className="mt-2 text-xl font-bold tracking-tight text-zinc-950">
        {value}
      </p>
      <p className="mt-1 text-[11px] leading-4 text-zinc-400">
        {detail}
      </p>
    </div>
  );
}

function BodyMetricCard({
  label,
  value,
  unit,
  delta,
}: {
  label: string;
  value: number;
  unit: string;
  delta: number | null;
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium text-zinc-400">
        {label}
      </p>
      <p className="mt-2 text-lg font-bold tracking-tight">
        {formatDecimal(value)}
        <span className="ml-1 text-xs font-medium text-zinc-400">
          {unit}
        </span>
      </p>
      <p className="mt-1 text-[11px] text-zinc-400">
        {delta === null
          ? "이전 기록 없음"
          : signedNumber(delta) + " " + unit}
      </p>
    </div>
  );
}

function EmptyCard({ text }: { text: string }) {
  return (
    <div className="rounded-3xl border border-dashed border-zinc-200 bg-white px-5 py-8 text-center text-sm text-zinc-400">
      {text}
    </div>
  );
}

function formatVolume(value: number) {
  return (
    new Intl.NumberFormat("ko-KR", {
      maximumFractionDigits: 0,
    }).format(value) + " kg"
  );
}

function signedVolume(value: number) {
  return (value > 0 ? "+" : "") + formatVolume(value);
}

function formatDecimal(value: number) {
  return new Intl.NumberFormat("ko-KR", {
    maximumFractionDigits: 2,
  }).format(value);
}

// Same spacing as formatVolume ("80 kg"); a percent sign stays attached ("18%").
function formatMeasure(value: number, unit: string) {
  return formatDecimal(value) + (unit === "%" ? unit : " " + unit);
}

function signedNumber(value: number) {
  const prefix = value > 0 ? "+" : "";
  return prefix + formatDecimal(value);
}

// The rate comes from the server; a zero baseline has no meaningful ratio, so none is invented here.
function volumeChangeRateText(summary: DashboardPeriodSummary) {
  if (summary.previousVolume === 0) {
    return "직전 기간 운동량 0 · 증감률 계산 불가";
  }
  if (summary.volumeChangePercentage === null) {
    return "증감률 정보 없음";
  }
  if (summary.volumeChangePercentage === 0) return "변화 없음";
  return signedNumber(summary.volumeChangePercentage) + "%";
}
