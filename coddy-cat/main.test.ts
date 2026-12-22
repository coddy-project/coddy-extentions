import { test, expect } from "vitest";
import { activate } from "../test/runtime";
import * as coddyCat from "./main.js";

test("coddy-cat activates with its shipped manifest", async () => {
  await activate("coddy-cat");
});

test("coddy cat walks only during working activities and stays inside the status text", () => {
  for (const activity of [
    "thinking",
    "writing",
    "tool",
    "waiting",
    "preparing",
  ]) {
    expect(coddyCat.shouldWalk({ turnActive: true, activity })).toBe(true);
  }
  expect(coddyCat.shouldWalk({ turnActive: false, activity: "thinking" })).toBe(
    false,
  );
  expect(coddyCat.shouldWalk({ turnActive: true, activity: "idle" })).toBe(
    false,
  );
  expect(
    coddyCat.shouldWalk({
      turnActive: true,
      activity: "tool",
      permissionPending: true,
    }),
  ).toBe(false);
  expect(
    coddyCat.shouldWalk({
      turnActive: true,
      activity: "thinking",
      questionPending: true,
    }),
  ).toBe(false);

  const placed = coddyCat.placeCat({
    statusRect: { top: 500, bottom: 521 },
    trackRect: { left: 100, right: 900 },
    viewportRect: { top: 100, bottom: 800 },
    viewportWidth: 1280,
    viewportHeight: 800,
    catWidth: 24,
    catHeight: 12,
  });
  expect(placed).toEqual({ top: 487, minX: 100, maxX: 876 });
  expect(placed.maxX + 24).toBeLessThanOrEqual(900);
  expect(
    coddyCat.placeCat({
      statusRect: { top: 500, bottom: 521 },
      trackRect: { left: 100, right: 120 },
      viewportRect: { top: 100, bottom: 800 },
      viewportWidth: 1280,
      viewportHeight: 800,
      catWidth: 24,
      catHeight: 12,
    }),
  ).toBeNull();

  expect(coddyCat.chooseRestAction("thinking", 0)).toBe("sit");
  expect(coddyCat.chooseRestAction("thinking", 0, "sit")).toBe("groom");
  expect(coddyCat.restDurationMs("sit", 0)).toBe(900);
  expect(coddyCat.restDurationMs("doze", 1)).toBe(2800);
});

test("coddy cat hides outside the session route but tolerates hosts without route info", () => {
  expect(
    coddyCat.isChatRoute({ branch: "session", sessionId: "s1" }),
  ).toBe(true);
  for (const branch of [
    "settings",
    "history",
    "scheduler",
    "statistics",
    "docs",
    "swarm",
    "draft",
    "none",
  ]) {
    expect(coddyCat.isChatRoute({ branch, sessionId: null })).toBe(false);
  }
  expect(coddyCat.isChatRoute(null)).toBe(true);
  expect(coddyCat.isChatRoute({})).toBe(true);
});

test("coddy cat pose frames are compact 24x12 sprites with closed-eye sleep and blink", () => {
  for (const [pose, count] of Object.entries(
    coddyCat.CAT_POSE_FRAME_COUNTS as Record<string, number>,
  )) {
    for (let frame = 0; frame < count; frame++) {
      const rows = coddyCat.composeCat(pose, frame, false);
      expect(rows).toHaveLength(12);
      for (const row of rows) expect(row).toHaveLength(24);
    }
  }
  expect(coddyCat.composeCat("walk", 0, true)).not.toEqual(
    coddyCat.composeCat("walk", 0, false),
  );
  expect(coddyCat.composeCat("doze", 0, true)).toEqual(
    coddyCat.composeCat("doze", 0, false),
  );
  expect(coddyCat.composeCat("look", 0, false)).toEqual(
    coddyCat.composeCat("walk", 0, false),
  );
  expect(coddyCat.poseFrameIndex("groom", 155)).toBe(1);
  expect(coddyCat.poseFrameIndex("stretch", 300)).toBe(1);
  expect(coddyCat.poseFrameIndex("sit", 9999)).toBe(0);
});

test("coddy cat routine walks, rests, avoids repeats and notices activity changes", () => {
  const zero = () => 0;
  let routine = coddyCat.createRoutine(0, zero);
  expect(routine.action).toBe("walk");
  expect(routine.nextRestAt).toBe(1300);
  routine = coddyCat.advanceRoutine(routine, 500, "thinking", {}, zero);
  expect(routine.action).toBe("walk");
  expect(routine.lastActivity).toBe("thinking");

  routine = coddyCat.advanceRoutine(routine, 1300, "thinking", {}, zero);
  expect(routine.action).toBe("sit");
  expect(routine.until).toBe(2200);
  expect(routine.nextRestAt).toBe(3900);
  routine = coddyCat.advanceRoutine(routine, 2200, "thinking", {}, zero);
  expect(routine.action).toBe("walk");
  routine = coddyCat.advanceRoutine(routine, 3900, "thinking", {}, zero);
  expect(routine.action).toBe("groom");

  let noticed = coddyCat.createRoutine(0, zero);
  noticed = coddyCat.advanceRoutine(noticed, 0, "thinking", {}, zero);
  noticed = coddyCat.advanceRoutine(noticed, 800, "tool", {}, zero);
  expect(noticed.action).toBe("look");
  expect(noticed.until).toBe(1180);
  noticed = coddyCat.advanceRoutine(noticed, 900, "tool", {}, zero);
  expect(noticed.action).toBe("look");
  noticed = coddyCat.advanceRoutine(noticed, 1180, "tool", {}, zero);
  expect(noticed.action).toBe("walk");
  noticed = coddyCat.advanceRoutine(noticed, 1200, "writing", {}, zero);
  expect(noticed.action).toBe("walk");

  let guarded = coddyCat.createRoutine(0, zero);
  guarded = coddyCat.advanceRoutine(
    guarded,
    1300,
    "thinking",
    { canRest: false, canNotice: false },
    zero,
  );
  expect(guarded.action).toBe("walk");
  expect(guarded.nextRestAt).toBe(1300);
});
