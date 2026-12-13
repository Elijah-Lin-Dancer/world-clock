/**
 * GSAP 的最小按需入口。
 *
 * 不在模块顶层 import gsap：这个文件本身会被首航组件静态引用，
 * 顶层 import 会把 33 KB gzip 的 GSAP 塞进首页首屏 chunk。
 * 只有真正要播放动画时才调用 loadGsap()。
 */

export type Gsap = typeof import('gsap').gsap;

let loader: Promise<Gsap | null> | null = null;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * 返回 gsap 单例；reduced motion 或加载失败时返回 null。
 * 调用方必须把 null 当作“直接到终态”，不能当作错误。
 */
export function loadGsap(): Promise<Gsap | null> {
  if (typeof window === 'undefined' || prefersReducedMotion()) {
    return Promise.resolve(null);
  }
  if (!loader) {
    loader = import('gsap')
      .then((mod) => mod.gsap)
      .catch(() => null);
  }
  return loader;
}

/** 给 CSS 兜底用的毫秒值；reduced motion 时返回 0。 */
export function motionMs(ms: number): number {
  return prefersReducedMotion() ? 0 : ms;
}
