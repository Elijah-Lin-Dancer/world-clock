import { animate } from 'motion';
import type { GuideRefs, MotionAdapter } from './shared';

const EASE = [0.22, 1, 0.36, 1] as const;
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

function prefersReduced(): boolean {
  return window.matchMedia(REDUCED_QUERY).matches;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

type Controls = { stop: () => void };

/**
 * Motion adapter. `animate()` is the only animation API used; the same DOM
 * and timings as the CSS/GSAP versions. Controls are retained so replay and
 * route teardown can stop in-flight work.
 */
export function createMotionAdapter(): MotionAdapter {
  let controls: Controls[] = [];
  let reduced = prefersReduced();

  const stopAll = (): void => {
    for (const control of controls) control.stop();
    controls = [];
  };

  const run = (element: Element, keyframes: Record<string, unknown>, options: Record<string, unknown>): Controls => {
    const control = animate(element, keyframes, options) as Controls;
    controls.push(control);
    return control;
  };

  const setGuideInitial = (refs: GuideRefs): void => {
    refs.card.style.opacity = '0';
    refs.card.style.transform = 'translateY(14px) scale(0.985)';
    refs.title.style.opacity = '0';
    refs.title.style.transform = 'translateY(8px)';
    for (const task of refs.tasks) {
      task.style.opacity = '0';
      task.style.transform = 'translateY(8px)';
      const check = task.querySelector<HTMLElement>('.guide-check');
      if (check) {
        check.style.opacity = '';
        check.style.transform = '';
      }
    }
    refs.progressWrap.style.opacity = '0';
    refs.status.style.opacity = '1';
    refs.statusLine.style.opacity = '0';
    refs.stamp.style.opacity = '0';
    refs.stamp.style.transform = 'scale(0.7) rotate(-10deg)';
  };

  return {
    engine: 'motion',

    prepareGuide(refs) {
      stopAll();
      reduced = prefersReduced();
      setGuideInitial(refs);
    },

    enterGuide(refs) {
      stopAll();
      reduced = prefersReduced();

      if (reduced) {
        refs.card.style.opacity = '1';
        refs.card.style.transform = 'translateY(0) scale(1)';
        refs.title.style.opacity = '1';
        refs.title.style.transform = 'translateY(0)';
        for (const task of refs.tasks) {
          task.style.opacity = '1';
          task.style.transform = 'translateY(0)';
        }
        refs.progressWrap.style.opacity = '1';
        refs.statusLine.style.opacity = '1';
        return;
      }

      run(refs.card, { opacity: [0, 1], y: [14, 0], scale: [0.985, 1] }, { duration: 0.42, ease: EASE });
      run(refs.title, { opacity: [0, 1], y: [8, 0] }, { duration: 0.28, delay: 0.12, ease: EASE });
      refs.tasks.forEach((task, index) => {
        run(task, { opacity: [0, 1], y: [8, 0] }, { duration: 0.28, delay: 0.18 + index * 0.08, ease: EASE });
      });
      run(refs.progressWrap, { opacity: [0, 1] }, { duration: 0.28, delay: 0.36, ease: EASE });
      run(refs.statusLine, { opacity: [0, 1] }, { duration: 0.28, delay: 0.42, ease: EASE });
    },

    resetGuide(refs) {
      stopAll();
      setGuideInitial(refs);
    },

    completeTask(refs, index) {
      const task = refs.tasks[index];
      if (!task) return;
      const check = task.querySelector<HTMLElement>('.guide-check');
      if (reduced) {
        task.style.transform = 'scale(1)';
        if (check) {
          check.style.opacity = '1';
          check.style.transform = 'scale(1)';
        }
        return;
      }
      run(task, { scale: [0.985, 1] }, { duration: 0.18, ease: EASE });
      if (check) {
        run(check, { opacity: [0, 1], scale: [0.55, 1] }, { duration: 0.22, ease: [0.34, 1.56, 0.64, 1] });
      }
    },

    setProgress(path, offset, immediate = false) {
      if (immediate || reduced) {
        path.style.strokeDashoffset = String(offset);
        return;
      }
      run(path, { strokeDashoffset: offset }, { duration: 0.42, ease: EASE });
    },

    stamp(refs) {
      if (reduced) {
        refs.stamp.style.opacity = '1';
        refs.stamp.style.transform = 'scale(1) rotate(-8deg)';
        return;
      }
      run(
        refs.stamp,
        { opacity: [0, 1], scale: [0.7, 1], rotate: [-10, -8] },
        { duration: 0.42, ease: [0.34, 1.56, 0.64, 1] },
      );
    },

    enterCity(card, index) {
      if (reduced) {
        card.style.opacity = '1';
        card.style.transform = 'translateY(0)';
        return;
      }
      run(card, { opacity: [0, 1], y: [12, 0] }, { duration: 0.32, delay: index * 0.06, ease: EASE });
    },

    async exitCity(card) {
      if (reduced) return;
      const control = animate(card, { opacity: 0, y: -8 }, { duration: 0.2, ease: EASE });
      controls.push(control as Controls);
      await Promise.race([control.finished, wait(320)]);
    },

    layoutCard(card, dx, dy) {
      if (reduced) return;
      run(card, { x: [dx, 0], y: [dy, 0] }, { duration: 0.28, ease: EASE });
    },

    cleanup() {
      stopAll();
    },
  };
}
