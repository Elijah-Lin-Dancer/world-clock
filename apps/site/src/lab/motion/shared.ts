/*
 * Shared state and DOM wiring for the Motion Lab.
 *
 * The three engine adapters only own motion. Everything else — which task is
 * done, which cities are on the stack, FLIP measurement, timers — lives here.
 * That is what makes the comparison fair: same DOM, same state machine, same
 * timings; only the animation API changes.
 */

export type Engine = 'css' | 'gsap' | 'motion';

export interface City {
  id: string;
  name: string;
  zone: string;
  label: string;
  tone: string;
}

export const CITY_POOL: readonly City[] = [
  { id: 'tokyo', name: 'Tokyo', zone: 'Asia/Tokyo', label: 'JST', tone: '#2ee6c5' },
  { id: 'london', name: 'London', zone: 'Europe/London', label: 'GMT', tone: '#ffb454' },
  { id: 'new-york', name: 'New York', zone: 'America/New_York', label: 'EST', tone: '#b388ff' },
  { id: 'sao-paulo', name: 'São Paulo', zone: 'America/Sao_Paulo', label: 'BRT', tone: '#7df0dc' },
  { id: 'nairobi', name: 'Nairobi', zone: 'Africa/Nairobi', label: 'EAT', tone: '#f78fb3' },
  { id: 'sydney', name: 'Sydney', zone: 'Australia/Sydney', label: 'AEDT', tone: '#8ecae6' },
  { id: 'reykjavik', name: 'Reykjavík', zone: 'Atlantic/Reykjavik', label: 'GMT', tone: '#c7d2fe' },
  { id: 'singapore', name: 'Singapore', zone: 'Asia/Singapore', label: 'SGT', tone: '#fbbf24' },
  { id: 'dubai', name: 'Dubai', zone: 'Asia/Dubai', label: 'GST', tone: '#fb923c' },
  { id: 'vancouver', name: 'Vancouver', zone: 'America/Vancouver', label: 'PST', tone: '#a7f3d0' },
  { id: 'seoul', name: 'Seoul', zone: 'Asia/Seoul', label: 'KST', tone: '#f9a8d4' },
  { id: 'cape-town', name: 'Cape Town', zone: 'Africa/Johannesburg', label: 'SAST', tone: '#93c5fd' },
];

export const INITIAL_CITY_IDS = ['tokyo', 'london', 'new-york', 'sao-paulo', 'nairobi', 'sydney'] as const;

const CITY_BY_ID = new Map(CITY_POOL.map((city) => [city.id, city]));

export function cityById(id: string): City | undefined {
  return CITY_BY_ID.get(id);
}

export interface GuideRefs {
  card: HTMLElement;
  title: HTMLElement;
  tasks: HTMLElement[];
  taskButtons: HTMLButtonElement[];
  progress: SVGPathElement;
  progressWrap: HTMLElement;
  status: HTMLElement;
  statusLine: HTMLElement;
  stamp: HTMLElement;
  replay: HTMLButtonElement;
  skip: HTMLButtonElement;
}

export interface CityRefs {
  list: HTMLUListElement;
  add: HTMLButtonElement;
  shuffle: HTMLButtonElement;
  reset: HTMLButtonElement;
  note: HTMLElement;
}

export interface LabRefs {
  root: HTMLElement;
  guide: GuideRefs;
  cities: CityRefs;
}

export interface MotionAdapter {
  readonly engine: Engine;
  prepareGuide(refs: GuideRefs): void;
  enterGuide(refs: GuideRefs): void;
  resetGuide(refs: GuideRefs): void;
  completeTask(refs: GuideRefs, index: number): void;
  setProgress(path: SVGPathElement, offset: number, immediate?: boolean): void;
  stamp(refs: GuideRefs): void;
  enterCity(card: HTMLElement, index: number): void;
  exitCity(card: HTMLElement): Promise<void>;
  layoutCard(card: HTMLElement, dx: number, dy: number): void;
  cleanup(): void;
}

function must<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`[motion-lab] missing required element: ${selector}`);
  return el;
}

function formatCityTime(zone: string | undefined): string {
  if (!zone) return '--:--';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: zone,
    }).format(new Date());
  } catch {
    return '--:--';
  }
}

function updateCityTime(card: HTMLElement): void {
  const time = card.querySelector<HTMLElement>('[data-city-time]');
  if (time) time.textContent = formatCityTime(card.dataset.cityZone);
}

export interface MotionLabApi {
  engine: Engine;
  replay(): void;
  completeTask(index: number): void;
  addCity(): void;
  removeCity(id: string): void;
  shuffle(): void;
  reset(): void;
  state(): { guideDone: number; guideTotal: number; cities: number; ready: boolean };
}

