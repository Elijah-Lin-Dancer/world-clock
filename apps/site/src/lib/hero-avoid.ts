/**
 * 首页 hero 文案区（kicker + 标题 + 副标题）的屏幕矩形。
 *
 * 为什么单独抽出来：首页与二级页的球体都走 `mountGlobe`，但只有首页有
 * 压在球面上的 hero 文案。标签避让需要同一套几何，两个调用点不能各写一份，
 * 否则改了一边、另一边又飘回标题上。
 *
 * 返回相对 stage 左上角的矩形；没有 hero 文案、或文案被隐藏时返回 []。
 */
export interface AvoidRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export function heroAvoidRect(root: ParentNode, stage: HTMLElement): AvoidRect[] {
  const copy = root.querySelector<HTMLElement>('.hero-copy');
  if (!copy) return [];
  const title = copy.querySelector<HTMLElement>('h1')?.getBoundingClientRect();
  const sub = copy.querySelector<HTMLElement>('.hero-sub')?.getBoundingClientRect();
  if (!title || !sub || title.width === 0 || sub.width === 0) return [];

  const kicker = copy.querySelector<HTMLElement>('.label')?.getBoundingClientRect();
  const stageRect = stage.getBoundingClientRect();
  const pad = 8;
  const top = Math.min(kicker?.top ?? title.top, title.top) - pad - stageRect.top;
  const bottom = sub.bottom + pad - stageRect.top;
  const left = Math.min(kicker?.left ?? title.left, title.left) - pad - stageRect.left;
  const right = Math.max(title.right, sub.right) + pad - stageRect.left;

  if (bottom <= 0 || right <= 0) return [];
  return [{ left, top, right, bottom }];
}