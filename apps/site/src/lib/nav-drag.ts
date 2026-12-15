/**
 * 首页拖地球时，顶栏要不要让位。
 *
 * 只做「这次指针移动算不算拖拽」这一个判断：按下就立刻淡出会让单击城市
 * 也闪一下顶栏，所以必须先走过一个小阈值。阈值按屏幕像素算，触屏和鼠标
 * 用同一套——6px 足够滤掉手指的轻微抖动，又不会让拖拽显得迟钝。
 */
export function dragStarted(startX: number, startY: number, x: number, y: number, threshold = 6): boolean {
  return Math.hypot(x - startX, y - startY) >= threshold;
}