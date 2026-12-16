/**
 * 首页 Canvas 星空。
 *
 * 与旧的构建期 box-shadow 星空不同：星点在客户端按固定种子生成，
 * 每颗星有独立闪烁相位；鼠标/滚动视差、邻近连线和流星都在同一个 2D
 * Canvas 里完成，不引入 WebGL、粒子库或额外动画依赖。
 *
 * 性能纪律：
 * - 触屏、小视口、弱 CPU/内存进入更低星数档。
 * - reduced motion 只画一帧静态星空，不跑 rAF、不生成流星。
 * - 页面隐藏时暂停；destroy 移除全部监听与画布。
 */

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const MOUSE_AMP_PX = 10;
const SCROLL_AMP_PX = 12;

export type StarfieldTier = 'high' | 'medium' | 'low' | 'reduced';

export interface StarfieldDetectOptions {
  readonly reducedMotion?: boolean;
  readonly coarsePointer?: boolean;
  readonly cpu?: number;
  readonly memory?: number;
  readonly viewportArea?: number;
}

interface Star {
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly radius: number;
  readonly baseAlpha: number;
  readonly phase: number;
  readonly speed: number;
  readonly tint: number;
}

interface ConstellationSegment {
  readonly a: number;
  readonly b: number;
}

interface Meteor {
  x: number;
  y: number;
  readonly vx: number;
  readonly vy: number;
  life: number;
  readonly maxLife: number;
  readonly length: number;
  readonly alpha: number;
}

interface TierSpec {
  readonly starCount: number;
  readonly maxSegments: number;
  readonly meteorsEnabled: boolean;
  readonly meteorDelay: readonly [number, number];
  readonly maxMeteors: number;
}

const TIER_SPECS: Record<StarfieldTier, TierSpec> = {
  high: { starCount: 342, maxSegments: 120, meteorsEnabled: true, meteorDelay: [8_000, 15_000], maxMeteors: 1 },
  medium: { starCount: 220, maxSegments: 80, meteorsEnabled: true, meteorDelay: [12_000, 20_000], maxMeteors: 1 },
  low: { starCount: 120, maxSegments: 40, meteorsEnabled: false, meteorDelay: [0, 0], maxMeteors: 0 },
  reduced: { starCount: 180, maxSegments: 60, meteorsEnabled: false, meteorDelay: [0, 0], maxMeteors: 0 },
};

const TIER_ORDER: StarfieldTier[] = ['high', 'medium', 'low'];

/** mulberry32：纯函数、可复现，比线性同余更均匀。 */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(n: number): number {
  return Math.min(0.995, Math.max(0.005, n));
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function navigatorMemory(): number | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
}

/** 按触屏、视口面积、CPU/内存信号分档；reduced motion 直接进入静态档。 */
export function detectStarfieldTier(options: StarfieldDetectOptions = {}): StarfieldTier {
  if (options.reducedMotion) return 'reduced';

  const cpu = options.cpu ?? (typeof navigator === 'undefined' ? 4 : navigator.hardwareConcurrency ?? 4);
  const memory = options.memory ?? navigatorMemory() ?? 4;
  const area =
    options.viewportArea ??
    (typeof window === 'undefined' ? 640_000 : window.innerWidth * window.innerHeight);

  if (cpu <= 4 || memory <= 2 || area < 320_000) return 'low';
  if (options.coarsePointer || cpu <= 5 || memory <= 4) return 'medium';
  return 'high';
}

export function createStars(starCount: number, rnd: () => number): Star[] {
  const farCount = Math.round(starCount * 0.4);
  const midCount = Math.round(starCount * 0.38);
  const plan: ReadonlyArray<{ depth: number; count: number; radius: [number, number]; alpha: [number, number] }> = [
    { depth: 0.35, count: farCount, radius: [0.6, 0.9], alpha: [0.16, 0.42] },
    { depth: 0.65, count: midCount, radius: [0.9, 1.4], alpha: [0.32, 0.72] },
    { depth: 1, count: Math.max(0, starCount - farCount - midCount), radius: [1.5, 2.4], alpha: [0.55, 0.95] },
  ];

  return plan.flatMap((layer) =>
    Array.from({ length: layer.count }, () => ({
      x: clamp01(rnd()),
      y: clamp01(rnd()),
      depth: layer.depth,
      radius: layer.radius[0] + rnd() * (layer.radius[1] - layer.radius[0]),
      baseAlpha: layer.alpha[0] + rnd() * (layer.alpha[1] - layer.alpha[0]),
      phase: rnd() * TAU,
      speed: 0.6 + rnd() * 1.0,
      tint: rnd() < 0.18 ? 1 : rnd() < 0.12 ? -1 : 0,
    })),
  );
}

