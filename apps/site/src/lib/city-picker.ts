/**
 * 把 921 项原生 <select> 升级成「按钮 + 可搜索弹层」。
 *
 * 为什么不在模板里重写选择器：会议/换算器的状态机都围绕原生 select 的
 * `value` 与 `change` 事件；换掉控件而不换状态，最容易出现「界面选了 A、
 * 计算还在用 B」。这里保留 select 作为唯一数据源，只把视觉与搜索接上去：
 * 选城市 → 写回 select.value → 派发 change，原有渲染逻辑一行不改。
 *
 * 无 JS 时 select 仍是原生控件（脚本没跑，不会隐藏），保留完整回退。
 */

export interface CityPickerOptions {
  readonly lang: 'zh' | 'en';
  readonly messages: Record<string, string>;
}

const SELECTOR = 'select[data-city-select]';

type OptionRow = { readonly value: string; readonly label: string; readonly country: string };

let activeSelect: HTMLSelectElement | null = null;
let activeButton: HTMLButtonElement | null = null;
let previousFocus: HTMLElement | null = null;
let overlay: HTMLElement | null = null;
let input: HTMLInputElement | null = null;
let list: HTMLElement | null = null;
let rows: OptionRow[] = [];
let activeIndex = 0;
let labels: CityPickerOptions['messages'] = {};
let bodyOverflow = '';

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]!));
}

function tr(key: string, fallback: string): string {
  return labels[key] ?? fallback;
}

/** `City · Country` → 国家名；没有分隔符时归到「其他」。 */
function countryOf(label: string): string {
  const at = label.lastIndexOf(' · ');
  return at >= 0 ? label.slice(at + 3).trim() : '';
}

function syncButton(select: HTMLSelectElement): void {
  const button = select.parentElement?.querySelector<HTMLButtonElement>(
    `[data-city-picker-for="${CSS.escape(select.id || select.dataset.cityPickerId || '')}"]`,
  );
  if (!button) return;
  const option = select.selectedOptions[0] ?? select.options[0];
  button.textContent = option?.textContent?.trim() ?? '';
  button.title = button.textContent;
  button.setAttribute('aria-label', `${tr('city.pick', 'Change city')} ${button.textContent}`);
}

function close(): void {
  if (!overlay || overlay.hidden) return;
  overlay.hidden = true;
  document.body.style.overflow = bodyOverflow;
  const target = previousFocus ?? activeButton;
  activeSelect = null;
  activeButton = null;
  previousFocus = null;
  target?.focus({ preventScroll: true });
}

function render(): void {
  if (!list || !input) return;
  const keyword = input.value.trim().toLowerCase();
  rows = activeSelect
    ? Array.from(activeSelect.options).map((option) => {
        const label = option.textContent?.trim() ?? option.value;
        return { value: option.value, label, country: countryOf(label) };
      }).filter((row) => !keyword || row.label.toLowerCase().includes(keyword) || row.value.toLowerCase().includes(keyword))
    : [];
  activeIndex = 0;

  if (rows.length === 0) {
    list.innerHTML = `<li class="picker-empty">${esc(tr('city.noResult', 'No match'))}</li>`;
    input.setAttribute('aria-activedescendant', '');
    return;
  }

  const current = activeSelect?.value ?? '';
  let html = '';
  let lastCountry = '';
  rows.forEach((row, index) => {
    if (row.country && row.country !== lastCountry) {
      lastCountry = row.country;
      html += `<li class="picker-group" role="presentation">${esc(row.country)}</li>`;
    }
    const selected = row.value === current;
    html += `<li role="option" id="city-picker-opt-${index}" aria-selected="${index === activeIndex}">
      <button type="button" class="picker-item" data-index="${index}" data-active="${index === activeIndex}">
        <span>${esc(row.label)}${selected ? ` <span class="text-[0.6875rem] text-mint">${esc(tr('city.current', 'current'))}</span>` : ''}</span>
      </button>
    </li>`;
  });
  list.innerHTML = html;
  input.setAttribute('aria-activedescendant', `city-picker-opt-${activeIndex}`);
  list.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
}

