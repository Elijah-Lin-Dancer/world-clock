import { loadGsap, prefersReducedMotion } from './motion/gsap';
import {
  FIRST_FLIGHT_STORAGE_KEY,
  FIRST_FLIGHT_TOTAL,
  dismissFirstFlight,
  firstFlightProgress,
  isFirstFlightComplete,
  markFirstFlightStep,
  parseFirstFlightState,
  resetFirstFlight,
  serializeFirstFlightState,
  type FirstFlightState,
  type FirstFlightStep,
} from './first-flight-state';

/**
 * 首页首航清单的客户端入口。
 *
 * 它是非模态的：默认只在左缘露出一枚小药丸，桌面首次访问自动展开一次；
 * 移动端保持收起，避免把 3D 地球盖住。所有步骤都可以跳过，完成状态只写
 * localStorage，不引入后端。
 */

const root = document.querySelector<HTMLElement>('[data-first-flight]');
if (root) init(root);

function init(root: HTMLElement): void {
  const panel = root.querySelector<HTMLElement>('[data-ff-panel]')!;
  const toggle = root.querySelector<HTMLButtonElement>('[data-ff-toggle]')!;
  const closeBtn = root.querySelector<HTMLButtonElement>('[data-ff-close]')!;
  const skipBtn = root.querySelector<HTMLButtonElement>('[data-ff-skip]')!;
  const replayBtn = root.querySelector<HTMLButtonElement>('[data-ff-replay]')!;
  const pillProgress = root.querySelector<HTMLElement>('[data-ff-pill-progress]')!;
  const progressBar = root.querySelector<HTMLElement>('[data-ff-progress]')!;
  const progressFill = root.querySelector<HTMLElement>('[data-ff-progress-fill]')!;
  const status = root.querySelector<HTMLElement>('[data-ff-status]')!;
  const stamp = root.querySelector<HTMLElement>('[data-ff-stamp]')!;
  const stepEls = new Map<FirstFlightStep, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-ff-step]')) {
    const step = el.dataset.ffStep as FirstFlightStep | undefined;
    if (step) stepEls.set(step, el);
  }

  let state: FirstFlightState = readState();
  let open = false;
  let closeAnimation = 0;
  let autoTimer: number | undefined;

  sync();
  root.dataset.ffReady = '1';

  toggle.addEventListener('click', () => {
    if (open) {
      closePanel(true);
    } else {
      openPanel({ focus: true });
    }
  });

  closeBtn.addEventListener('click', () => closePanel(true));
  skipBtn.addEventListener('click', () => closePanel(true));
  replayBtn.addEventListener('click', () => {
    state = resetFirstFlight();
    writeState(state);
    sync();
    openPanel({ focus: true });
    void animateProgress();
  });

  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closePanel(true);
    }
  });

  // 自动展开时焦点不在面板里，键盘用户也必须能 Esc 收起。
  window.addEventListener('keydown', (event) => {
    if (open && event.key === 'Escape') closePanel(true);
  });

  for (const [step, el] of stepEls) {
    el.addEventListener('click', (event) => {
      // 会议页是真实导航：先落盘，再让浏览器走。
      if (step === 'overlap') {
        if (!state.done.includes(step)) {
          state = markFirstFlightStep(state, step);
          writeState(state);
          sync();
        }
        return;
      }

      event.preventDefault();
      if (step === 'find') {
        window.dispatchEvent(new CustomEvent('wc:first-flight:open-drawer'));
        closePanel(false);
      } else if (step === 'challenge') {
        window.dispatchEvent(new CustomEvent('wc:first-flight:start-hunt'));
        closePanel(false);
      }
    });
  }

  window.addEventListener('wc:city-added', () => {
    markStep('find');
  });
  window.addEventListener('wc:hunt-complete', () => {
    markStep('challenge');
  });

  // 首次访问：桌面自动展开一次；移动端只给药丸一点呼吸，不盖地球。
  if (!state.dismissed && !isFirstFlightComplete(state)) {
    if (document.documentElement.dataset.focus === '1') return;
    if (window.matchMedia('(min-width: 48rem)').matches) {
      const schedule = (): void => {
        autoTimer = window.setTimeout(() => {
          if (!open && !state.dismissed && !isFirstFlightComplete(state)) {
            openPanel({ focus: false });
          }
        }, 1200);
      };
      if (document.readyState === 'complete') schedule();
      else window.addEventListener('load', schedule, { once: true });
    }
  }

  /* ── 状态与 DOM ─────────────────────────────────────── */

  function readState(): FirstFlightState {
    try {
      return parseFirstFlightState(localStorage.getItem(FIRST_FLIGHT_STORAGE_KEY));
    } catch {
      return parseFirstFlightState(null);
    }
  }

  function writeState(next: FirstFlightState): void {
    try {
      localStorage.setItem(FIRST_FLIGHT_STORAGE_KEY, serializeFirstFlightState(next));
    } catch {
      /* 隐私模式：不存就不存，本页仍然可完成 */
    }
  }

  function markStep(step: FirstFlightStep): void {
    if (state.done.includes(step)) return;
    state = markFirstFlightStep(state, step);
    writeState(state);
    sync();
    if (isFirstFlightComplete(state)) {
      void animateStamp();
      window.clearTimeout(autoTimer);
      window.setTimeout(() => {
        if (open && isFirstFlightComplete(state)) closePanel(false);
      }, 2800);
    }
  }

  function sync(): void {
    const done = firstFlightProgress(state);
    const complete = isFirstFlightComplete(state);
    root.dataset.complete = complete ? '1' : '0';
    pillProgress.textContent = `${done}/${FIRST_FLIGHT_TOTAL}`;
    status.textContent = complete
      ? (root.dataset.ffCompleteLabel ?? `${done}/${FIRST_FLIGHT_TOTAL}`)
      : `${done}/${FIRST_FLIGHT_TOTAL}`;
    progressBar.setAttribute('aria-valuenow', String(done));
    progressFill.style.transform = `scaleX(${done / FIRST_FLIGHT_TOTAL})`;
    for (const [step, el] of stepEls) {
      el.dataset.done = state.done.includes(step) ? '1' : '0';
    }
    skipBtn.hidden = complete;
    replayBtn.hidden = !complete;
    if (!complete) {
      stamp.style.removeProperty('opacity');
      stamp.style.removeProperty('visibility');
      stamp.style.removeProperty('transform');
    }
  }

  /* ── 开关与动效 ─────────────────────────────────────── */

  function openPanel(options: { focus: boolean }): void {
    if (open) return;
    open = true;
    closeAnimation += 1;
    window.clearTimeout(autoTimer);
    window.dispatchEvent(new CustomEvent('wc:first-flight:close-drawer'));
    root.dataset.open = '1';
    window.dispatchEvent(new CustomEvent('wc:first-flight:panel-open'));
    toggle.setAttribute('aria-expanded', 'true');
    panel.style.display = 'block';
    panel.style.visibility = 'visible';
    if (options.focus) {
      window.setTimeout(() => panel.focus({ preventScroll: true }), 0);
    }
    void animateOpen();
  }

  function closePanel(dismiss: boolean): void {
    if (!open) return;
    open = false;
    window.dispatchEvent(new CustomEvent('wc:first-flight:panel-close'));
    const token = ++closeAnimation;
    toggle.setAttribute('aria-expanded', 'false');
    if (dismiss && !state.dismissed) {
      state = dismissFirstFlight(state);
      writeState(state);
    }
    void animateClose(token);
  }

  async function animateOpen(): Promise<void> {
    const token = closeAnimation;
    const gsap = await loadGsap();
    if (open === false || token !== closeAnimation) return;
    if (!gsap) {
      panel.style.opacity = '1';
      panel.style.transform = 'none';
      return;
    }
    const rows = [...stepEls.values()];
    gsap.killTweensOf([panel, ...rows]);
    gsap.fromTo(
      panel,
      { autoAlpha: 0, y: 10 },
      { autoAlpha: 1, y: 0, duration: 0.26, ease: 'power2.out' },
    );
    gsap.fromTo(
      rows,
      { autoAlpha: 0, y: 8 },
      { autoAlpha: 1, y: 0, duration: 0.22, stagger: 0.06, delay: 0.04, ease: 'power2.out' },
    );
  }

  async function animateClose(token: number): Promise<void> {
    const gsap = await loadGsap();
    if (token !== closeAnimation) return;
    const finish = (): void => {
      if (open || token !== closeAnimation) return;
      delete root.dataset.open;
      panel.style.display = 'none';
      panel.style.visibility = 'hidden';
      panel.style.opacity = '0';
      panel.style.transform = 'translateY(8px)';
      toggle.focus({ preventScroll: true });
    };
    if (!gsap) {
      finish();
      return;
    }
    gsap.killTweensOf(panel);
    gsap.to(panel, {
      autoAlpha: 0,
      y: 8,
      duration: 0.18,
      ease: 'power2.in',
      onComplete: finish,
    });
  }

  function animateProgress(): void {
    progressFill.style.transition = prefersReducedMotion() ? 'none' : '';
    progressFill.style.transform = `scaleX(${firstFlightProgress(state) / FIRST_FLIGHT_TOTAL})`;
  }

  async function animateStamp(): Promise<void> {
    const gsap = await loadGsap();
    if (!gsap || !open) return;
    gsap.killTweensOf(stamp);
    gsap.fromTo(
      stamp,
      { autoAlpha: 0, scale: 0.7, rotate: -18 },
      { autoAlpha: 1, scale: 1, rotate: -8, duration: 0.45, ease: 'back.out(1.7)' },
    );
  }
}
