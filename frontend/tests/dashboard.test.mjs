import test from "node:test";
import assert from "node:assert/strict";
import { componentDriver, elements } from "./support/component-driver.mjs";

process.env.TZ = "Asia/Seoul";

const GENERATED_DATE = "2026-12-04";
const CATEGORIES = ["CHEST", "SHOULDER", "BACK", "ARM", "ABS", "LEGS"];

function last30Dates(endDate = GENERATED_DATE) {
  const end = Date.parse(endDate + "T00:00:00Z");
  return Array.from({ length: 30 }, (_, index) =>
    new Date(end - (29 - index) * 86_400_000).toISOString().slice(0, 10));
}

// overrides: { "2026-12-03": { volume, completedSetCount } }
function series(overrides = {}, endDate = GENERATED_DATE) {
  return last30Dates(endDate).map((date) => ({
    date, volume: 0, completedSetCount: 0, ...overrides[date],
  }));
}

function dashboard({
  generatedDate = GENERATED_DATE, workout = {}, daily = {}, categories = {}, body, exercises = [],
} = {}) {
  return {
    generatedDate,
    workout: {
      last7DaysWorkoutCount: 2,
      last30DaysWorkoutCount: 5,
      last7DaysVolume: 1000,
      previous7DaysVolume: 800,
      last7DaysVolumeChangePercentage: 25,
      last30DaysVolume: 3000,
      previous30DaysVolume: 4000,
      last30DaysVolumeChangePercentage: -25,
      // Reverse order: the screen must sort by date rather than trust API order.
      dailyVolumes: series(daily, generatedDate).reverse(),
      categoryDailyVolumes: CATEGORIES.map((category) => ({
        category, dailyVolumes: series(categories[category], generatedDate),
      })),
      ...workout,
    },
    body: body ?? { latest: null, changeFromPrevious: null, history: [] },
    exercises,
  };
}

function render(node) {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(render);
  if (typeof node.type === "function") return render(node.type(node.props));
  if (node.props?.children === undefined) return node;
  return { ...node, props: { ...node.props, children: render(node.props.children) } };
}

function text(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node !== "object") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return text(node.props?.children);
}

async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

async function openDashboard(data, openedDates = []) {
  let calls = 0;
  const props = { onOpenWorkoutDate: (date) => openedDates.push(date) };
  const driver = componentDriver("src/components/dashboard/dashboard-screen.tsx", props, {
    "@/lib/dashboard-api": { dashboardApi: { get: async () => { calls++; return data; } } },
  });
  driver.render();
  driver.flushEffects();
  await settle();
  const screen = {
    get calls() { return calls; },
    tree: null,
    refresh() {
      screen.tree = render(driver.render());
      return screen;
    },
    text() { return text(screen.tree); },
    buttons(label) {
      return elements(screen.tree, (node) => node.type === "button" && text(node) === label);
    },
    button(label) {
      const found = elements(screen.tree, (node) => node.type === "button" && text(node) === label);
      assert.equal(found.length, 1, "button " + label);
      return found[0];
    },
    click(label) {
      screen.button(label).props.onClick();
      return screen.refresh();
    },
    chart(title) {
      const found = elements(screen.tree, (node) => node.type === "figure" && node.props["aria-label"] === title);
      assert.equal(found.length, 1, "chart " + title);
      return found[0];
    },
  };
  return screen.refresh();
}

function points(chart) {
  return elements(chart, (node) => node.type === "button" && node.props["aria-label"] !== undefined);
}

function pointLabels(chart) {
  return points(chart).map((node) => node.props["aria-label"]);
}

function volumePoint(screen, date) {
  const chart = screen.chart(screen.text().includes("최근 7일 Volume") ? "최근 7일 Volume" : "최근 30일 Volume");
  const found = points(chart).filter((node) => node.props["aria-label"].startsWith(date + " "));
  assert.equal(found.length, 1, "point " + date);
  return found[0];
}

function tooltips(tree) {
  return elements(tree, (node) => node.props?.role === "tooltip").map(text);
}

function exercise(records) {
  return {
    exerciseType: "DEFAULT", exerciseId: 1, exerciseName: "벤치프레스", category: "CHEST",
    maxWeightKg: 100, maxEstimatedOneRepMax: 120, latestWorkoutDate: records.at(-1).workoutDate,
    recentRecords: records.map(([workoutDate, maxWeightKg]) => ({
      workoutDate, volume: 0, maxWeightKg, maxEstimatedOneRepMax: maxWeightKg,
    })),
  };
}

function bodyPoint(measuredAt, weightKg) {
  return { measuredAt, weightKg, bodyFatPercentage: 18, skeletalMuscleKg: 34 };
}

