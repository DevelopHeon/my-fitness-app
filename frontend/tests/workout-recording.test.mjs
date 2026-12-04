import test from "node:test";
import assert from "node:assert/strict";
import { componentDriver, elements, load, require } from "./support/component-driver.mjs";

const DRAFT_KEY = "my-fitness:workout-draft:1";

function set(id, setNumber, weightKg, reps) {
  return { id, setNumber, weightKg, reps, durationSeconds: null, completed: true };
}

function exercise(id, name, sets) {
  return { id, exerciseType: "DEFAULT", exerciseId: id, exerciseName: name, category: "CHEST",
    orderIndex: id, memo: null, sets };
}

function workout(exercises, overrides = {}) {
  return { id: 1, workoutDate: "2026-12-04", status: "IN_PROGRESS", memo: null,
    startedAt: "2026-12-04T00:00:00Z", completedAt: null, exercises, ...overrides };
}

function initialWorkout() {
  return workout([
    exercise(10, "벤치프레스", [set(100, 1, 50, 10), set(101, 2, 55, 8)]),
    exercise(20, "스쿼트", [set(200, 1, 80, 5)]),
  ]);
}

function memoryStorage(entries = {}) {
  const values = new Map(Object.entries(entries));
  return {
    values,
    failWrites: false,
    failRemoves: false,
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (this.failWrites) throw new Error("QuotaExceededError");
      values.set(key, String(value));
    },
    removeItem(key) {
      if (this.failRemoves) throw new Error("SecurityError");
      values.delete(key);
    },
  };
}

async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

async function openScreen({ api = {}, storage = memoryStorage(), current = initialWorkout() } = {}) {
  const calls = [];
  const record = (name, result) => async (...args) => {
    calls.push({ name, args });
    return typeof result === "function" ? result(...args) : result;
  };
  const workoutApiModule = load("src/lib/workout-api.ts");
  const workoutApi = {
    getExercises: record("getExercises", []),
    getWorkouts: record("getWorkouts", [current]),
    getPreviousRecord: record("getPreviousRecord", null),
    removeSet: record("removeSet", current),
    updateSet: record("updateSet", current),
    removeExercise: record("removeExercise", current),
    completeWorkout: record("completeWorkout", { ...current, status: "COMPLETED" }),
    ...api,
  };
  const Empty = () => null;
  const driver = componentDriver("src/components/workout/workout-screen.tsx",
    { selectedDate: "2026-12-04", onSelectedDateChange() {} }, {
      "@/lib/workout-api": { ...workoutApiModule, workoutApi },
      "@/lib/routine-api": { routineApi: { getRoutines: async () => [] } },
      "@/components/calendar/workout-calendar-screen": { default: Empty },
      "@/components/exercise/custom-exercise-form": { default: Empty },
      "@/components/exercise/exercise-picker": { default: Empty },
    }, { window: { localStorage: storage }, requestAnimationFrame() {} });

  const screen = {
    calls,
    storage,
    tree: null,
    async update() {
      screen.tree = driver.render();
      driver.flushEffects();
      await settle();
      screen.tree = driver.render();
      driver.flushEffects();
      screen.tree = driver.render();
      return screen.tree;
    },
    html() {
      const { renderToStaticMarkup } = require("react-dom/server");
      return renderToStaticMarkup(screen.tree);
    },
    card(workoutExerciseId) {
      return elements(screen.tree, (node) => node.type === "section"
        && node.props.id === "workout-exercise-" + workoutExerciseId)[0];
    },
    input(workoutExerciseId, label) {
      return elements(screen.card(workoutExerciseId), (node) => node.type === "input"
        && node.props["aria-label"] === label)[0];
    },
    button(scope, text, label) {
      return elements(scope, (node) => node.type === "button" && node.props.children === text
        && (label === undefined || node.props["aria-label"] === label))[0];
    },
    async type(workoutExerciseId, label, value) {
      screen.input(workoutExerciseId, label).props.onChange({ target: { value } });
      await screen.update();
    },
    async click(scope, text, label) {
      const button = screen.button(scope, text, label);
      assert.ok(button, "button " + text);
      await button.props.onClick();
      await screen.update();
    },
    async expand(workoutExerciseId) {
      const toggle = elements(screen.card(workoutExerciseId), (node) => node.type === "button"
        && node.props["aria-expanded"] !== undefined)[0];
      toggle.props.onClick();
      await screen.update();
    },
    async fillDraft(workoutExerciseId, weightKg, reps, setCount) {
      await screen.type(workoutExerciseId, "1번째 묶음 중량 kg", weightKg);
      await screen.type(workoutExerciseId, "1번째 묶음 반복 횟수", reps);
      await screen.type(workoutExerciseId, "1번째 묶음 세트 수", setCount);
    },
    draft(workoutExerciseId) {
      return ["중량 kg", "반복 횟수", "세트 수"].map((field) =>
        screen.input(workoutExerciseId, "1번째 묶음 " + field).props.value);
    },
    savedSetRow(workoutExerciseId, setNumber) {
      return elements(screen.card(workoutExerciseId), (node) => node.type === "div"
        && Array.isArray(node.props.children)
        && node.props.children[0]?.type === "span"
        && node.props.children[0].props.children === setNumber)[0];
    },
    stored() {
      return JSON.parse(storage.getItem(DRAFT_KEY));
    },
  };
  await screen.update();
  return screen;
}

