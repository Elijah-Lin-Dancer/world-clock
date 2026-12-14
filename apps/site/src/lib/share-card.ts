/**
 * 每日挑战战绩卡 / 城市护照分享卡：浏览器 Canvas 生成，不上传、不依赖后端。
 *
 * 这两张卡都是页面出口，不是排行榜入口：只复述用户已经完成的进度，
 * 不塞“再来一局”的压力，也不把分数包装成需要维护的资产。
 */

export type ShareCardLang = 'zh' | 'en';

export interface ShareCardInput {
  readonly lang: ShareCardLang;
  /** 本地日历日，YYYY-MM-DD；与 `/play` 的 todayKey 同一口径 */
  readonly date: string;
  readonly score: number;
  readonly total: number;
  readonly bestStreak: number;
  /** 用于卡片底部署名；只取 host + pathname，不把查询串印上去 */
  readonly url: string;
}

export interface ShareCardModel extends ShareCardInput {
  readonly title: string;
  readonly kicker: string;
  readonly subtitle: string;
  readonly scoreLabel: string;
  readonly bestLabel: string;
  readonly footer: string;
  readonly filename: string;
}

export type PassportBadgeKind = 'count' | 'continents';

export interface PassportShareBadge {
  readonly kind: PassportBadgeKind;
  readonly target: number;
}

export interface PassportShareInput {
  readonly lang: ShareCardLang;
  /** 本地日历日，YYYY-MM-DD；与护照导出使用同一口径 */
  readonly date: string;
  readonly stamped: number;
  readonly total: number;
  readonly continents: number;
  readonly badges: readonly PassportShareBadge[];
  /** 用于卡片底部署名；只取 host + pathname，不把查询串印上去 */
  readonly url: string;
}

export interface PassportShareModel extends Omit<PassportShareInput, 'badges'> {
  readonly title: string;
  readonly kicker: string;
  readonly subtitle: string;
  readonly stampedLabel: string;
  readonly continentsLabel: string;
  readonly milestonesLabel: string;
  readonly earnedLabel: string;
  readonly footer: string;
  readonly filename: string;
  readonly badges: readonly (PassportShareBadge & { readonly earned: boolean })[];
  readonly earnedCount: number;
}

const DEFAULT_TOTAL = 5;
const MAX_TOTAL = 10;
const DEFAULT_PASSPORT_TOTAL = 921;
const MAX_CONTINENTS = 7;

function whole(value: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback;
}

