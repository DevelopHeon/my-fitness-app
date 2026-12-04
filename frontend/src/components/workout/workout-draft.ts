import { Workout } from "@/lib/workout-api";

export type SetGroupDraft = {
  weightKg: string;
  reps: string;
  setCount: string;
};

export type SetPlan = {
  drafts: SetGroupDraft[];
};

export type EditingSet = {
  workoutExerciseId: number;
  setId: number;
  weightKg: string;
  reps: string;
  durationSeconds: number | null;
};

export type WorkoutDraft = {
  setPlans: Record<number, SetPlan>;
  editingSet: EditingSet | null;
};

export function emptySetGroup(): SetGroupDraft {
  return {
    weightKg: "",
    reps: "",
    setCount: "",
  };
}

export function createPlan(): SetPlan {
  return {
    drafts: [emptySetGroup()],
  };
}

let lastDraftWriteFailed = false;
const draftStorageListeners = new Set<() => void>();

function recordDraftWrite(succeeded: boolean) {
  if (lastDraftWriteFailed === !succeeded) return;
  lastDraftWriteFailed = !succeeded;
  draftStorageListeners.forEach((listener) => listener());
}

export function subscribeDraftStorage(listener: () => void) {
  draftStorageListeners.add(listener);
  return () => {
    draftStorageListeners.delete(listener);
  };
}

export function isDraftStorageFailed() {
  return lastDraftWriteFailed;
}

function workoutDraftStorageKey(workoutId: number) {
  return "my-fitness:workout-draft:" + workoutId;
}

function stringOrEmpty(value: unknown) {
  return typeof value === "string" ? value : "";
}

function restoreSetPlan(stored: unknown): SetPlan {
  const drafts = (stored as { drafts?: unknown } | undefined)?.drafts;
  if (!Array.isArray(drafts)) return createPlan();

  const restored = drafts
    .filter(
      (draft): draft is Record<string, unknown> =>
        Boolean(draft) && typeof draft === "object",
    )
    .map((draft) => ({
      weightKg: stringOrEmpty(draft.weightKg),
      reps: stringOrEmpty(draft.reps),
      setCount: stringOrEmpty(draft.setCount),
    }));
  return restored.length > 0 ? { drafts: restored } : createPlan();
}

// 서버에서 조회한 Workout에 아직 존재하는 세트의 수정 입력만 복원한다.
function restoreEditingSet(
  workout: Workout,
  stored: unknown,
): EditingSet | null {
  if (!stored || typeof stored !== "object") return null;
  const candidate = stored as Record<string, unknown>;
  if (
    typeof candidate.weightKg !== "string" ||
    typeof candidate.reps !== "string"
  ) {
    return null;
  }

  const entry = workout.exercises.find(
    (item) => item.id === candidate.workoutExerciseId,
  );
  const set = entry?.sets.find((item) => item.id === candidate.setId);
  if (!entry || !set) return null;

  return {
    workoutExerciseId: entry.id,
    setId: set.id,
    weightKg: candidate.weightKg,
    reps: candidate.reps,
    durationSeconds: set.durationSeconds,
  };
}

export function emptyWorkoutDraft(workout: Workout): WorkoutDraft {
  return {
    setPlans: Object.fromEntries(
      workout.exercises.map((entry) => [entry.id, createPlan()]),
    ),
    editingSet: null,
  };
}

export function restoreWorkoutDraft(workout: Workout): WorkoutDraft {
  const fallback = emptyWorkoutDraft(workout);
  if (typeof window === "undefined") return fallback;

  try {
    const raw = window.localStorage.getItem(
      workoutDraftStorageKey(workout.id),
    );
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as {
      setPlans?: Record<string, unknown>;
      editingSet?: unknown;
    } | null;
    if (!parsed || typeof parsed !== "object") return fallback;

    return {
      setPlans: Object.fromEntries(
        workout.exercises.map((entry) => [
          entry.id,
          restoreSetPlan(parsed.setPlans?.[String(entry.id)]),
        ]),
      ),
      editingSet: restoreEditingSet(workout, parsed.editingSet),
    };
  } catch {
    return fallback;
  }
}

/** 브라우저 저장 성공 여부를 반환하고 구독자에게 알린다. 실패해도 화면의 입력은 호출자가 유지한다. */
export function persistWorkoutDraft(
  workoutId: number,
  draft: WorkoutDraft,
) {
  if (typeof window === "undefined") return true;

  try {
    window.localStorage.setItem(
      workoutDraftStorageKey(workoutId),
      JSON.stringify({
        setPlans: draft.setPlans,
        ...(draft.editingSet ? { editingSet: draft.editingSet } : {}),
        savedAt: new Date().toISOString(),
      }),
    );
    recordDraftWrite(true);
    return true;
  } catch {
    recordDraftWrite(false);
    return false;
  }
}

/** 삭제 성공 여부를 반환한다. 서버 요청이 이미 성공한 뒤 호출되므로 저장소 오류로 화면 반영을 중단하지 않는다. */
export function clearStoredWorkoutDraft(workoutId: number) {
  if (typeof window === "undefined") return true;
  try {
    window.localStorage.removeItem(workoutDraftStorageKey(workoutId));
    return true;
  } catch {
    return false;
  }
}
