/**
 * GLSL 源码防回归：TS 合法但 GLSL 非法的写法在编译期才能发现，
 * 而编译失败只发生在用户浏览器里（ready.catch 吞掉后页面降级成静态提示），
 * vitest 没有真 GPU 编译这一步 —— 所以用正则把已知坑钉在这里。
 *
 * 历史事故：mix(a, b, c,) 的尾逗号让 shader 编译失败，球体整颗消失，
 * 页面静默降级 —— 本地 build 与 astro check 都拦不住这种错。
 */
import { describe, expect, it } from 'vitest';
import { FRAG } from './globe';

describe('globe shader 源码', () => {
  it('不含尾逗号（GLSL 非法，TS 合法——曾让球体静默消失）', () => {
    expect(FRAG).not.toMatch(/,\s*\)/);
  });

  it('关键 uniform 仍存在（重命名会静默断掉渲染）', () => {
    for (const uniform of ['uRes', 'uCam', 'uSun', 'uMap']) {
      expect(FRAG).toContain(uniform);
    }
  });
});