function hostOf(url: string, fallback = 'world-clock.linyvlin718.workers.dev/play'): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname.replace(/\/$/, '')}`;
  } catch {
    return fallback;
  }
}

export function shareCardFileName(date: string): string {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'today';
  return `world-clock-daily-${safe}.png`;
}

/** 把运行时数字收敛成卡片可安全绘制的字段；纯函数，便于测试。 */
export function buildShareCardModel(input: ShareCardInput): ShareCardModel {
  const total = Math.min(MAX_TOTAL, Math.max(1, whole(input.total, DEFAULT_TOTAL)));
  const score = Math.min(total, whole(input.score));
  const bestStreak = whole(input.bestStreak);
  const zh = input.lang === 'zh';
  return {
    lang: input.lang,
    date: input.date,
    score,
    total,
    bestStreak,
    url: input.url,
    title: zh ? '每日挑战' : 'Daily Challenge',
    kicker: zh ? '时差挑战' : 'TIME ZONE CHALLENGE',
    subtitle: zh ? '五座城市，五次换算' : 'Five cities. Five conversions.',
    scoreLabel: zh ? '答对' : 'correct today',
    bestLabel: zh ? `最佳连对 ${bestStreak} 题` : `Best streak: ${bestStreak}`,
    footer: hostOf(input.url),
    filename: shareCardFileName(input.date),
  };
}

export function passportShareFileName(date: string): string {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'today';
  return `world-clock-passport-card-${safe}.png`;
}

/** 把护照进度收敛成卡片字段；徽章点亮状态由当前城市数/大洲数重算。 */
export function buildPassportShareModel(input: PassportShareInput): PassportShareModel {
  const total = Math.max(1, whole(input.total, DEFAULT_PASSPORT_TOTAL));
  const stamped = Math.min(total, whole(input.stamped));
  const continents = Math.min(MAX_CONTINENTS, whole(input.continents));
  const badges = input.badges
    .filter((badge) => badge.kind === 'count' || badge.kind === 'continents')
    .filter((badge) => Number.isFinite(badge.target) && badge.target > 0)
    .slice(0, 8)
    .map((badge) => {
      const target = Math.floor(badge.target);
      const current = badge.kind === 'continents' ? continents : stamped;
      return { kind: badge.kind, target, earned: current >= target };
    });
  const earnedCount = badges.filter((badge) => badge.earned).length;
  const zh = input.lang === 'zh';
  return {
    lang: input.lang,
    date: input.date,
    stamped,
    total,
    continents,
    url: input.url,
    title: zh ? '城市护照' : 'City passport',
    kicker: zh ? '旅行记录' : 'TRAVEL RECORD',
    subtitle: zh ? '每座城市，都会留下一枚印章。' : 'Every city leaves a stamp.',
    stampedLabel: zh ? '座城市已盖章' : 'cities stamped',
    continentsLabel: zh ? `${continents} 个大洲` : `${continents} continent${continents === 1 ? '' : 's'}`,
    milestonesLabel: zh ? '里程碑' : 'MILESTONES',
    earnedLabel: zh ? `已获得 ${earnedCount} / ${badges.length}` : `${earnedCount} / ${badges.length} earned`,
    footer: hostOf(input.url, 'world-clock.linyvlin718.workers.dev/play/passport'),
    filename: passportShareFileName(input.date),
    badges,
    earnedCount,
  };
}

const W = 1200;
const H = 630;
const INK = '#f4f8f7';
const FAINT = 'rgba(244, 248, 247, 0.58)';
const MINT = '#2ee6c5';

function drawBackground(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#06100f';
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(1020, 80, 0, 1020, 80, 640);
  glow.addColorStop(0, 'rgba(46, 230, 197, 0.18)');
  glow.addColorStop(0.58, 'rgba(46, 230, 197, 0.045)');
  glow.addColorStop(1, 'rgba(46, 230, 197, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const cool = ctx.createRadialGradient(80, 620, 0, 80, 620, 520);
  cool.addColorStop(0, 'rgba(70, 118, 255, 0.1)');
  cool.addColorStop(1, 'rgba(70, 118, 255, 0)');
  ctx.fillStyle = cool;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(244, 248, 247, 0.035)';
  ctx.lineWidth = 1;
  for (let x = 60; x < W; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 60; y < H; y += 80) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // 星点：固定分布，保证同一份模型每次渲染完全一致。
  for (let i = 0; i < 46; i += 1) {
    const x = ((i * 173 + 97) % W) + 0.5;
    const y = ((i * 97 + 41) % H) + 0.5;
    const r = i % 9 === 0 ? 1.6 : 0.8;
    ctx.globalAlpha = i % 7 === 0 ? 0.5 : 0.26;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawGlobe(ctx: CanvasRenderingContext2D): void {
  const cx = 916;
  const cy = 315;
  const radius = 226;

  const halo = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius * 1.45);
  halo.addColorStop(0, 'rgba(46, 230, 197, 0.12)');
  halo.addColorStop(1, 'rgba(46, 230, 197, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.45, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  const sphere = ctx.createRadialGradient(cx - 70, cy - 90, 20, cx, cy, radius);
  sphere.addColorStop(0, '#163c39');
  sphere.addColorStop(0.62, '#0b2422');
  sphere.addColorStop(1, '#061313');
  ctx.fillStyle = sphere;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  ctx.strokeStyle = 'rgba(46, 230, 197, 0.24)';
  ctx.lineWidth = 1.2;
  for (let i = -2; i <= 2; i += 1) {
    const y = cy + i * radius * 0.28;
    const half = Math.sqrt(Math.max(0, radius * radius - (y - cy) ** 2));
    ctx.beginPath();
    ctx.ellipse(cx, y, half, Math.max(8, half * 0.2), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 1; i <= 3; i += 1) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, (radius * i) / 4, radius, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 五个光点对应五道题；不是地图，只是“今天走过的地方”。
  const dots: readonly [number, number, number][] = [
    [-0.42, -0.22, 4.2],
    [-0.08, 0.1, 3.2],
    [0.28, -0.36, 2.8],
    [0.46, 0.23, 3.8],
    [0.05, 0.46, 2.6],
  ];
  for (const [dx, dy, r] of dots) {
    ctx.fillStyle = MINT;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(cx + dx * radius, cy + dy * radius, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  ctx.strokeStyle = 'rgba(46, 230, 197, 0.34)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244, 248, 247, 0.1)';
  ctx.beginPath();
  ctx.arc(cx - 54, cy - 64, radius * 0.76, Math.PI * 1.05, Math.PI * 1.36);
  ctx.stroke();
}

function drawScoreDots(ctx: CanvasRenderingContext2D, x: number, y: number, score: number, total: number): void {
  const gap = 22;
  for (let i = 0; i < total; i += 1) {
    ctx.beginPath();
    ctx.arc(x + i * gap, y, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = i < score ? MINT : 'rgba(244, 248, 247, 0.14)';
    ctx.fill();
  }
}

/** 绘制 1200×630 的 PNG 卡面；字体只用系统字体，避免分享卡依赖网络。 */
export function drawShareCard(ctx: CanvasRenderingContext2D, model: ShareCardModel): void {
  ctx.clearRect(0, 0, W, H);
  drawBackground(ctx);
  drawGlobe(ctx);

  const x = 72;
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = MINT;
  ctx.beginPath();
  ctx.arc(x + 7, 78, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = INK;
  ctx.font = '600 19px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('WORLD CLOCK', x + 24, 85);

  ctx.fillStyle = FAINT;
  ctx.font = '500 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(model.date, W - 72, 85);
  ctx.textAlign = 'left';

  ctx.fillStyle = MINT;
  ctx.font = '600 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(model.kicker, x, 168);

  const titleSize = model.lang === 'zh' ? 94 : 76;
  ctx.fillStyle = INK;
  ctx.font = `650 ${titleSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillText(model.title, x, 264);

  ctx.fillStyle = FAINT;
  ctx.font = '400 25px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(model.subtitle, x, 312);

  ctx.fillStyle = INK;
  ctx.font = '700 150px system-ui, -apple-system, "Segoe UI", sans-serif';
  const scoreText = String(model.score);
  ctx.fillText(scoreText, x, 450);
  const scoreWidth = ctx.measureText(scoreText).width;

  ctx.fillStyle = FAINT;
  ctx.font = '500 48px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(` / ${model.total}`, x + scoreWidth, 450);

  ctx.fillStyle = FAINT;
  ctx.font = '400 22px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(model.scoreLabel, x + 4, 490);

  drawScoreDots(ctx, x + 8, 522, model.score, model.total);

  ctx.fillStyle = 'rgba(244, 248, 247, 0.76)';
  ctx.font = '500 22px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(model.bestLabel, x, 566);

  ctx.fillStyle = 'rgba(244, 248, 247, 0.34)';
  ctx.font = '400 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(model.footer, x, 602);
}

