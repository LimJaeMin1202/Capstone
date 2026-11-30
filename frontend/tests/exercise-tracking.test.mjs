import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

function importSource(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import("data:text/javascript;charset=utf-8," + encodeURIComponent(outputText));
}

const [{ analyzePose, judgeLevel }, { ExerciseSession }] = await Promise.all([
  importSource("../src/utils/pose.ts"),
  importSource("../src/utils/exerciseSession.ts"),
]);
const exercises = JSON.parse(readFileSync(new URL("../../backend/src/main/resources/exercises.json", import.meta.url), "utf8"));
const front = exercises.find((exercise) => exercise.id === "seated-front-raise");
const plank = exercises.find((exercise) => exercise.id === "kneeling-plank");

function side(angle, sideName = "left") {
  const points = Array.from({ length: 17 }, () => ({ x: 0, y: 0, score: 0 }));
  const start = sideName === "left" ? [11, 5, 7] : [12, 6, 8];
  const radians = angle * Math.PI / 180;
  for (const [index, [x, y]] of [
    [start[0], [0, 100]], [start[1], [0, 0]],
    [start[2], [100 * Math.sin(radians), 100 * Math.cos(radians)]],
  ]) points[index] = { x, y, score: 0.99 };
  return points;
}

function observe(session, input, time) {
  return session.observe(analyzePose(input, front, session.activeSide), time);
}

test("the original three-joint, best-visible-side front raise judgment is restored", () => {
  for (const [angle, expected] of [[59, "fail"], [60, "success"], [89, "success"], [90, "perfect"]]) {
    assert.equal(analyzePose(side(angle), front).best?.level, expected);
  }
  const leftHidden = side(70);
  leftHidden[11].score = 0.29;
  assert.equal(analyzePose(leftHidden, front).best, null);
  assert.equal(analyzePose(side(70, "right"), front, "left").best?.side, "right");
});

test("all exercise angles follow the original common comparison direction", () => {
  for (const exercise of exercises) {
    if (exercise.id === "kneeling-plank") continue;
    const increasing = exercise.normalTarget > exercise.restAngle;
    const allowed = exercise.allowedTarget;
    const normal = exercise.normalTarget;
    assert.equal(judgeLevel(normal, exercise), "perfect", exercise.id);
    assert.equal(judgeLevel(allowed, exercise) !== "fail", true, exercise.id);
    const outside = increasing ? allowed - 1 : allowed + 1;
    if (increasing ? outside < normal : outside > normal) {
      assert.equal(judgeLevel(outside, exercise), "fail", exercise.id);
    }
  }
  for (const [angle, expected] of [[164, "fail"], [165, "success"], [179, "success"], [180, "perfect"]]) {
    assert.equal(judgeLevel(angle, plank), expected);
  }
});

test("the old elapsed-time hold completes despite a brief missing measurement", () => {
  const session = new ExerciseSession("rep", 2, 0);
  assert.equal(observe(session, side(70), 0).phase, "holding");
  assert.equal(observe(session, side(70, "right"), 500).phase, "holding");
  assert.equal(observe(session, [], 1000).phase, "holding");
  assert.equal(observe(session, side(70), 2400).phase, "satisfied");
  assert.equal(session.stats(2400).goodCount, 0);
});

test("the original release confirmation counts once after measured lowering", () => {
  const session = new ExerciseSession("rep", 2, 0);
  observe(session, side(70), 0);
  observe(session, side(70), 2400);
  for (const time of [2500, 2700, 2800, 3000, 3099]) {
    assert.equal(observe(session, side(45), time).count, 0);
  }
  assert.equal(observe(session, side(45), 3100).count, 1);
  assert.equal(observe(session, side(45), 3500).count, 1);
});

test("the old behavior also confirms release after tracking disappears", () => {
  const session = new ExerciseSession("rep", 2, 0);
  observe(session, side(70), 0);
  observe(session, side(70), 2400);
  assert.equal(observe(session, [], 2500).count, 0);
  assert.equal(observe(session, [], 2900).count, 1);
  assert.equal(observe(session, [], 3300).count, 1);
});

test("recorded duration and frame ratio remain available through the current save path", () => {
  const session = new ExerciseSession("rep", 2, 0);
  observe(session, side(70), 0);
  observe(session, side(70), 1000);
  observe(session, [], 1500);
  assert.deepEqual(session.stats(2500), {
    mode: "rep", goodCount: 0, duration: 2, accuracy: 100,
    totalHoldSeconds: 1, measuredFrames: 2, totalFrames: 3,
  });
});
