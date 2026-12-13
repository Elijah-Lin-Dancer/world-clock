import type { GuideRefs, MotionAdapter } from './shared';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
const OUT_MS = 220;

function prefersReduced(): boolean {
  return window.matchMedia(REDUCED_QUERY).matches;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * CSS baseline: no animation API is called from JS. State classes trigger
 * stylesheet keyframes/transitions; the adapter only waits for exit timing.
 */
export function createCssAdapter(): MotionAdapter {
  let stampTimer = 0;

  const clearStamp = (refs: GuideRefs): void => {
    window.clearTimeout(stampTimer);
    refs.card.classList.remove('is-stamped');
    refs.card.removeAttribute('data-stamped');
  };

  return {
    engine: 'css',

    prepareGuide(refs) {
      clearStamp(refs);
      refs.card.classList.remove('is-run');
    },

    enterGuide(refs) {
      refs.card.classList.remove('is-run');
      void refs.card.offsetWidth;
      refs.card.classList.add('is-run');
    },

    resetGuide(refs) {
      clearStamp(refs);
      refs.card.classList.remove('is-run');
    },

    completeTask() {
      // State changes (`data-done`, progress offset) are styled by lab.css.
    },

    setProgress(path, offset, immediate = false) {
      if (immediate) {
        path.style.transition = 'none';
        path.style.strokeDashoffset = String(offset);
        void path.getBoundingClientRect();
        path.style.transition = '';
        return;
      }
      path.style.strokeDashoffset = String(offset);
    },

    stamp(refs) {
      refs.card.classList.remove('is-stamped');
      void refs.card.offsetWidth;
      refs.card.classList.add('is-stamped');
      window.clearTimeout(stampTimer);
      stampTimer = window.setTimeout(() => refs.card.classList.remove('is-stamped'), 900);
    },

    enterCity(card, index) {
      card.style.setProperty('--i', String(index));
      card.classList.remove('is-run', 'is-leaving');
      void card.offsetWidth;
      card.classList.add('is-run');
    },

    async exitCity(card) {
      if (prefersReduced()) {
        card.remove();
        return;
      }
      card.classList.add('is-leaving');
      await wait(OUT_MS);
      card.remove();
    },

    layoutCard(card, dx, dy) {
      if (prefersReduced()) return;
      card.style.translate = `${dx}px ${dy}px`;
      void card.offsetWidth;
      card.style.translate = '0px 0px';
    },

    cleanup() {
      window.clearTimeout(stampTimer);
    },
  };
}
