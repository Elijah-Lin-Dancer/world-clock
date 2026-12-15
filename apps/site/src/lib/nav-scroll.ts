/**
 * 小屏导航「还能往哪边滑」的纯函数。
 *
 * 单独拿出来是因为滚动状态不好在 DOM 测试里复现：这里只做三段判断，
 * 组件脚本负责把结果写到 `data-more`，渐隐与箭头交给 CSS。
 */
export type NavMore = 'none' | 'right' | 'left' | 'both';

/** 容差：1–2px 的亚像素误差不该让箭头闪一下。 */
const SLACK = 2;

export function navMore(scrollLeft: number, scrollWidth: number, clientWidth: number): NavMore {
  const max = Math.max(0, scrollWidth - clientWidth);
  if (max <= SLACK) return 'none';
  const atStart = scrollLeft <= SLACK;
  const atEnd = max - scrollLeft <= SLACK;
  if (atStart) return 'right';
  if (atEnd) return 'left';
  return 'both';
}