test("초기 30일과 7일 전환은 API 기준 날짜로 기간을 정하고 다시 요청하지 않는다", async () => {
  const previousTimezone = process.env.TZ;
  // UTC-11: parsing the API date as UTC midnight would move it to the previous local day.
  process.env.TZ = "Pacific/Pago_Pago";
  try {
    const screen = await openDashboard(dashboard({
      daily: { "2026-12-04": { volume: 100, completedSetCount: 1 } },
    }));

    assert.match(screen.text(), /2026-11-05 ~ 2026-12-04 · 30일/);
    let chart = screen.chart("최근 30일 Volume");
    assert.equal(points(chart).length, 30);
    assert.match(pointLabels(chart)[0], /^2026-11-05 /);
    assert.match(pointLabels(chart).at(-1), /^2026-12-04 /);

    screen.click("최근 7일");

    assert.match(screen.text(), /2026-11-28 ~ 2026-12-04 · 7일/);
    chart = screen.chart("최근 7일 Volume");
    assert.equal(points(chart).length, 7);
    assert.match(pointLabels(chart)[0], /^2026-11-28 /);
    assert.equal(screen.calls, 1);
  } finally {
    process.env.TZ = previousTimezone;
  }
});

test("선택 기간의 Workout 수와 현재·직전 Volume, 증감량과 증감률을 표시한다", async () => {
  const screen = await openDashboard(dashboard());

  assert.match(screen.text(), /Workout5회/);
  assert.match(screen.text(), /3,000 kg/);
  assert.match(screen.text(), /직전 30일4,000 kg/);
  assert.match(screen.text(), /-1,000 kg · -25%/);

  screen.click("최근 7일");

  assert.match(screen.text(), /Workout2회/);
  assert.match(screen.text(), /1,000 kg/);
  assert.match(screen.text(), /직전 7일800 kg/);
  assert.match(screen.text(), /\+200 kg · \+25%/);
});

test("직전 기간 0과 동일 값의 증감 안내가 수치와 일치한다", async () => {
  const cases = [
    { name: "직전 0", workout: { last30DaysVolume: 500, previous30DaysVolume: 0,
      last30DaysVolumeChangePercentage: null }, expected: /\+500 kg · 직전 기간 운동량 0 · 증감률 계산 불가/ },
    { name: "현재·직전 0", workout: { last30DaysVolume: 0, previous30DaysVolume: 0,
      last30DaysVolumeChangePercentage: null }, expected: /0 kg · 직전 기간 운동량 0 · 증감률 계산 불가/ },
    { name: "동일", workout: { last30DaysVolume: 700, previous30DaysVolume: 700,
      last30DaysVolumeChangePercentage: 0 }, expected: /0 kg · 변화 없음/ },
  ];
  for (const { name, workout, expected } of cases) {
    const screen = await openDashboard(dashboard({ workout }));
    assert.match(screen.text(), expected, name);
    assert.doesNotMatch(screen.text(), /개선/, name);
  }
});

test("부위 선택은 기간 전환 후에도 유지되고 비교가 전체 부위 기준임을 구분한다", async () => {
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-01": { volume: 900, completedSetCount: 3 } },
    categories: {
      LEGS: {
        "2026-11-10": { volume: 400, completedSetCount: 2 },
        "2026-12-02": { volume: 600, completedSetCount: 3 },
      },
    },
  }));

  screen.click("하체");
  assert.match(screen.text(), /하체 합계 1,000 kg/);
  assert.match(screen.text(), /비교는 전체 부위 기준/);

  screen.click("최근 7일");

  assert.equal(screen.button("하체").props["aria-pressed"], true);
  assert.match(screen.text(), /하체 합계 600 kg/);
  assert.deepEqual(
    pointLabels(screen.chart("최근 7일 Volume")).filter((label) => !label.includes(" 0 kg")),
    ["2026-12-02 600 kg · 완료 세트 3개"],
  );
});

test("완료 세트가 있는 0 Volume은 기록한 0으로, 완료 세트가 없으면 빈 상태로 표시한다", async () => {
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-03": { volume: 0, completedSetCount: 2 } },
    categories: { ABS: { "2026-12-03": { volume: 0, completedSetCount: 2 } } },
  }));

  let chart = screen.chart("최근 30일 Volume");
  assert.ok(pointLabels(chart).includes("2026-12-03 0 kg · 완료 세트 2개"));
  assert.doesNotMatch(text(chart), /수행 기록이 없습니다/);

  screen.click("가슴");
  chart = screen.chart("최근 30일 Volume");
  assert.equal(points(chart).length, 0);
  assert.match(text(chart), /최근 30일 가슴 수행 기록이 없습니다/);

  screen.click("복근");
  assert.ok(pointLabels(screen.chart("최근 30일 Volume")).includes("2026-12-03 0 kg · 완료 세트 2개"));
});