function segmentDistance(a: Star, b: Star, aspect: number): number {
  const dx = a.x - b.x;
  const dy = (a.y - b.y) * aspect;
  return Math.hypot(dx, dy);
}

/** 邻近连线：只看中近景，每颗星最多连两颗最近邻，线段去重并限量。 */
export function buildConstellations(
  stars: readonly Star[],
  maxSegments: number,
  aspect: number,
): ConstellationSegment[] {
  const candidates = stars
    .map((star, index) => ({ star, index }))
    .filter(({ star }) => star.depth >= 0.65);
  const edges = new Map<string, ConstellationSegment>();

  for (const { index: i, star } of candidates) {
    const nearest = candidates
      .filter(({ index: j }) => j !== i)
      .map(({ index: j, star: other }) => ({ j, distance: segmentDistance(star, other, aspect) }))
      .filter(({ distance }) => distance <= 0.24)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 2);

    for (const { j } of nearest) {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!edges.has(key)) edges.set(key, { a: Math.min(i, j), b: Math.max(i, j) });
      if (edges.size >= maxSegments) break;
    }
    if (edges.size >= maxSegments) break;
  }

  return [...edges.values()].slice(0, maxSegments);
}

function spawnMeteor(width: number, height: number, rnd: () => number): Meteor {
  const speed = 500 + rnd() * 300;
  const angle = (25 + rnd() * 20) * DEG;
  const direction = rnd() < 0.5 ? -1 : 1;
  return {
    x: rnd() * width,
    y: -height * 0.05,
    vx: Math.cos(angle) * speed * direction,
    vy: Math.sin(angle) * speed,
    life: 0,
    maxLife: 0.9 + rnd() * 0.5,
    length: 80 + rnd() * 60,
    alpha: 0.55 + rnd() * 0.25,
  };
}

function detectRuntimeTier(): StarfieldTier {
  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return detectStarfieldTier({ reducedMotion });
}

export interface StarfieldHandle {
  readonly tier: StarfieldTier;
  destroy(): void;
}

