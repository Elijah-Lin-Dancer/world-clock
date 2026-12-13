/**
 * 首航清单的纯状态层。
 *
 * 只做三件事：解析 localStorage、标记步骤、判断完成。
 * DOM、动画、导航都不在这里，方便在 Node 里跑单元测试。
 */

export const FIRST_FLIGHT_STEPS = ['find', 'overlap', 'challenge'] as const;
export type FirstFlightStep = (typeof FIRST_FLIGHT_STEPS)[number];

export const FIRST_FLIGHT_STORAGE_KEY = 'wc-first-flight-v1';
export const FIRST_FLIGHT_TOTAL = FIRST_FLIGHT_STEPS.length;

export interface FirstFlightState {
  version: 1;
  done: FirstFlightStep[];
  /** 用户主动关过面板；不再自动弹出，但药丸入口还在。 */
  dismissed: boolean;
}

function isStep(value: unknown): value is FirstFlightStep {
  return typeof value === 'string' && (FIRST_FLIGHT_STEPS as readonly string[]).includes(value);
}

export function emptyFirstFlightState(): FirstFlightState {
  return { version: 1, done: [], dismissed: false };
}

/**
 * 宽进严出：任何坏数据都退回空状态，绝不让一个坏 JSON 把首航卡死。
 * 步骤按固定顺序归一化，外部写入的顺序不会影响进度显示。
 */
export function parseFirstFlightState(raw: string | null | undefined): FirstFlightState {
  if (!raw) return emptyFirstFlightState();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyFirstFlightState();
  }
  if (!parsed || typeof parsed !== 'object') return emptyFirstFlightState();
  const data = parsed as { version?: unknown; done?: unknown; dismissed?: unknown };
  if (data.version !== 1) return emptyFirstFlightState();
  const done = new Set(
    Array.isArray(data.done) ? data.done.filter(isStep) : [],
  );
  return {
    version: 1,
    done: FIRST_FLIGHT_STEPS.filter((step) => done.has(step)),
    dismissed: data.dismissed === true,
  };
}

export function serializeFirstFlightState(state: FirstFlightState): string {
  return JSON.stringify(state);
}

export function markFirstFlightStep(
  state: FirstFlightState,
  step: FirstFlightStep,
): FirstFlightState {
  if (state.done.includes(step)) return state;
  const done = FIRST_FLIGHT_STEPS.filter((item) => item === step || state.done.includes(item));
  return { ...state, done };
}

export function dismissFirstFlight(state: FirstFlightState): FirstFlightState {
  if (state.dismissed) return state;
  return { ...state, dismissed: true };
}

export function resetFirstFlight(): FirstFlightState {
  return emptyFirstFlightState();
}

export function firstFlightProgress(state: FirstFlightState): number {
  return state.done.length;
}

export function isFirstFlightComplete(state: FirstFlightState): boolean {
  return state.done.length === FIRST_FLIGHT_TOTAL;
}