test("기간이나 부위를 바꾸면 이전에 선택한 그래프 툴팁을 해제한다", async () => {
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
    categories: {
      CHEST: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
      BACK: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
    },
  }));

  const focusLast = () => {
    points(screen.chart(screen.text().includes("최근 7일 Volume") ? "최근 7일 Volume" : "최근 30일 Volume"))
      .at(-2).props.onFocus();
    screen.refresh();
    assert.equal(tooltips(screen.tree).length, 1);
  };

  screen.click("가슴");
  focusLast();
  screen.click("등");
  assert.deepEqual(tooltips(screen.tree), []);

  focusLast();
  screen.click("최근 7일");
  assert.deepEqual(tooltips(screen.tree), []);
});

test("종목과 신체 기록이 한 개여도 날짜와 실제 값을 표시한다", async () => {
  const screen = await openDashboard(dashboard({
    exercises: [exercise([["2026-12-02", 80]])],
    body: {
      latest: bodyPoint("2026-12-03T22:30:00Z", 71.5),
      changeFromPrevious: null,
      history: [bodyPoint("2026-12-03T22:30:00Z", 71.5)],
    },
  }));

  assert.deepEqual(pointLabels(screen.chart("최근 최고 중량")), ["2026-12-02 80 kg"]);
  // 2026-12-03T22:30Z is 2026-12-04 07:30 in Asia/Seoul.
  assert.deepEqual(pointLabels(screen.chart("체중 추이")), ["2026-12-04 07:30 71.5 kg"]);
  assert.doesNotMatch(text(screen.chart("체중 추이")), /기록 없음/);
});

test("날짜 간격을 좌표에 반영하고 같은 날짜·같은 값의 기록도 누락하지 않는다", async () => {
  const screen = await openDashboard(dashboard({
    exercises: [exercise([["2026-11-01", 80], ["2026-11-02", 80], ["2026-11-30", 80], ["2026-11-30", 80]])],
  }));

  const chart = screen.chart("최근 최고 중량");
  const lefts = points(chart).map((node) => Number.parseFloat(node.props.style.left));
  const tops = points(chart).map((node) => Number.parseFloat(node.props.style.top));
  assert.equal(lefts.length, 4);
  assert.ok(lefts.every(Number.isFinite) && tops.every(Number.isFinite));
  // 1 day vs 28 days apart.
  assert.ok(Math.abs((lefts[2] - lefts[1]) / (lefts[1] - lefts[0]) - 28) < 0.001);
  assert.equal(lefts[2], lefts[3]);
  assert.equal(new Set(tops).size, 1);

  const listed = elements(chart, (node) => node.type === "li").map(text);
  assert.deepEqual(listed, ["2026-11-01 80 kg", "2026-11-02 80 kg", "2026-11-30 80 kg", "2026-11-30 80 kg"]);
});

test("점을 누르면 이동하지 않고 선택 날짜·값을 보여 주며 기록 보기로 그 날짜를 전달한다", async () => {
  const opened = [];
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-03": { volume: 1200, completedSetCount: 4 } },
  }), opened);
  assert.deepEqual(screen.buttons("운동 기록 보기"), []);

  volumePoint(screen, "2026-12-03").props.onClick();
  screen.refresh();

  assert.deepEqual(opened, []);
  assert.match(screen.text(), /선택한 날짜 2026-12-03 · 1,200 kg · 완료 세트 4개/);

  volumePoint(screen, "2026-12-03").props.onMouseLeave();
  volumePoint(screen, "2026-12-03").props.onBlur();
  screen.refresh();
  screen.button("운동 기록 보기").props.onFocus?.();

  screen.click("운동 기록 보기");
  assert.deepEqual(opened, ["2026-12-03"]);
  assert.equal(screen.calls, 1);
});

test("hover와 포커스만으로는 날짜를 확정하지 않는다", async () => {
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-03": { volume: 1200, completedSetCount: 4 } },
  }));

  volumePoint(screen, "2026-12-03").props.onMouseEnter();
  volumePoint(screen, "2026-12-03").props.onFocus();
  screen.refresh();

  assert.equal(tooltips(screen.tree).length, 1);
  assert.deepEqual(screen.buttons("운동 기록 보기"), []);
});

test("월·연도 경계의 원본 날짜를 클라이언트 시간대와 관계없이 전달한다", async () => {
  const previousTimezone = process.env.TZ;
  process.env.TZ = "Pacific/Pago_Pago";
  try {
    for (const [generatedDate, date] of [["2026-12-04", "2026-11-30"], ["2027-01-02", "2026-12-31"],
      ["2027-01-02", "2027-01-01"]]) {
      const opened = [];
      const screen = await openDashboard(dashboard({
        generatedDate, daily: { [date]: { volume: 300, completedSetCount: 1 } },
      }), opened);
      volumePoint(screen, date).props.onClick();
      screen.refresh();
      screen.click("운동 기록 보기");
      assert.deepEqual(opened, [date]);
    }
  } finally {
    process.env.TZ = previousTimezone;
  }
});

