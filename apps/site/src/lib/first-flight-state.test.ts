import { describe, expect, it } from 'vitest';
import {
  FIRST_FLIGHT_STORAGE_KEY,
  dismissFirstFlight,
  emptyFirstFlightState,
  firstFlightProgress,
  isFirstFlightComplete,
  markFirstFlightStep,
  parseFirstFlightState,
  resetFirstFlight,
  serializeFirstFlightState,
  type FirstFlightState,
} from './first-flight-state';

describe('first-flight-state', () => {
  it('空值和坏 JSON 都退回空状态', () => {
    expect(parseFirstFlightState(null)).toEqual(emptyFirstFlightState());
    expect(parseFirstFlightState('')).toEqual(emptyFirstFlightState());
    expect(parseFirstFlightState('{')).toEqual(emptyFirstFlightState());
    expect(parseFirstFlightState('null')).toEqual(emptyFirstFlightState());
    expect(parseFirstFlightState('[]')).toEqual(emptyFirstFlightState());
  });

  it('版本不对或未知步骤都过滤掉', () => {
    const state = parseFirstFlightState(
      JSON.stringify({ version: 2, done: ['find'], dismissed: true }),
    );
    expect(state).toEqual(emptyFirstFlightState());

    const mixed = parseFirstFlightState(
      JSON.stringify({ version: 1, done: ['challenge', 'nope', 'find', 'find'], dismissed: 1 }),
    );
    expect(mixed.done).toEqual(['find', 'challenge']);
    expect(mixed.dismissed).toBe(false);
  });

  it('步骤按固定顺序归一化，重复标记不重复计数', () => {
    let state = emptyFirstFlightState();
    state = markFirstFlightStep(state, 'challenge');
    state = markFirstFlightStep(state, 'find');
    state = markFirstFlightStep(state, 'find');
    expect(state.done).toEqual(['find', 'challenge']);
    expect(firstFlightProgress(state)).toBe(2);
  });

  it('三步完成才 complete，reset 回到空状态', () => {
    let state: FirstFlightState = emptyFirstFlightState();
    expect(isFirstFlightComplete(state)).toBe(false);
    for (const step of ['find', 'overlap', 'challenge'] as const) {
      state = markFirstFlightStep(state, step);
    }
    expect(isFirstFlightComplete(state)).toBe(true);
    expect(firstFlightProgress(state)).toBe(3);
    expect(resetFirstFlight()).toEqual(emptyFirstFlightState());
  });

  it('dismiss 幂等，序列化后能原样读回', () => {
    let state = markFirstFlightStep(emptyFirstFlightState(), 'overlap');
    state = dismissFirstFlight(state);
    state = dismissFirstFlight(state);
    expect(state.dismissed).toBe(true);
    expect(parseFirstFlightState(serializeFirstFlightState(state))).toEqual(state);
  });

  it('存储键带版本，避免旧数据结构串味', () => {
    expect(FIRST_FLIGHT_STORAGE_KEY).toBe('wc-first-flight-v1');
  });
});