/** 绘制 1200×630 的城市护照卡；和每日战绩卡共用同一套夜空/地球母题。 */
export function drawPassportShareCard(ctx: CanvasRenderingContext2D, model: PassportShareModel): void {
  ctx.clearRect(0, 0, W, H);
  drawBackground(ctx);
  drawGlobe(ctx);

  const x = 72;
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = MINT;
  ctx.beginPath();
  ctx.arc(x + 7, 78, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = INK;
  ctx.font = '600 19px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('WORLD CLOCK', x + 24, 85);

  ctx.fillStyle = FAINT;
  ctx.font = '500 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(model.date, W - 72, 85);
  ctx.textAlign = 'left';

  ctx.fillStyle = MINT;
  ctx.font = '600 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(model.kicker, x, 158);

  const titleSize = model.lang === 'zh' ? 92 : 82;
  ctx.fillStyle = INK;
  ctx.font = `650 ${titleSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillText(model.title, x, 238);

  ctx.fillStyle = FAINT;
  ctx.font = '400 24px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(model.subtitle, x, 278);

  const stampText = String(model.stamped);
  ctx.fillStyle = INK;
  ctx.font = '700 120px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(stampText, x, 388);
  const stampWidth = ctx.measureText(stampText).width;

  ctx.fillStyle = FAINT;
  ctx.font = '500 38px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(` / ${model.total}`, x + stampWidth + 2, 388);

  ctx.fillStyle = 'rgba(244, 248, 247, 0.72)';
  ctx.font = '400 21px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(model.stampedLabel, x + 4, 425);

  ctx.fillStyle = MINT;
  ctx.beginPath();
  ctx.arc(x + 6, 450, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = FAINT;
  ctx.font = '500 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(model.continentsLabel, x + 18, 455);

  const barY = 474;
  const barW = 560;
  const earnedRatio = model.total > 0 ? Math.min(1, model.stamped / model.total) : 0;
  ctx.fillStyle = 'rgba(244, 248, 247, 0.12)';
  ctx.fillRect(x, barY, barW, 7);
  if (earnedRatio > 0) {
    ctx.fillStyle = MINT;
    ctx.fillRect(x, barY, Math.max(7, barW * earnedRatio), 7);
  }

  ctx.fillStyle = MINT;
  ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(model.milestonesLabel, x, 510);
  ctx.fillStyle = FAINT;
  ctx.textAlign = 'right';
  ctx.fillText(model.earnedLabel, x + barW, 510);
  ctx.textAlign = 'left';

  const badgeY = 550;
  const badgeStep = 72;
  for (const [index, badge] of model.badges.entries()) {
    const cx = x + 14 + index * badgeStep;
    ctx.beginPath();
    ctx.arc(cx, badgeY, 15, 0, Math.PI * 2);
    ctx.fillStyle = badge.earned ? 'rgba(46, 230, 197, 0.16)' : 'rgba(244, 248, 247, 0.035)';
    ctx.fill();
    ctx.strokeStyle = badge.earned ? 'rgba(46, 230, 197, 0.92)' : 'rgba(244, 248, 247, 0.2)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = badge.earned ? MINT : FAINT;
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(badge.target), cx, badgeY + 3.5);
  }
  ctx.textAlign = 'left';

  ctx.fillStyle = 'rgba(244, 248, 247, 0.34)';
  ctx.font = '400 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(model.footer, x, 602);
}

function renderCanvas(draw: (ctx: CanvasRenderingContext2D) => void): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas 2D is unavailable'));
  draw(ctx);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode PNG'));
    }, 'image/png');
  });
}

export function renderShareCard(input: ShareCardInput): Promise<Blob> {
  const model = buildShareCardModel(input);
  return renderCanvas((ctx) => drawShareCard(ctx, model));
}

export function renderPassportShareCard(input: PassportShareInput): Promise<Blob> {
  const model = buildPassportShareModel(input);
  return renderCanvas((ctx) => drawPassportShareCard(ctx, model));
}

export type ShareOutcome = 'shared' | 'downloaded';

/** 移动端优先系统分享；桌面端退回下载。分享被用户取消不算失败。 */
export async function saveShareCard(blob: Blob, filename: string, title: string): Promise<ShareOutcome> {
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
    share?: (data?: ShareData) => Promise<void>;
  };

  if (typeof File !== 'undefined' && nav.canShare && nav.share) {
    const file = new File([blob], filename, { type: 'image/png' });
    try {
      if (nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title });
        return 'shared';
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'shared';
      // 分享不可用或被拒绝时继续走下载；不要让一次取消把结果页变成错误页。
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'downloaded';
}

/** 供测试与调用方复用；画布本身不导出尺寸，避免页面依赖。 */
export const SHARE_CARD_SIZE = { width: W, height: H } as const;
