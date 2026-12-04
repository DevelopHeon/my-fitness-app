import test from "node:test";
import assert from "node:assert/strict";
import { componentDriver, elements, load, require } from "./support/component-driver.mjs";

const READ_APIS = new Set(["getExercises", "getWorkouts", "getPreviousRecord"]);

function completedSet(id, weightKg, reps) {
  return { id, setNumber: 1, weightKg, reps, durationSeconds: null, completed: true };
}

function workout(id, status, exercises, workoutDate = "2026-11-30") {
  return { id, workoutDate, status, memo: null, startedAt: workoutDate + "T00:00:00Z",
    completedAt: status === "COMPLETED" ? workoutDate + "T01:00:00Z" : null, exercises };
}

function exercise(id, name, category, sets) {
  return { id, exerciseType: "DEFAULT", exerciseId: id, exerciseName: name, category,
    orderIndex: id, memo: null, sets };
}

function dashboardData(date) {
  const end = Date.parse("2026-12-04T00:00:00Z");
  const days = Array.from({ length: 30 }, (_, index) =>
    new Date(end - (29 - index) * 86_400_000).toISOString().slice(0, 10));
  const series = (volume) => days.map((day) => day === date
    ? { date: day, volume, completedSetCount: 1 }
    : { date: day, volume: 0, completedSetCount: 0 });
  return {
    generatedDate: "2026-12-04",
    workout: {
      last7DaysWorkoutCount: 0, last30DaysWorkoutCount: 2, last7DaysVolume: 0, previous7DaysVolume: 0,
      last7DaysVolumeChangePercentage: null, last30DaysVolume: 900, previous30DaysVolume: 0,
      last30DaysVolumeChangePercentage: null, dailyVolumes: series(900),
      categoryDailyVolumes: ["CHEST", "SHOULDER", "BACK", "ARM", "ABS", "LEGS"].map((category) => ({
        category, dailyVolumes: series(category === "LEGS" ? 400 : 0),
      })),
    },
    body: { latest: null, changeFromPrevious: null, history: [] },
    exercises: [],
  };
}

function memoryStorage(entries = {}) {
  const values = new Map(Object.entries(entries));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function text(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node !== "object") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return text(node.props?.children);
}

// Expands the dashboard's own child components so chart buttons are reachable.
function expand(node) {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(expand);
  if (typeof node.type === "function") return expand(node.type(node.props));
  if (node.props?.children === undefined) return node;
  return { ...node, props: { ...node.props, children: expand(node.props.children) } };
}

async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

function button(tree, label) {
  const found = elements(tree, (node) => node.type === "button" && text(node) === label);
  assert.equal(found.length, 1, "button " + label);
  return found[0];
}

// AppShell is driven with its real state; each screen it renders is then driven with the exact props it passed.
async function openApp({ dashboardDate, workouts, storage = memoryStorage() }) {
  const DashboardScreen = () => null;
  const WorkoutScreen = () => null;
  const Empty = () => null;
  const shell = componentDriver("src/components/app-shell.tsx",
    { user: { displayName: "사용자" }, loggingOut: false, onLogout() {} }, {
      "@/components/dashboard/dashboard-screen": { default: DashboardScreen },
      "@/components/workout/workout-screen": { default: WorkoutScreen },
      "@/components/ai/ai-coach": { default: Empty },
      "@/components/body/body-screen": { default: Empty },
      "@/components/nutrition/nutrition-screen": { default: Empty },
      "@/components/routine/routine-screen": { default: Empty },
    });
  const screenProps = (type) => {
    const found = elements(shell.render(), (node) => node.type === type);
    assert.equal(found.length, 1);
    return found[0].props;
  };

  const calls = [];
  const record = (name, result) => async (...args) => {
    calls.push({ name, args });
    return result;
  };
  // Any API method other than the listed reads is recorded, so a newly added write call is caught too.
  const recordingApi = (prefix, reads) => new Proxy(reads, {
    get: (target, name) => typeof name !== "string" || Object.hasOwn(target, name)
      ? target[name] : record(prefix + name, null),
  });
  const workoutApi = recordingApi("", {
    getExercises: record("getExercises", []),
    getWorkouts: record("getWorkouts", workouts),
    getPreviousRecord: record("getPreviousRecord", null),
  });
  const routineApi = recordingApi("routine.", { getRoutines: record("getRoutines", []) });

  const dashboard = componentDriver("src/components/dashboard/dashboard-screen.tsx",
    screenProps(DashboardScreen), {
      "@/lib/dashboard-api": { dashboardApi: { get: async () => dashboardData(dashboardDate) } },
    });
  dashboard.render();
  dashboard.flushEffects();
  await settle();

  return {
    calls,
    dashboardTree: () => expand(dashboard.render()),
    workoutProps: () => screenProps(WorkoutScreen),
    async openWorkoutScreen() {
      const driver = componentDriver("src/components/workout/workout-screen.tsx", screenProps(WorkoutScreen), {
        "@/lib/workout-api": { ...load("src/lib/workout-api.ts"), workoutApi },
        "@/lib/routine-api": { routineApi },
        "@/components/calendar/workout-calendar-screen": { default: Empty },
        "@/components/exercise/custom-exercise-form": { default: Empty },
        "@/components/exercise/exercise-picker": { default: Empty },
      }, { window: { localStorage: storage }, requestAnimationFrame() {} });
      driver.render();
      driver.flushEffects();
      await settle();
      driver.render();
      driver.flushEffects();
      const tree = driver.render();
      const { renderToStaticMarkup } = require("react-dom/server");
      return { tree, html: renderToStaticMarkup(tree) };
    },
  };
}