/** 在宿主元素内挂载 Canvas 星空；返回销毁句柄。 */
export function mountStarfield(
  host: HTMLElement,
  options: { readonly tier?: StarfieldTier } = {},
): StarfieldHandle {
  let canvas = host.querySelector<HTMLCanvasElement>('canvas.starfield-canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'starfield-canvas';
    canvas.dataset.role = 'starfield-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
  }

  const maybeContext = canvas.getContext('2d');
  if (!maybeContext) {
    return {
      tier: options.tier ?? 'reduced',
      destroy: () => canvas.remove(),
    };
  }
  const context = maybeContext;

  let tier = options.tier ?? detectRuntimeTier();
  let spec = TIER_SPECS[tier];
  let rnd = seededRandom(20261216);
  let stars = createStars(spec.starCount, rnd);
  let segments: ConstellationSegment[] = [];

  let width = 0;
  let height = 0;
  let destroyed = false;
  let raf = 0;
  let lastFrame = 0;
  let nextMeteorAt = 0;
  const meteors: Meteor[] = [];
  const frameSamples: number[] = [];
  let downgraded = false;

  const pointer = { x: 0, y: 0 };
  let scrollNormalized = 0;
  const parallax = { x: 0, y: 0 };
  const target = { x: 0, y: 0 };

  const resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, window.matchMedia('(pointer: coarse)').matches ? 1.5 : 2);
    width = host.clientWidth;
    height = host.clientHeight;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    segments = buildConstellations(stars, spec.maxSegments, width / Math.max(1, height));
    if (tier === 'reduced') drawFrame(0);
  };

  const starColor = (star: Star, alpha: number): string => {
    if (star.tint > 0) return `rgba(178, 208, 255, ${alpha.toFixed(3)})`;
    if (star.tint < 0) return `rgba(255, 226, 190, ${alpha.toFixed(3)})`;
    return `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
  };

  function drawFrame(now: number): void {
    context.clearRect(0, 0, width, height);

    context.lineWidth = 1;
    const segmentAlpha = tier === 'high' ? 0.1 : tier === 'medium' ? 0.08 : 0.06;
    for (const segment of segments) {
      const a = stars[segment.a];
      const b = stars[segment.b];
      const ax = a.x * width + parallax.x * a.depth * MOUSE_AMP_PX;
      const ay = a.y * height + parallax.y * a.depth * SCROLL_AMP_PX;
      const bx = b.x * width + parallax.x * b.depth * MOUSE_AMP_PX;
      const by = b.y * height + parallax.y * b.depth * SCROLL_AMP_PX;
      context.strokeStyle = `rgba(180, 205, 255, ${segmentAlpha})`;
      context.beginPath();
      context.moveTo(ax, ay);
      context.lineTo(bx, by);
      context.stroke();
    }

    for (const star of stars) {
      const twinkle = tier === 'reduced' ? 1 : 0.75 + 0.25 * Math.sin(star.phase + (now / 1000) * star.speed);
      const alpha = clamp(star.baseAlpha * twinkle, 0, 1);
      const x = star.x * width + parallax.x * star.depth * MOUSE_AMP_PX;
      const y = star.y * height + parallax.y * star.depth * SCROLL_AMP_PX;
      context.fillStyle = starColor(star, alpha);
      context.beginPath();
      context.arc(x, y, star.radius, 0, TAU);
      context.fill();
    }

    for (const meteor of meteors) {
      const speed = Math.hypot(meteor.vx, meteor.vy);
      const tailK = meteor.length / Math.max(1, speed);
      const tailX = meteor.x - meteor.vx * tailK;
      const tailY = meteor.y - meteor.vy * tailK;
      const gradient = context.createLinearGradient(meteor.x, meteor.y, tailX, tailY);
      gradient.addColorStop(0, `rgba(255, 255, 255, ${meteor.alpha.toFixed(3)})`);
      gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
      context.strokeStyle = gradient;
      context.lineWidth = 1.2;
      context.beginPath();
      context.moveTo(meteor.x, meteor.y);
      context.lineTo(tailX, tailY);
      context.stroke();
      context.fillStyle = `rgba(255, 255, 255, ${(meteor.alpha * 0.9).toFixed(3)})`;
      context.beginPath();
      context.arc(meteor.x, meteor.y, 1.4, 0, TAU);
      context.fill();
    }
  }

  function downgrade(): void {
    const nextIndex = TIER_ORDER.indexOf(tier) + 1;
    if (downgraded || nextIndex >= TIER_ORDER.length) return;
    tier = TIER_ORDER[nextIndex];
    spec = TIER_SPECS[tier];
    rnd = seededRandom(20261216 + nextIndex);
    stars = createStars(spec.starCount, rnd);
    segments = buildConstellations(stars, spec.maxSegments, width / Math.max(1, height));
    downgraded = true;
  }

  function frame(now: number): void {
    if (destroyed) return;
    const dt = lastFrame === 0 ? 0.016 : clamp((now - lastFrame) / 1000, 0, 0.05);
    lastFrame = now;

    parallax.x += (target.x - parallax.x) * 0.08;
    parallax.y += (target.y - parallax.y) * 0.08;

    if (spec.meteorsEnabled && meteors.length < spec.maxMeteors && now >= nextMeteorAt) {
      meteors.push(spawnMeteor(width, height, rnd));
      nextMeteorAt = now + spec.meteorDelay[0] + rnd() * (spec.meteorDelay[1] - spec.meteorDelay[0]);
    }

    for (let i = meteors.length - 1; i >= 0; i -= 1) {
      const meteor = meteors[i];
      meteor.life += dt;
      meteor.x += meteor.vx * dt;
      meteor.y += meteor.vy * dt;
      const offscreen =
        meteor.life >= meteor.maxLife ||
        meteor.y > height + 50 ||
        meteor.x < -80 ||
        meteor.x > width + 80;
      if (offscreen) meteors.splice(i, 1);
    }

    drawFrame(now);

    frameSamples.push(dt * 1000);
    if (frameSamples.length === 30) {
      const avg = frameSamples.reduce((sum, n) => sum + n, 0) / frameSamples.length;
      const sorted = [...frameSamples].sort((a, b) => a - b);
      const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? sorted[sorted.length - 1];
      if (avg > 24 || p95 > 33) downgrade();
    }

    raf = requestAnimationFrame(frame);
  }

  function start(): void {
    if (destroyed || raf) return;
    lastFrame = 0;
    nextMeteorAt = performance.now() + spec.meteorDelay[0] + rnd() * (spec.meteorDelay[1] - spec.meteorDelay[0]);
    raf = requestAnimationFrame(frame);
  }

  function stop(): void {
    if (!raf) return;
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function onMouseMove(event: MouseEvent): void {
    if (!width || !height) return;
    pointer.x = (event.clientX / width) * 2 - 1;
    pointer.y = (event.clientY / height) * 2 - 1;
    target.x = pointer.x;
    target.y = pointer.y * 0.7 + scrollNormalized * 0.3;
  }

  function onScroll(): void {
    const maxScroll = Math.max(1, window.innerHeight);
    scrollNormalized = clamp(window.scrollY / maxScroll, -1, 1);
    target.y = pointer.y * 0.7 + scrollNormalized * 0.3;
  }

  function onVisibility(): void {
    if (document.hidden) stop();
    else start();
  }

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('mousemove', onMouseMove, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);

  resize();
  if (tier !== 'reduced') start();

  return {
    get tier() {
      return tier;
    },
    destroy(): void {
      destroyed = true;
      stop();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.remove();
    },
  };
}
