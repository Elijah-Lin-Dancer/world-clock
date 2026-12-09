/**
 * 3D 地球：cobe 的封装层。
 *
 * 为什么单独一个文件而不是塞进 ClockApp：
 * 1. 它必须能被**动态 import** 打成独立 chunk（M4 要求地球不进首屏关键路径）；
 * 2. 它不依赖任何 UI 文案、不碰 DOM 结构，只吃「城市 + 回调」，所以能在别的页面复用；
 * 3. cobe 的指针数学容易写错，集中在一处比散落在模板里好测。
 *
 * 坐标系（cobe 内部约定，别自己发明）：
 *   - location = [纬度, 经度]，单位度。纬度北正，经度东正。注意与 GeoJSON 的 [lng, lat] 相反。
 *   - phi    = 绕 y 轴（地轴）的旋转角，越大地球向左转（视线看到更靠东的经度）
 *   - theta  = 俯仰角，正数把北极转向观察者
 */
import createGlobe, { type Globe } from 'cobe';

export interface GlobeCity {
  /** 稳定 id，用于 CSS Anchor 变量名（只能含 [a-z0-9-]） */
  readonly id: string;
  readonly zone: string;
  readonly city: string;
  readonly lat: number;
  readonly lng: number;
  /** [r, g, b]，0–1 */
  readonly color: readonly [number, number, number];
}

export interface GlobeHandle {
  /** 更新城市；传 null 表示该槽位暂无城市 */
  setCities(cities: readonly (GlobeCity | null)[]): void;
  /** 视角对准这些城市的中点 */
  focus(cities: readonly GlobeCity[]): void;
  /**
   * 取某个城市的「锚点元素」——cobe 每帧更新它的 `left/top` 百分比，
   * 把标签作为子元素塞进去，位置就自动跟随，不需要 CSS `anchor()`。
   *
   * 为什么做成方法而不是单独 export：Rollup 会把动态 import 模块里
   * 「只通过属性访问」的具名导出摇掉（实测 `anchorFor` 直接消失，运行时报
   * undefined）。挂在 handle 上就不会有这个问题。
   */
  anchor(id: string): HTMLElement | null;
  destroy(): void;
}

interface Options {
  /** 用户点了球上的城市标签 */
  onPick?: (slot: number) => void;
  reducedMotion?: boolean;
}

/*
 * 不做持续自转：用户刚选完城市，球就把那座城市转走，是很差的手感
 *（标签会跟着转到背面消失）。改成 ±1.2° 的缓慢摆动——球是「活的」，
 * 但城市永远停在原处。真正的旋转交给用户拖动。
 */
const WOBBLE_AMPLITUDE = 0.021; // ≈1.2°
const WOBBLE_PERIOD_MS = 11_000;
const DRAG_DECAY = 0.93;

const toRad = (deg: number): number => (deg * Math.PI) / 180;

/**
 * 经度的环形平均。
 * 北京 116° 与洛杉矶 -118° 的算术平均是 -1°（大西洋），
 * 但两城实际只隔 126°（跨太平洋），环形平均给出 179°（日界线附近）——那才是短弧。
 */
function circularMeanLng(lngs: readonly number[]): number {
  let x = 0;
  let y = 0;
  for (const lng of lngs) {
    x += Math.cos(toRad(lng));
    y += Math.sin(toRad(lng));
  }
  return (Math.atan2(y, x) * 180) / Math.PI;
}

/**
 * 经度 → phi（让该经度正对镜头）。
 *
 * 这是**实测**出来的，不是推导的：在赤道放 9 个标记（间隔 40°），
 * 按候选公式扫 phi，然后读每个标记的屏幕位置 `left` 和 `--cobe-visible-*`——
 * 只有「left≈50% 且可见」才算真的正对镜头，否则只是背面的投影重合。
 *
 * 结论：`centerLng = 270° − phi`，即 `phi = 3π/2 − lng`，**1:1 负相关**。
 * 中间踩过两次坑：
 *   1. 只看 left≈50% 会被 180° 周期骗到，把「背面重合」当成正面，推出错误的 2:1；
 *   2. 用 `-lng + π` 会让球稳定偏掉一个半球——正对着太平洋给用户看。
 * 用 6 个经度（0/40/80/116.4/160/−120）复验，6/6 落在 50%。
 */
function phiForLng(lng: number): number {
  return (3 * Math.PI) / 2 - toRad(lng);
}

