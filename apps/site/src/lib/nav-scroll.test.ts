import { describe, expect, it } from 'vitest';
import { navMore } from './nav-scroll';

describe('navMore', () => {
  it('不溢出时没有渐隐', () => {
    expect(navMore(0, 156, 156)).toBe('none');
    expect(navMore(0, 158, 156)).toBe('none');
  });

  it('停在开头：右边还有内容', () => {
    expect(navMore(0, 513, 156)).toBe('right');
  });

  it('滑到中间：两边都有内容', () => {
    expect(navMore(120, 513, 156)).toBe('both');
  });

  it('滑到末尾：只剩左边可以回去', () => {
    expect(navMore(357, 513, 156)).toBe('left');
  });

  it('亚像素误差与越界都不闪箭头', () => {
    expect(navMore(1.5, 513, 156)).toBe('right');
    expect(navMore(999, 513, 156)).toBe('left');
  });
});