function withoutSet(setId) {
  const current = initialWorkout();
  return workout(current.exercises.map((entry) => ({
    ...entry, sets: entry.sets.filter((item) => item.id !== setId),
  })));
}

test("deleting a saved set keeps new set group input of every exercise", async () => {
  const screen = await openScreen({ api: { removeSet: async () => withoutSet(100) } });
  await screen.expand(20);
  await screen.fillDraft(10, "60", "10", "3");
  await screen.fillDraft(20, "100", "5", "2");

  await screen.click(screen.savedSetRow(10, 1), "삭제");

  assert.deepEqual(screen.draft(10), ["60", "10", "3"]);
  assert.deepEqual(screen.draft(20), ["100", "5", "2"]);
  assert.equal(screen.savedSetRow(10, 2) !== undefined, true);
  assert.match(screen.html(), /저장 1세트 · 입력 중 3세트/);
});

test("a failed set deletion keeps the saved set and input and shows the error", async () => {
  const screen = await openScreen({ api: { removeSet: async () => { throw new Error("삭제 실패"); } } });
  await screen.fillDraft(10, "60", "10", "3");

  await screen.click(screen.savedSetRow(10, 1), "삭제");

  assert.deepEqual(screen.draft(10), ["60", "10", "3"]);
  assert.match(screen.html(), /삭제 실패/);
  assert.match(screen.html(), /저장 2세트/);
});

test("deleting another set keeps the open set edit and group input", async () => {
  const screen = await openScreen({ api: { removeSet: async () => withoutSet(100) } });
  await screen.fillDraft(10, "60", "10", "3");
  await screen.click(screen.savedSetRow(10, 2), "수정");
  await screen.type(10, "수정 중량 kg", "57.5");

  await screen.click(screen.savedSetRow(10, 1), "삭제");

  assert.equal(screen.input(10, "수정 중량 kg").props.value, "57.5");
  assert.deepEqual(screen.draft(10), ["60", "10", "3"]);
});

test("a failed set edit can be retried and saving or canceling keeps group input", async () => {
  let attempts = 0;
  const edited = workout(initialWorkout().exercises.map((entry) => ({
    ...entry, sets: entry.sets.map((item) => item.id === 101 ? { ...item, weightKg: 57.5 } : item),
  })));
  const screen = await openScreen({ api: { updateSet: async () => {
    attempts++;
    if (attempts === 1) throw new Error("수정 실패");
    return edited;
  } } });
  await screen.fillDraft(10, "60", "10", "3");
  await screen.click(screen.savedSetRow(10, 2), "수정");
  await screen.type(10, "수정 중량 kg", "57.5");

  await screen.click(screen.card(10), "저장");
  assert.match(screen.html(), /수정 실패/);
  assert.equal(screen.input(10, "수정 중량 kg").props.value, "57.5");

  await screen.click(screen.card(10), "저장");
  assert.equal(attempts, 2);
  assert.equal(screen.input(10, "수정 중량 kg"), undefined);
  assert.match(screen.html(), /57\.5 kg/);
  assert.deepEqual(screen.draft(10), ["60", "10", "3"]);
  assert.equal(screen.stored().editingSet, undefined);

  await screen.click(screen.savedSetRow(10, 1), "수정");
  await screen.click(screen.card(10), "취소");
  assert.equal(screen.input(10, "수정 중량 kg"), undefined);
  assert.deepEqual(screen.draft(10), ["60", "10", "3"]);
  assert.equal(attempts, 2);
});

test("completing while a set edit is open asks to save or cancel without calling the API", async () => {
  const screen = await openScreen();
  await screen.click(screen.savedSetRow(10, 2), "수정");

  await screen.click(screen.tree, "운동 완료");

  assert.equal(screen.calls.some((call) => call.name === "completeWorkout"), false);
  assert.match(screen.html(), /수정 중인 세트를 저장하거나 취소한 뒤 운동을 완료해주세요/);
  assert.ok(screen.input(10, "수정 중량 kg"));
});

test("reopening the screen restores group input and the open set edit", async () => {
  const storage = memoryStorage();
  const first = await openScreen({ storage });
  await first.fillDraft(10, "60", "10", "3");
  await first.click(first.savedSetRow(10, 2), "수정");
  await first.type(10, "수정 반복 횟수", "12");

  const reopened = await openScreen({ storage });

  assert.deepEqual(reopened.draft(10), ["60", "10", "3"]);
  assert.equal(reopened.input(10, "수정 중량 kg").props.value, "55");
  assert.equal(reopened.input(10, "수정 반복 횟수").props.value, "12");
});

