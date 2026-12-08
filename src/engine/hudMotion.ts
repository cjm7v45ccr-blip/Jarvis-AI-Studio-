import type { Transition } from 'motion/react';

/**
 * Shared Stark-HUD spring physics & compositor-only scaling presets.
 * Only animates GPU-composited properties (transform, opacity) for silky 60–120fps motion.
 */

export const HUD_SPRING_MODAL: Transition = {
  type: 'spring',
  stiffness: 390,
  damping: 30,
  mass: 0.85,
};

export const HUD_SPRING_PANEL: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export const HUD_SPRING_DRAWER: Transition = {
  type: 'spring',
  stiffness: 360,
  damping: 32,
  mass: 0.88,
};

export const HUD_SPRING_POPOVER: Transition = {
  type: 'spring',
  stiffness: 470,
  damping: 30,
  mass: 0.72,
};

export const HUD_SPRING_ITEM: Transition = {
  type: 'spring',
  stiffness: 430,
  damping: 29,
  mass: 0.78,
};

export const HUD_SPRING_WING: Transition = {
  type: 'spring',
  stiffness: 290,
  damping: 28,
  mass: 0.95,
};

export const HUD_BACKDROP_TRANSITION: Transition = {
  duration: 0.2,
  ease: [0.16, 1, 0.3, 1],
};

export const hudBackdropMotion = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: HUD_BACKDROP_TRANSITION,
} as const;

export const hudModalMotion = {
  initial: { opacity: 0, scale: 0.92, y: 16 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.95, y: 10 },
  transition: HUD_SPRING_MODAL,
} as const;

export const hudCommandPaletteMotion = {
  initial: { opacity: 0, scale: 0.94, y: -16 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.96, y: -10 },
  transition: HUD_SPRING_MODAL,
} as const;

export const hudPopoverMotion = {
  initial: { opacity: 0, scale: 0.92, y: -8 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.95, y: -6 },
  transition: HUD_SPRING_POPOVER,
} as const;

export const hudFloatingPanelMotion = {
  initial: { opacity: 0, scale: 0.9, y: 16 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.92, y: 12 },
  transition: HUD_SPRING_PANEL,
} as const;

export const hudSideToastMotion = {
  initial: { opacity: 0, x: 26, scale: 0.92 },
  animate: { opacity: 1, x: 0, scale: 1 },
  exit: { opacity: 0, x: 22, scale: 0.92 },
  transition: HUD_SPRING_PANEL,
} as const;

export const hudBottomToastMotion = {
  initial: { opacity: 0, y: 20, scale: 0.94 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 14, scale: 0.95 },
  transition: HUD_SPRING_PANEL,
} as const;

export const hudDrawerRightMotion = {
  initial: { opacity: 0, x: 32, scale: 0.985 },
  animate: { opacity: 1, x: 0, scale: 1 },
  exit: { opacity: 0, x: 28, scale: 0.985 },
  transition: HUD_SPRING_DRAWER,
} as const;