test("표시된 0 Volume 날짜도 선택해 이동하고 빈 그래프에서는 이동 동작이 없다", async () => {
  const opened = [];
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-03": { volume: 500, completedSetCount: 2 } },
  }), opened);

  volumePoint(screen, "2026-12-01").props.onClick();
  screen.refresh();
  assert.match(screen.text(), /선택한 날짜 2026-12-01 · 0 kg · 완료 세트 0개/);
  screen.click("운동 기록 보기");
  assert.deepEqual(opened, ["2026-12-01"]);

  screen.click("가슴");
  assert.equal(points(screen.chart("최근 30일 Volume")).length, 0);
  assert.deepEqual(screen.buttons("운동 기록 보기"), []);
});

test("부위 그래프에서 고른 날짜는 그날 전체 Workout으로 이동함을 안내한다", async () => {
  const opened = [];
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-02": { volume: 1600, completedSetCount: 5 } },
    categories: { LEGS: { "2026-12-02": { volume: 600, completedSetCount: 3 } } },
  }), opened);

  screen.click("하체");
  volumePoint(screen, "2026-12-02").props.onClick();
  screen.refresh();

  assert.match(screen.text(), /선택한 날짜 2026-12-02 · 600 kg · 완료 세트 3개/);
  assert.match(screen.text(), /부위와 관계없이 그날의 전체 Workout/);
  screen.click("운동 기록 보기");
  assert.deepEqual(opened, ["2026-12-02"]);
});

test("기간이나 부위를 바꾸면 확정한 날짜와 기록 보기 동작을 해제한다", async () => {
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
    categories: {
      CHEST: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
      BACK: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
    },
  }));
  const select = () => {
    volumePoint(screen, "2026-12-03").props.onClick();
    screen.refresh();
    assert.equal(screen.buttons("운동 기록 보기").length, 1);
  };

  screen.click("가슴");
  select();
  screen.click("등");
  assert.deepEqual(screen.buttons("운동 기록 보기"), []);
  assert.doesNotMatch(screen.text(), /선택한 날짜/);

  select();
  screen.click("최근 7일");
  assert.deepEqual(screen.buttons("운동 기록 보기"), []);

  select();
  screen.click("최근 30일");
  assert.deepEqual(screen.buttons("운동 기록 보기"), []);
});

test("부위나 기간을 바꿨다가 원래대로 돌아와도 해제한 날짜 선택이 되살아나지 않는다", async () => {
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
    categories: {
      CHEST: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
      BACK: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
    },
  }));
  const pick = () => {
    volumePoint(screen, "2026-12-03").props.onClick();
    screen.refresh();
    assert.equal(screen.buttons("운동 기록 보기").length, 1);
  };

  screen.click("가슴");
  pick();
  screen.click("등");
  screen.click("가슴");
  assert.deepEqual(screen.buttons("운동 기록 보기"), []);
  assert.doesNotMatch(screen.text(), /선택한 날짜/);

  pick();
  screen.click("최근 7일");
  screen.click("최근 30일");
  assert.deepEqual(screen.buttons("운동 기록 보기"), []);
  assert.doesNotMatch(screen.text(), /선택한 날짜/);
});

test("확정한 날짜는 화면 읽기 도구가 알리는 상태 영역에 표시한다", async () => {
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
  }));
  const status = () => {
    const found = elements(screen.tree, (node) => node.props?.["aria-live"] === "polite");
    assert.equal(found.length, 1);
    return text(found[0]);
  };

  assert.equal(status(), "");
  volumePoint(screen, "2026-12-03").props.onClick();
  screen.refresh();
  assert.match(status(), /선택한 날짜 2026-12-03 · 100 kg · 완료 세트 1개/);
});

test("툴팁을 띄운 채 부위나 기간을 바꿨다가 원래대로 돌아와도 이전 툴팁이 되살아나지 않는다", async () => {
  const screen = await openDashboard(dashboard({
    daily: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
    categories: {
      CHEST: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
      BACK: { "2026-12-03": { volume: 100, completedSetCount: 1 } },
    },
  }));
  // Touch activation shows the tooltip without a later mouseleave or blur.
  const showTooltip = () => {
    volumePoint(screen, "2026-12-03").props.onMouseEnter();
    screen.refresh();
    assert.equal(tooltips(screen.tree).length, 1);
  };

  screen.click("가슴");
  showTooltip();
  screen.click("등");
  screen.click("가슴");
  assert.deepEqual(tooltips(screen.tree), []);

  showTooltip();
  screen.click("최근 7일");
  screen.click("최근 30일");
  assert.deepEqual(tooltips(screen.tree), []);
});