function move(delta: number): void {
  if (!list || rows.length === 0) return;
  activeIndex = (activeIndex + delta + rows.length) % rows.length;
  list.querySelectorAll<HTMLElement>('.picker-item').forEach((item, i) => {
    item.dataset.active = String(i === activeIndex);
  });
  list.querySelectorAll<HTMLElement>('li[role="option"]').forEach((item, i) => {
    item.setAttribute('aria-selected', String(i === activeIndex));
  });
  list.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  input?.setAttribute('aria-activedescendant', `city-picker-opt-${activeIndex}`);
}

function choose(index: number): void {
  const row = rows[index];
  if (!row || !activeSelect) return;
  activeSelect.value = row.value;
  activeSelect.dispatchEvent(new Event('change', { bubbles: true }));
  syncButton(activeSelect);
  close();
}

function ensureOverlay(): void {
  if (overlay) return;
  overlay = document.createElement('div');
  overlay.className = 'picker-overlay';
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="picker-panel" role="dialog" aria-modal="true" aria-labelledby="city-picker-title">
      <div class="flex items-center justify-between gap-3">
        <p id="city-picker-title" class="text-sm font-medium">${esc(tr('city.pick', 'Change city'))}</p>
        <button type="button" class="picker-close" data-role="close" aria-label="${esc(tr('city.close', 'Close'))}">
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" stroke-linecap="round" />
          </svg>
        </button>
      </div>
      <label class="sr-only" for="city-picker-search">${esc(tr('city.searchLabel', 'Search cities'))}</label>
      <input id="city-picker-search" class="picker-input mt-3" type="text" autocomplete="off" spellcheck="false"
        placeholder="${esc(tr('city.searchPlaceholder', 'Search a city'))}" role="combobox"
        aria-expanded="true" aria-controls="city-picker-results" aria-autocomplete="list" aria-activedescendant="" />
      <ul class="picker-list" id="city-picker-results" role="listbox" aria-labelledby="city-picker-title"></ul>
    </div>`;
  document.body.append(overlay);
  input = overlay.querySelector<HTMLInputElement>('#city-picker-search')!;
  list = overlay.querySelector<HTMLElement>('#city-picker-results')!;

  overlay.querySelector('[data-role="close"]')!.addEventListener('click', close);
  overlay.addEventListener('click', (event) => { if (event.target === overlay) close(); });
  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); move(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
    else if (event.key === 'Enter') { event.preventDefault(); choose(activeIndex); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  list.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.picker-item');
    if (button) choose(Number(button.dataset.index));
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key !== 'Tab') return;
    const focusables = [...overlay!.querySelectorAll<HTMLElement>('.picker-close, .picker-input, .picker-item')]
      .filter((el) => el.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const current = document.activeElement as HTMLElement | null;
    if (!current || !overlay!.contains(current)) { event.preventDefault(); first.focus(); return; }
    if (!event.shiftKey && current === last) { event.preventDefault(); first.focus(); }
    if (event.shiftKey && current === first) { event.preventDefault(); last.focus(); }
  });
}

function open(select: HTMLSelectElement, button: HTMLButtonElement): void {
  ensureOverlay();
  activeSelect = select;
  activeButton = button;
  previousFocus = document.activeElement as HTMLElement | null;
  input!.value = '';
  overlay!.hidden = false;
  bodyOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  render();
  input!.focus({ preventScroll: true });
}

function decorate(select: HTMLSelectElement): void {
  let button = select.parentElement?.querySelector<HTMLButtonElement>(
    `[data-city-picker-for="${CSS.escape(select.id || select.dataset.cityPickerId || '')}"]`,
  );
  if (!button) {
    if (!select.id) select.dataset.cityPickerId = `city-picker-${Math.random().toString(36).slice(2, 8)}`;
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'city-picker-btn conv-select';
    button.dataset.cityPickerFor = select.id || select.dataset.cityPickerId!;
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-label', tr('city.pick', 'Change city'));
    select.after(button);
    select.hidden = true;
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    button.addEventListener('click', () => open(select, button!));
    select.addEventListener('change', () => syncButton(select));
  }
  syncButton(select);
}

/** 页面每次重绘城市行后调用；已装饰的只刷新文字。 */
export function enhanceCitySelects(root: ParentNode, options: CityPickerOptions): void {
  labels = options.messages;
  root.querySelectorAll<HTMLSelectElement>(SELECTOR).forEach(decorate);
}
