import type { ExerciseMode } from "../data/exerciseGuides";
import type { PoseAnalysis, Side } from "./pose.ts";

const PHASE_GRACE_MS = 300;
const HOLD_COMPLETION_DELAY_MS = 400;
const RELEASE_CONFIRM_MS = 400;

type Phase = "rest" | "holding" | "satisfied";
type ObservationKind = "matched" | "released" | "missing";

export interface SessionStats {
  mode: ExerciseMode;
  goodCount: number;
  duration: number;
  accuracy: number;
  totalHoldSeconds: number;
  measuredFrames: number;
  totalFrames: number;
}

// bac88a8 이전의 자세 진입→경과시간 유지→해제 확인 흐름을 현재 화면의 저장 API에 연결한다.
export class ExerciseSession {
  private mode: ExerciseMode;
  private holdSeconds: number;
  private startedAt: number;
  private phase: Phase = "rest";
  private holdStartedAt: number | null = null;
  private lastInPoseAt = 0;
  private releaseStartedAt: number | null = null;
  private lastTickAt: number | null = null;
  private accumulatedMs = 0;
  private goodFrames = 0;
  private measuredFrames = 0;
  private totalFrames = 0;
  private count = 0;

  constructor(mode: ExerciseMode, holdSeconds: number, startedAt: number) {
    this.mode = mode;
    this.holdSeconds = holdSeconds;
    this.startedAt = startedAt;
  }

  // 이전 구현은 유지 중에도 매 프레임 더 잘 보이는 쪽을 다시 고른다.
  get activeSide(): Side | null { return null; }

  observe(pose: PoseAnalysis | null, now: number) {
    const before = this.phase;
    const previousCount = this.count;
    const best = pose?.best;
    const inPose = best?.level === "success" || best?.level === "perfect";
    const kind: ObservationKind = !best ? "missing" : inPose ? "matched" : "released";

    this.totalFrames++;
    if (best) {
      this.measuredFrames++;
      if (inPose) this.goodFrames++;
    }

    if (inPose) {
      if (this.lastTickAt !== null && now > this.lastTickAt) this.accumulatedMs += now - this.lastTickAt;
      this.lastTickAt = now;
      this.lastInPoseAt = now;
    } else if (best && now - this.lastInPoseAt >= PHASE_GRACE_MS) {
      this.lastTickAt = null;
    }

    const recentlyInPose = now - this.lastInPoseAt < PHASE_GRACE_MS;
    if (this.phase === "rest") {
      this.releaseStartedAt = null;
      if (inPose) {
        this.phase = "holding";
        this.holdStartedAt = now;
      }
    } else if (this.phase === "holding") {
      this.releaseStartedAt = null;
      // 예전 동작처럼 각도 측정이 잠깐 사라져도 진입 시각을 보존한다.
      if (best && (inPose || recentlyInPose)) {
        if (now - (this.holdStartedAt ?? now) >= this.holdSeconds * 1000 + HOLD_COMPLETION_DELAY_MS) {
          this.phase = "satisfied";
        }
      } else if (best && !recentlyInPose) {
        this.resetRep();
      }
    } else if (!best || (!inPose && !recentlyInPose)) {
      if (this.releaseStartedAt === null) this.releaseStartedAt = now;
      if (now - this.releaseStartedAt >= RELEASE_CONFIRM_MS) {
        this.count++;
        this.resetRep();
      }
    } else {
      this.releaseStartedAt = null;
    }

    return {
      phase: this.phase,
      kind,
      count: this.count,
      counted: this.count > previousCount,
      started: before === "rest" && this.phase === "holding",
      completed: before === "holding" && this.phase === "satisfied",
      remainingSeconds: this.phase === "holding" && best
        ? Math.max(0, Math.ceil((this.holdSeconds * 1000 - (now - (this.holdStartedAt ?? now))) / 1000))
        : this.phase === "satisfied" && inPose ? 0 : null,
      totalHoldSeconds: Math.floor(this.accumulatedMs / 1000),
    };
  }

  stats(now: number): SessionStats {
    return {
      mode: this.mode,
      goodCount: this.count,
      duration: Math.floor(Math.max(0, now - this.startedAt) / 1000),
      accuracy: this.measuredFrames > 0 ? Math.round(this.goodFrames * 100 / this.measuredFrames) : 0,
      totalHoldSeconds: Math.floor(this.accumulatedMs / 1000),
      measuredFrames: this.measuredFrames,
      totalFrames: this.totalFrames,
    };
  }

  interrupt() {
    this.lastTickAt = null;
    this.releaseStartedAt = null;
    if (this.phase === "holding") this.resetRep();
  }

  private resetRep() {
    this.phase = "rest";
    this.holdStartedAt = null;
    this.releaseStartedAt = null;
  }
}
