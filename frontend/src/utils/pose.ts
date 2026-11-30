import type { Keypoint } from "@tensorflow-models/pose-detection";
import type { Exercise } from "../types/exercise";

// bac88a8 이전의 각도 판정: 추가 관절 검사 없이 양쪽 중 더 잘한 쪽을 사용한다.
const JOINT_INDEX: Record<string, { left: number; right: number }> = {
  어깨: { left: 5, right: 6 },
  팔꿈치: { left: 7, right: 8 },
  손목: { left: 9, right: 10 },
  고관절: { left: 11, right: 12 },
  무릎: { left: 13, right: 14 },
  발목: { left: 15, right: 16 },
};

export const MIN_KEYPOINT_SCORE = 0.3;
const UNAVAILABLE: Record<string, string> = {
  "seated-ankle-pump": "발끝 움직임을 측정할 수 없어 자동 집계를 준비 중이에요.",
  "standing-hip-extension": "다리를 뒤로 뻗는 방향을 확인하는 자동 판정을 준비 중이에요.",
  "assisted-calf-raise": "발뒤꿈치 상승과 복귀를 확인하는 자동 판정을 준비 중이에요.",
};
export type Side = "left" | "right";
export type Level = "perfect" | "success" | "fail";

export function isVisibleKeypoint(point: Keypoint | undefined): point is Keypoint {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && (point.score ?? 0) >= MIN_KEYPOINT_SCORE;
}

export function calcAngle(a: Keypoint, b: Keypoint, c: Keypoint): number {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const dot = abx * cbx + aby * cby;
  const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
  if (mag === 0) return 0;
  const cos = Math.max(-1, Math.min(1, dot / mag));
  return Math.round((Math.acos(cos) * 180) / Math.PI);
}

export function judgeLevel(angle: number, exercise: Exercise): Level {
  // 이전 방식으로 복구하되, 이미 확인된 플랭크의 180° 역방향 오류는 방지한다.
  const increasing = exercise.id === "kneeling-plank" || exercise.normalTarget > exercise.restAngle;
  if (increasing) {
    if (angle >= exercise.normalTarget) return "perfect";
    return angle >= exercise.allowedTarget ? "success" : "fail";
  }
  if (angle <= exercise.normalTarget) return "perfect";
  return angle <= exercise.allowedTarget ? "success" : "fail";
}

export function getTrackingUnavailableReason(exercise: Exercise): string | null {
  if (Object.hasOwn(UNAVAILABLE, exercise.id)) return UNAVAILABLE[exercise.id];
  return [exercise.jointA, exercise.jointB, exercise.jointC].every((joint) => JOINT_INDEX[joint])
    ? null : "이 운동에 필요한 관절은 자동으로 측정할 수 없어요.";
}

export interface SideResult {
  side: Side;
  angle: number;
  level: Level;
}

export interface PoseAnalysis {
  left: SideResult | null;
  right: SideResult | null;
  best: SideResult | null;
  activeSide: Side | null;
  released: boolean;
  hint: string | null;
}

function angleForSide(points: Keypoint[], exercise: Exercise, side: Side): number | null {
  const a = JOINT_INDEX[exercise.jointA];
  const b = JOINT_INDEX[exercise.jointB];
  const c = JOINT_INDEX[exercise.jointC];
  if (!a || !b || !c) return null;
  const pa = points[a[side]];
  const pb = points[b[side]];
  const pc = points[c[side]];
  return isVisibleKeypoint(pa) && isVisibleKeypoint(pb) && isVisibleKeypoint(pc)
    ? calcAngle(pa, pb, pc) : null;
}

export function analyzePose(points: Keypoint[], exercise: Exercise, _lockedSide: Side | null = null): PoseAnalysis {
  void _lockedSide;
  if (getTrackingUnavailableReason(exercise)) {
    return { left: null, right: null, best: null, activeSide: null, released: false, hint: null };
  }
  const leftAngle = angleForSide(points, exercise, "left");
  const rightAngle = angleForSide(points, exercise, "right");
  const left: SideResult | null = leftAngle === null ? null
    : { side: "left", angle: leftAngle, level: judgeLevel(leftAngle, exercise) };
  const right: SideResult | null = rightAngle === null ? null
    : { side: "right", angle: rightAngle, level: judgeLevel(rightAngle, exercise) };
  const rank: Record<Level, number> = { perfect: 2, success: 1, fail: 0 };
  const best = left && right ? (rank[left.level] >= rank[right.level] ? left : right) : left ?? right;
  return {
    left, right, best, activeSide: best?.side ?? null,
    released: best?.level === "fail",
    hint: null,
  };
}