export function mountGlobe(canvas: HTMLCanvasElement, options: Options = {}): GlobeHandle {
  const host = canvas.parentElement;
  if (!host) throw new Error('globe: canvas 必须有父容器');

  let cities: readonly (GlobeCity | null)[] = [null, null];
  let basePhi = phiForLng(105);
  let theta = 0.24;
  let velocity = 0;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const animate = !options.reducedMotion;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : 0;
  let width = 0;
  let height = 0;
  let destroyed = false;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const markersOf = (list: readonly (GlobeCity | null)[]) =>
    list
      .filter((c): c is GlobeCity => c !== null)
      .map((c) => ({
        location: [c.lat, c.lng] as [number, number],
        size: 0.032,
        color: [c.color[0], c.color[1], c.color[2]] as [number, number, number],
        id: c.id,
      }));

  const arcsOf = (list: readonly (GlobeCity | null)[]) => {
    const [a, b] = list;
    if (!a || !b) return [];
    return [
      {
        from: [a.lat, a.lng] as [number, number],
        to: [b.lat, b.lng] as [number, number],
        color: [0.18, 0.9, 0.77] as [number, number, number],
        id: 'link',
      },
    ];
  };

  // 尺寸取父容器：canvas 自己 width/height 属性由 cobe 管，这里只管 CSS 尺寸
  const measure = (): void => {
    const rect = host.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
  };
  measure();

  const globe: Globe = createGlobe(canvas, {
    devicePixelRatio: dpr,
    width,
    height,
    phi: basePhi,
    theta,
    dark: 1,
    diffuse: 1.45,
    mapSamples: 40000,
    mapBrightness: 27,
    mapBaseBrightness: 0,
    baseColor: [0.025, 0.036, 0.048],
    markerColor: [0.18, 0.9, 0.77],
    glowColor: [0.05, 0.075, 0.095],
    markers: markersOf(cities),
    arcs: arcsOf(cities),
    arcWidth: 0.42,
    arcHeight: 0.26,
    markerElevation: 0.01,
  } as Parameters<typeof createGlobe>[1]);

  /*
   * cobe 的 vanilla 版**没有 onRender**（那是 React 封装的 API），
   * 它只在 `update()` 被调用时重绘一帧。所以自转必须自己驱动 rAF：
   * 每帧算出新的 phi/theta，再 update 回去。漏了这一步，球就是个静止的贴图。
   */
  let raf = 0;
  let running = false;

  const frame = (): void => {
    if (destroyed || !running) return;
    if (!dragging) {
      basePhi += velocity;
      velocity *= DRAG_DECAY;
    }
    const wobble = animate
      ? Math.sin(((performance.now() - startedAt) / WOBBLE_PERIOD_MS) * Math.PI * 2) *
        WOBBLE_AMPLITUDE
      : 0;
    globe.update({ phi: basePhi + wobble, theta });
    raf = requestAnimationFrame(frame);
  };

  const start = (): void => {
    if (running) return;
    running = true;
    raf = requestAnimationFrame(frame);
  };
  const stop = (): void => {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  const resize = (): void => {
    const prevW = width;
    const prevH = height;
    measure();
    if (width !== prevW || height !== prevH) {
      globe.update({ width, height });
    }
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);


  const onPointerDown = (event: PointerEvent): void => {
    dragging = true;
    velocity = 0;
    lastX = event.clientX;
    lastY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!dragging) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    // 灵敏度跟球体实际大小挂钩：小球拖同样的像素应该转更多角度
    const k = 2.6 / Math.max(width, 260);
    basePhi += dx * k;
    velocity = dx * k;
    theta = Math.max(-1.15, Math.min(1.15, theta + dy * k * 0.62));
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    canvas.style.cursor = 'grab';
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  };

  canvas.style.cursor = 'grab';
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  // 标签用 CSS Anchor 绑到 marker 上；点到标签时回调，由外部打开选择器
  const onLabelClick = (event: Event): void => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-globe-slot]');
    if (!target) return;
    const slot = Number(target.dataset.globeSlot);
    if (Number.isInteger(slot)) options.onPick?.(slot);
  };
  host.addEventListener('click', onLabelClick);

  const onVisibility = (): void => {
    if (document.hidden) {
      stop();
    } else {
      start();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  return {
    anchor(id) {
      const scope = canvas.parentElement;
      if (!scope) return null;
      const key = `--cobe-${id}`;
      for (const el of scope.querySelectorAll<HTMLElement>('div')) {
        if (getComputedStyle(el).anchorName === key) return el;
      }
      return null;
    },
    setCities(next) {
      cities = next;
      globe.update({ markers: markersOf(next), arcs: arcsOf(next) });
      // 有新城市时把镜头带过去，否则用户看到的可能是个背面地球
      const present = next.filter((c): c is GlobeCity => c !== null);
      if (present.length > 0) {
        // 两城经度差超过 180° 时取「跨日界线」的中点，否则球会转到两城之间的背面
        const lngs = present.map((c) => c.lng);
        const midLng = circularMeanLng(lngs);
        basePhi = phiForLng(midLng);
        velocity = 0;
      }
    },
    focus(list) {
      if (list.length === 0) return;
      basePhi = phiForLng(circularMeanLng(list.map((c) => c.lng)));
      velocity = 0;
    },
    destroy() {
      destroyed = true;
      stop();
      io.disconnect();
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      host.removeEventListener('click', onLabelClick);
      document.removeEventListener('visibilitychange', onVisibility);
      globe.destroy();
    },
  };
}
