/**
 * 会议结果区的 HTML 片段（推荐大卡 + 其他窗口）。
 *
 * 服务端与客户端共用同一套拼装：首屏直出（无 JS 也有内容），
 * 客户端重算后原样复用，避免两处模板各写一遍慢慢走样。
 */
import type { MeetingSlot } from './meeting';

const ESC: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]!);

/** 时长文案：整小时省掉分钟，不足一小时只写分钟。 */
export function durationText(minutes: number, tr: (key: string) => string): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return tr('meeting.durationHm').replace('{h}', String(h)).replace('{m}', String(m));
  if (h > 0) return tr('meeting.durationH').replace('{h}', String(h));
  return tr('meeting.durationM').replace('{m}', String(m));
}

export interface HeroOptions {
  readonly tr: (key: string) => string;
  /** 卡片眉题：推荐窗口 / 已选窗口 / 最接近的一段 */
  readonly kicker: string;
  readonly note: string;
  readonly picked: boolean;
  /** 在展示列表里的下标，按钮回调要靠它 */
  readonly index: number;
  /** 服务端首屏渲染为静态文本，客户端再换成可点按钮 */
  readonly interactive: boolean;
}

/** 推荐窗口大卡：锚点城的整段时间 + 每座城市的当地时刻。 */
export function heroHtml(slot: MeetingSlot, o: HeroOptions): string {
  const anchor = slot.people[0]!;
  const outside = slot.people.some((p) => !p.inWorkHours);
  const chips = slot.people.map((p) => {
    const mark = p.nextDay ? ' <span class="mt-chip-next">+1</span>' : '';
    const label = `${p.name} ${p.startHM}–${p.endHM}${p.nextDay ? ' (+1)' : ''}${p.inWorkHours ? '' : `, ${o.tr('meeting.outsideWork')}`}`;
    return `<li class="mt-chip${p.inWorkHours ? '' : ' mt-chip-off'}" aria-label="${esc(label)}">
      <span class="mt-chip-name">${esc(p.name)}</span>
      <span class="mt-chip-time tabular-nums">${esc(p.startHM)}–${esc(p.endHM)}${mark}</span>
    </li>`;
  }).join('');
  const action = o.interactive
    ? `<button type="button" class="mt-pick mt-hero-pick shrink-0 rounded-full border px-3 py-1 text-xs ${
        o.picked ? 'border-mint text-mint' : 'border-line text-ink-dim hover:border-mint/50 hover:text-mint'
      }" data-i="${o.index}">${esc(o.tr(o.picked ? 'meeting.recommended' : 'meeting.recommend'))}</button>`
    : '';
  return `<div class="card mt-hero p-4 sm:p-5">
    <div class="mt-hero-head flex items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="label">${esc(o.kicker)}</p>
        <p class="mt-hero-time tabular-nums">${esc(anchor.startHM)}–${esc(anchor.endHM)}${
          anchor.nextDay ? '<span class="mt-chip-next"> +1</span>' : ''
        } <span class="mt-hero-dur">${esc(durationText(slot.minutes, o.tr))}</span></p>
        <p class="mt-hero-zone">${esc(anchor.name)}</p>
      </div>
      ${action}
    </div>
    <ul class="mt-chips">${chips}</ul>
    <p class="mt-hero-note">${esc(o.note)}</p>
    ${outside ? `<p class="mt-hero-warn">${esc(o.tr('meeting.outsideWorkNote'))}</p>` : ''}
  </div>`;
}

/** 除推荐以外还剩下的窗口，压成一行一个；点击即换成推荐。 */
export function otherWindowsHtml(
  slots: readonly MeetingSlot[],
  heroIndex: number,
  o: { readonly tr: (key: string) => string; readonly interactive: boolean },
): string {
  const rest = slots.map((slot, i) => ({ slot, i })).filter(({ i }) => i !== heroIndex);
  if (rest.length === 0) return '';
  const rows = rest.map(({ slot, i }) => {
    const anchor = slot.people[0]!;
    const time = `${anchor.startHM}–${anchor.endHM}${anchor.nextDay ? ' +1' : ''}`;
    const inner = `<span class="mt-other-time tabular-nums">${esc(time)}</span>
      <span class="mt-other-dur">${esc(durationText(slot.minutes, o.tr))}</span>`;
    const body = o.interactive
      ? `<button type="button" class="mt-other" data-i="${i}">${inner}<span class="mt-other-go" aria-hidden="true">→</span></button>`
      : `<div class="mt-other">${inner}</div>`;
    return `<li>${body}</li>`;
  }).join('');
  return `<p class="label mt-4">${esc(o.tr('meeting.othersTitle'))}</p>
    <ul class="mt-1.5 space-y-2">${rows}</ul>`;
}