function pickAndOpen(app, date, category) {
  if (category) button(app.dashboardTree(), category).props.onClick();
  const point = elements(app.dashboardTree(), (node) => node.type === "button"
    && node.props["aria-label"]?.startsWith(date + " "));
  assert.equal(point.length, 1, "point " + date);
  point[0].props.onClick();
  button(app.dashboardTree(), "운동 기록 보기").props.onClick();
}

function writes(calls) {
  return calls.filter((call) => !READ_APIS.has(call.name) && call.name !== "getRoutines");
}

test("부위 그래프에서 고른 날짜로 이동해 그날의 전체 Workout 목록을 조회하고 쓰기 요청을 보내지 않는다", async () => {
  const previousTimezone = process.env.TZ;
  process.env.TZ = "Pacific/Pago_Pago";
  try {
    const app = await openApp({
      dashboardDate: "2026-11-30",
      workouts: [
        workout(1, "COMPLETED", [exercise(10, "벤치프레스", "CHEST", [completedSet(100, 50, 10)])]),
        workout(2, "COMPLETED", [exercise(20, "스쿼트", "LEGS", [completedSet(200, 80, 5)])]),
      ],
    });

    pickAndOpen(app, "2026-11-30", "하체");

    assert.equal(app.workoutProps().selectedDate, "2026-11-30");
    assert.equal(app.workoutProps().initialWorkout, null);
    const screen = await app.openWorkoutScreen();
    assert.deepEqual(app.calls.filter((call) => call.name === "getWorkouts").map((call) => call.args),
      [["2026-11-30", "2026-11-30"]]);
    assert.match(screen.html, /2026-11-30 운동 기록/);
    assert.match(screen.html, /Workout #1/);
    assert.match(screen.html, /Workout #2/);
    assert.deepEqual(writes(app.calls), []);
  } finally {
    process.env.TZ = previousTimezone;
  }
});

test("기록이 없는 날짜로 이동하면 기존 일별 빈 상태를 보여 준다", async () => {
  const app = await openApp({ dashboardDate: "2026-12-03", workouts: [] });

  pickAndOpen(app, "2026-12-01");

  assert.equal(app.workoutProps().selectedDate, "2026-12-01");
  const screen = await app.openWorkoutScreen();
  assert.match(screen.html, /이 날짜에는 아직 운동 기록이 없습니다/);
  assert.deepEqual(writes(app.calls), []);
});

test("임시 저장 입력이 있는 진행 중 Workout 날짜로 이동하면 입력을 복원하고 쓰기 요청을 보내지 않는다", async () => {
  const inProgress = workout(7, "IN_PROGRESS",
    [exercise(30, "데드리프트", "BACK", [completedSet(300, 100, 5)])], "2026-12-02");
  const storage = memoryStorage({ "my-fitness:workout-draft:7": JSON.stringify({
    setPlans: { 30: { drafts: [{ weightKg: "110", reps: "3", setCount: "2" }] } },
  }) });
  const app = await openApp({ dashboardDate: "2026-12-02", workouts: [inProgress], storage });

  pickAndOpen(app, "2026-12-02");

  const screen = await app.openWorkoutScreen();
  const draft = ["중량 kg", "반복 횟수", "세트 수"].map((field) => elements(screen.tree, (node) =>
    node.type === "input" && node.props["aria-label"] === "1번째 묶음 " + field)[0]?.props.value);
  assert.deepEqual(draft, ["110", "3", "2"]);
  assert.deepEqual(writes(app.calls), []);
});
