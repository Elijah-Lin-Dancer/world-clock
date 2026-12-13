import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import type { GuideRefs, MotionAdapter } from './shared';

gsap.registerPlugin(CustomEase);

const EASE = CustomEase.create('labEase', 'M0,0 C0.22,1 0.36,1 1,1');
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

function prefersReduced(): boolean {
  return window.matchMedia(REDUCED_QUERY).matches;
}

/**
 * GSAP adapter. Timelines are kept so replay can kill the previous run before
 * starting a new one; this is the interrupt/cleanup part of the comparison.
 */
export function createGsapAdapter(root: HTMLElement): MotionAdapter {
  let guideTimeline: ReturnType<typeof gsap.timeline> | null = null;
  let reduced = prefersReduced();

  const killGuide = (): void => {
    guideTimeline?.kill();
    guideTimeline = null;
  };

  const setGuideInitial = (refs: GuideRefs): void => {
    gsap.set(refs.card, { opacity: 0, y: 14, scale: 0.985 });
    gsap.set(refs.title, { opacity: 0, y: 8 });
    gsap.set(refs.tasks, { opacity: 0, y: 8, scale: 1 });
    gsap.set(refs.progressWrap, { opacity: 0 });
    gsap.set(refs.statusLine, { opacity: 0 });
    gsap.set(refs.stamp, { opacity: 0, scale: 0.7, rotate: -10 });
    for (const task of refs.tasks) {
      const check = task.querySelector<HTMLElement>('.guide-check');
      if (!check) continue;
      gsap.killTweensOf(check);
      gsap.set(check, { clearProps: 'opacity,transform' });
    }
  };

  return {
    engine: 'gsap',

    prepareGuide(refs) {
      killGuide();
      reduced = prefersReduced();
      setGuideInitial(refs);
    },

    enterGuide(refs) {
      killGuide();
      reduced = prefersReduced();

      if (reduced) {
        gsap.set(refs.card, { opacity: 1, y: 0, scale: 1 });
        gsap.set(refs.title, { opacity: 1, y: 0 });
        gsap.set(refs.tasks, { opacity: 1, y: 0 });
        gsap.set(refs.progressWrap, { opacity: 1 });
        gsap.set(refs.statusLine, { opacity: 1 });
        return;
      }

      const tl = gsap.timeline({ defaults: { ease: EASE, overwrite: 'auto' } });
      tl.fromTo(
        refs.card,
        { opacity: 0, y: 14, scale: 0.985 },
        { opacity: 1, y: 0, scale: 1, duration: 0.42 },
      )
        .fromTo(refs.title, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.28 }, 0.12)
        .fromTo(
          refs.tasks,
          { opacity: 0, y: 8 },
          { opacity: 1, y: 0, duration: 0.28, stagger: 0.08 },
          0.18,
        )
        .fromTo(refs.progressWrap, { opacity: 0 }, { opacity: 1, duration: 0.28 }, 0.36)
        .fromTo(refs.statusLine, { opacity: 0 }, { opacity: 1, duration: 0.28 }, 0.42);
      guideTimeline = tl;
    },

    resetGuide(refs) {
      killGuide();
      setGuideInitial(refs);
    },

    completeTask(refs, index) {
      const task = refs.tasks[index];
      if (!task) return;
      const check = task.querySelector<HTMLElement>('.guide-check');
      if (reduced) {
        gsap.set(task, { scale: 1 });
        if (check) gsap.set(check, { opacity: 1, scale: 1 });
        return;
      }
      gsap.fromTo(task, { scale: 0.985 }, { scale: 1, duration: 0.18, ease: EASE, overwrite: 'auto' });
      if (check) {
        gsap.fromTo(
          check,
          { opacity: 0, scale: 0.55 },
          { opacity: 1, scale: 1, duration: 0.22, ease: 'back.out(1.8)', overwrite: 'auto' },
        );
      }
    },

    setProgress(path, offset, immediate = false) {
      if (immediate || reduced) {
        gsap.set(path, { strokeDashoffset: offset });
        return;
      }
      gsap.to(path, {
        strokeDashoffset: offset,
        duration: 0.42,
        ease: EASE,
        overwrite: 'auto',
      });
    },

    stamp(refs) {
      if (reduced) {
        gsap.set(refs.stamp, { opacity: 1, scale: 1, rotate: -8 });
        return;
      }
      gsap.fromTo(
        refs.stamp,
        { opacity: 0, scale: 0.7, rotate: -10 },
        { opacity: 1, scale: 1, rotate: -8, duration: 0.42, ease: 'back.out(1.7)', overwrite: 'auto' },
      );
    },

    enterCity(card, index) {
      if (reduced) {
        gsap.set(card, { opacity: 1, y: 0 });
        return;
      }
      gsap.fromTo(
        card,
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: 0.32, delay: index * 0.06, ease: EASE, overwrite: 'auto' },
      );
    },

    exitCity(card) {
      if (reduced) return Promise.resolve();
      return new Promise<void>((resolve) => {
        let settled = false;
        const finish = (): void => {
          if (settled) return;
          settled = true;
          resolve();
        };
        gsap.to(card, {
          opacity: 0,
          y: -8,
          duration: 0.2,
          ease: EASE,
          overwrite: 'auto',
          onComplete: finish,
        });
        window.setTimeout(finish, 320);
      });
    },

    layoutCard(card, dx, dy) {
      if (reduced) return;
      gsap.killTweensOf(card, 'x,y');
      gsap.fromTo(
        card,
        { x: dx, y: dy },
        { x: 0, y: 0, duration: 0.28, ease: EASE, overwrite: 'auto' },
      );
    },

    cleanup() {
      killGuide();
      gsap.killTweensOf(root.querySelectorAll('*'));
    },
  };
}