export function initMotionLab(root: HTMLElement, adapter: MotionAdapter): () => void {
  const guide: GuideRefs = {
    card: must(root, '[data-guide-card]'),
    title: must(root, '[data-guide-title]'),
    tasks: Array.from(root.querySelectorAll<HTMLElement>('[data-guide-task]')),
    taskButtons: [],
    progress: must(root, '[data-guide-progress]'),
    progressWrap: must(root, '.guide-progress'),
    status: must(root, '[data-guide-status]'),
    statusLine: must(root, '.guide-status'),
    stamp: must(root, '[data-guide-stamp]'),
    replay: must(root, '[data-guide-replay]'),
    skip: must(root, '[data-guide-skip]'),
  };
  guide.taskButtons = guide.tasks.map((task) => must<HTMLButtonElement>(task, 'button'));

  const cities: CityRefs = {
    list: must(root, '[data-city-list]'),
    add: must(root, '[data-city-add]'),
    shuffle: must(root, '[data-city-shuffle]'),
    reset: must(root, '[data-city-reset]'),
    note: must(root, '[data-city-note]'),
  };

  const template = must<HTMLTemplateElement>(root, '[data-city-template]');
  const completed = new Set<number>();
  const abort = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(
    el: HTMLElement,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
  ): void => el.addEventListener(type, listener as EventListener, { signal: abort.signal });

  const pathLength = Math.max(1, guide.progress.getTotalLength());
  guide.progress.style.strokeDasharray = `${pathLength}`;
  guide.progress.style.strokeDashoffset = `${pathLength}`;

  let guideRaf = 0;
  let guideRun = 0;
  let nextCityIndex = INITIAL_CITY_IDS.length;
  let stampTimer = 0;

  const setTaskDone = (index: number, done: boolean): void => {
    const task = guide.tasks[index];
    if (!task) return;
    task.dataset.done = done ? 'true' : 'false';
    guide.taskButtons[index]?.setAttribute('aria-pressed', String(done));
  };

  const updateStatus = (): void => {
    const total = guide.tasks.length;
    if (completed.size === total) {
      guide.status.textContent = 'First flight complete · stamp collected';
    } else {
      guide.status.textContent = `${completed.size} / ${total} tasks`;
    }
  };

  const setProgress = (immediate = false): void => {
    const ratio = guide.tasks.length === 0 ? 1 : completed.size / guide.tasks.length;
    adapter.setProgress(guide.progress, pathLength * (1 - ratio), immediate);
  };

  const startGuide = (): void => {
    window.clearTimeout(stampTimer);
    completed.clear();
    guide.tasks.forEach((_, index) => setTaskDone(index, false));
    guide.card.classList.remove('is-stamped');
    guide.card.removeAttribute('data-stamped');
    guide.stamp.style.opacity = '';
    guide.status.textContent = `0 / ${guide.tasks.length} tasks`;

    adapter.resetGuide(guide);
    setProgress(true);

    window.cancelAnimationFrame(guideRaf);
    guideRun += 1;
    const run = guideRun;
    guideRaf = window.requestAnimationFrame(() => {
      if (run !== guideRun) return;
      adapter.enterGuide(guide);
    });
  };

  const completeTask = (index: number): void => {
    if (!guide.tasks[index] || completed.has(index)) return;
    completed.add(index);
    setTaskDone(index, true);
    adapter.completeTask(guide, index);
    setProgress();
    updateStatus();

    if (completed.size === guide.tasks.length) {
      guide.card.dataset.stamped = 'true';
      adapter.stamp(guide);
      window.clearTimeout(stampTimer);
      stampTimer = window.setTimeout(() => {
        guide.card.classList.remove('is-stamped');
      }, 900);
    }
  };

  const createCityCard = (city: City, index: number): HTMLElement => {
    const fragment = template.content.cloneNode(true) as DocumentFragment;
    const card = must<HTMLElement>(fragment, '[data-city-card]');
    card.dataset.cityId = city.id;
    card.dataset.cityZone = city.zone;
    card.style.setProperty('--dot', city.tone);
    card.style.setProperty('--i', String(index));
    must<HTMLElement>(card, '.city-name').textContent = city.name;
    must<HTMLElement>(card, '.city-zone').textContent = city.label;
    must<HTMLButtonElement>(card, '[data-city-remove]').setAttribute('aria-label', `Remove ${city.name}`);
    updateCityTime(card);
    return card;
  };

  const cards = (): HTMLElement[] =>
    Array.from(cities.list.querySelectorAll<HTMLElement>('[data-city-card]')).filter(
      (card) => card.dataset.leaving !== 'true',
    );

  const capture = (): Map<string, DOMRect> => {
    const before = new Map<string, DOMRect>();
    for (const card of cards()) {
      const id = card.dataset.cityId;
      if (id) before.set(id, card.getBoundingClientRect());
    }
    return before;
  };

  const layout = (before: Map<string, DOMRect>): void => {
    for (const card of cards()) {
      const id = card.dataset.cityId;
      const previous = id ? before.get(id) : undefined;
      if (!previous) continue;
      const current = card.getBoundingClientRect();
      const dx = previous.left - current.left;
      const dy = previous.top - current.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) adapter.layoutCard(card, dx, dy);
    }
  };

  const updateCityNote = (message: string): void => {
    cities.note.textContent = message;
  };

  const refreshTimes = (): void => {
    for (const card of cards()) updateCityTime(card);
  };

  const nextCity = (): City | undefined => {
    const present = new Set(cards().map((card) => card.dataset.cityId));
    for (let offset = 0; offset < CITY_POOL.length; offset += 1) {
      const candidate = CITY_POOL[(nextCityIndex + offset) % CITY_POOL.length];
      if (!present.has(candidate.id)) {
        nextCityIndex = (nextCityIndex + offset + 1) % CITY_POOL.length;
        return candidate;
      }
    }
    return undefined;
  };

  const addCity = (): void => {
    const city = nextCity();
    if (!city) {
      updateCityNote('All demo cities are already on the stack.');
      return;
    }

    const before = capture();
    const position = Math.floor(Math.random() * (cards().length + 1));
    const card = createCityCard(city, 0);
    const siblings = cards();
    if (position >= siblings.length) cities.list.append(card);
    else cities.list.insertBefore(card, siblings[position]);

    adapter.enterCity(card, 0);
    layout(before);
    updateCityNote(`${cards().length} cities · added ${city.name}`);
  };

  const removeCity = async (card: HTMLElement): Promise<void> => {
    if (card.dataset.leaving === 'true') return;
    card.dataset.leaving = 'true';
    const before = capture();
    await adapter.exitCity(card);
    card.remove();
    layout(before);
    updateCityNote(`${cards().length} cities · removed ${card.querySelector('.city-name')?.textContent ?? 'city'}`);
  };

  const shuffle = (): void => {
    const before = capture();
    const order = cards();
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const card of order) cities.list.append(card);
    layout(before);
    updateCityNote('Shuffled · FLIP layout');
  };

  const reset = (): void => {
    const fresh = INITIAL_CITY_IDS.map((id, index) => {
      const city = cityById(id);
      if (!city) throw new Error(`[motion-lab] unknown initial city: ${id}`);
      return createCityCard(city, index);
    });
    cities.list.replaceChildren(...fresh);
    fresh.forEach((card, index) => adapter.enterCity(card, index));
    updateCityNote(`${fresh.length} cities · reset`);
  };

  on(guide.replay, 'click', startGuide);
  on(guide.skip, 'click', () => {
    startGuide();
    guide.status.textContent = 'Skipped · replay to try again';
  });
  guide.taskButtons.forEach((button, index) => on(button, 'click', () => completeTask(index)));

  on(cities.add, 'click', addCity);
  on(cities.shuffle, 'click', shuffle);
  on(cities.reset, 'click', reset);
  on(cities.list, 'click', (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>('[data-city-remove]');
    if (!button) return;
    const card = button.closest<HTMLElement>('[data-city-card]');
    if (card) void removeCity(card);
  });

  adapter.prepareGuide(guide);
  startGuide();

  const initialCards = cards();
  window.requestAnimationFrame(() => {
    initialCards.forEach((card, index) => adapter.enterCity(card, index));
    refreshTimes();
    root.dataset.labReady = 'true';
  });

  const timer = window.setInterval(refreshTimes, 30_000);

  const api: MotionLabApi = {
    engine: adapter.engine,
    replay: startGuide,
    completeTask,
    addCity,
    removeCity: (id: string) => {
      const card = cards().find((item) => item.dataset.cityId === id);
      if (card) void removeCity(card);
    },
    shuffle,
    reset,
    state: () => ({
      guideDone: completed.size,
      guideTotal: guide.tasks.length,
      cities: cards().length,
      ready: root.dataset.labReady === 'true',
    }),
  };
  (window as Window & { __motionLab?: MotionLabApi }).__motionLab = api;

  return () => {
    abort.abort();
    window.clearInterval(timer);
    window.clearTimeout(stampTimer);
    window.cancelAnimationFrame(guideRaf);
    adapter.cleanup();
    delete (window as Window & { __motionLab?: MotionLabApi }).__motionLab;
  };
}
