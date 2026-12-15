import { describe, expect, it } from 'vitest';
import { dragStarted } from './nav-drag';

describe('dragStarted', () => {
  it('轻微抖动不算拖拽', () => {
    expect(dragStarted(100, 100, 103, 103)).toBe(false);
  });

  it('走过阈值才算拖拽', () => {
    expect(dragStarted(100, 100, 106, 100)).toBe(true);
    expect(dragStarted(100, 100, 100, 94)).toBe(true);
  });

  it('斜向位移按直线距离算', () => {
    expect(dragStarted(100, 100, 104, 103, 6)).toBe(false);
    expect(dragStarted(100, 100, 105, 104, 6)).toBe(true);
  });
});