test("leaving to the daily list and resuming restores the open set edit", async () => {
  const screen = await openScreen();
  await screen.fillDraft(10, "60", "10", "3");
  await screen.click(screen.savedSetRow(10, 2), "수정");
  await screen.type(10, "수정 반복 횟수", "12");

  await screen.click(screen.tree, "← 이전 화면");
  assert.equal(screen.card(10), undefined);
  const resume = elements(screen.tree, (node) => node.type === "button"
    && typeof node.props.onClick === "function" && /이어/.test(JSON.stringify(node.props.children)))[0];
  assert.ok(resume);
  await resume.props.onClick();
  await screen.update();

  assert.deepEqual(screen.draft(10), ["60", "10", "3"]);
  assert.equal(screen.input(10, "수정 반복 횟수").props.value, "12");
});

test("the previous draft format without a set edit is still restored", async () => {
  const storage = memoryStorage({ [DRAFT_KEY]: JSON.stringify({
    setPlans: { 10: { drafts: [{ weightKg: "60", reps: "10", setCount: "3" }] } },
    savedAt: "2026-12-03T00:00:00Z",
  }) });

  const screen = await openScreen({ storage });

  assert.deepEqual(screen.draft(10), ["60", "10", "3"]);
  assert.equal(screen.input(10, "수정 중량 kg"), undefined);
});

test("invalid or stale stored set edits are ignored without breaking group input", async () => {
  for (const editingSet of [
    { workoutExerciseId: 10, setId: 999, weightKg: "70", reps: "5", durationSeconds: null },
    { workoutExerciseId: 20, setId: 100, weightKg: "70", reps: "5", durationSeconds: null },
    { workoutExerciseId: 10, setId: 100, weightKg: 70, reps: "5", durationSeconds: null },
    { workoutExerciseId: "10", setId: 100, weightKg: "70", reps: "5", durationSeconds: null },
    "broken",
  ]) {
    const storage = memoryStorage({ [DRAFT_KEY]: JSON.stringify({
      setPlans: { 10: { drafts: [{ weightKg: "60", reps: "10", setCount: "3" }] } },
      editingSet,
    }) });
    const screen = await openScreen({ storage });
    assert.deepEqual(screen.draft(10), ["60", "10", "3"], JSON.stringify(editingSet));
    assert.equal(screen.input(10, "수정 중량 kg"), undefined, JSON.stringify(editingSet));
  }

  const broken = await openScreen({ storage: memoryStorage({ [DRAFT_KEY]: "{not json" }) });
  assert.deepEqual(broken.draft(10), ["", "", ""]);

  const otherWorkout = await openScreen({ storage: memoryStorage({ "my-fitness:workout-draft:2": JSON.stringify({
    setPlans: { 10: { drafts: [{ weightKg: "60", reps: "10", setCount: "3" }] } },
    editingSet: { workoutExerciseId: 10, setId: 100, weightKg: "70", reps: "5", durationSeconds: null },
  }) }) });
  assert.deepEqual(otherWorkout.draft(10), ["", "", ""]);
  assert.equal(otherWorkout.input(10, "수정 중량 kg"), undefined);
});

test("browser storage failure keeps input and never reports a successful temporary save", async () => {
  const storage = memoryStorage();
  const screen = await openScreen({ storage });
  storage.failWrites = true;

  await screen.fillDraft(10, "60", "10", "3");
  assert.deepEqual(screen.draft(10), ["60", "10", "3"]);
  assert.match(screen.html(), /임시 저장에 실패했습니다/);

  await screen.click(screen.tree, "임시 저장");
  assert.doesNotMatch(screen.html(), /임시 저장됨/);
  assert.match(screen.html(), /임시 저장에 실패했습니다/);

  await screen.click(screen.tree, "← 이전 화면");
  assert.deepEqual(screen.draft(10), ["60", "10", "3"]);

  storage.failWrites = false;
  await screen.click(screen.tree, "임시 저장");
  assert.doesNotMatch(screen.html(), /임시 저장에 실패했습니다/);
  assert.match(screen.html(), /임시 저장됨/);
});

test("without draft input, exercise removal and completion keep their existing flow", async () => {
  const remaining = workout([initialWorkout().exercises[1]]);
  const screen = await openScreen({ api: { removeExercise: async () => remaining } });
  await screen.fillDraft(10, "60", "10", "3");

  await screen.click(screen.card(10), "종목 삭제");
  assert.equal(screen.card(10), undefined);
  assert.equal(screen.stored().setPlans[10], undefined);

  await screen.click(screen.tree, "운동 완료");
  assert.deepEqual(screen.calls.filter((call) => call.name === "completeWorkout").map((call) => call.args), [[1]]);
  assert.equal(screen.storage.getItem(DRAFT_KEY), null);
});

test("a completed workout is shown as completed even when its temporary save cannot be removed", async () => {
  const storage = memoryStorage();
  const screen = await openScreen({ storage });
  storage.failRemoves = true;

  await screen.click(screen.tree, "운동 완료");

  assert.deepEqual(screen.calls.filter((call) => call.name === "completeWorkout").map((call) => call.args), [[1]]);
  assert.equal(screen.button(screen.tree, "운동 완료"), undefined);
  assert.equal(screen.card(10), undefined);
  assert.match(screen.html(), /운동은 완료됐지만 브라우저에 남은 임시 저장 입력을 지우지 못했습니다/);
});
