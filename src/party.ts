import type { Graphics } from 'pixi.js';
import type { Face } from './tracker';

export const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
export const shuffle = <T>(a: readonly T[]): T[] => {
  const o = [...a];
  for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
  return o;
};

export const NAMES = ['DJ Drizzle', 'Captain Wobble', 'Sir Spillsalot', 'Disco Dave', 'Lady Splash', 'The Human Coaster', 'Big Sip', 'Moist Mike', 'Professor Puddle', 'Queen Slosh', 'Tsunami Tina', 'Slippy McGee'];
export const PRAISE = ['Smooth!', 'Nailed it!', 'Ooh yeah!', 'Matrix!', 'Iconic!', 'Too easy!'];
export const FAILS = ['Oh no!', 'Splash!', 'Awkward…', 'Yikes!', 'Soggy!'];
export const SMASHES = ['Clean up on aisle you!', 'That was my best glass!', 'And it is gone!', 'Somebody get a mop!'];
export const DARES = [
  'Do your best chicken impression', 'Talk like a pirate until the next match', 'Give the winner a dramatic acceptance speech, on their behalf',
  'Do 10 seconds of solo disco', 'Let the group pick your next profile emoji', 'Sing the chorus of the last song you played',
  'Moonwalk across the room', 'Compliment everyone here in one breath', 'Walk like a supermodel to the fridge and back', 'Do your best evil villain laugh',
];

type At = (x: number, y: number) => [number, number];
type Costume = (g: Graphics, at: At, h: number, f: Face) => void;
const INK = 0x1b0b33;

/** Drawn on the face. `at` takes face-height units from between the eyes, already rotated. Tops stay clear for the glass. */
export const COSTUMES: Costume[] = [
  function heartShades(g, at, h) {
    for (const e of [-1, 1]) {
      const pts: number[] = [];
      for (let i = 0; i < 28; i++) {
        const t = (i / 28) * Math.PI * 2;
        pts.push(...at(e * 0.21 + 0.0118 * 16 * Math.sin(t) ** 3, -0.0118 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))));
      }
      g.poly(pts).fill({ color: 0xff2e88, alpha: 0.88 }).stroke({ color: 0xffffff, width: h * 0.022, join: 'round' });
    }
    g.moveTo(...at(-0.05, -0.05)).lineTo(...at(0.05, -0.05)).stroke({ color: 0xffffff, width: h * 0.035 });
  },
  function starShades(g, at, h) {
    for (const e of [-1, 1]) {
      const pts: number[] = [];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 0.11 : 0.215;
        pts.push(...at(e * 0.21 + Math.cos(a) * r, Math.sin(a) * r));
      }
      g.poly(pts).fill({ color: INK, alpha: 0.85 }).stroke({ color: 0xffe03d, width: h * 0.035, join: 'round' });
    }
    g.moveTo(...at(-0.06, -0.02)).lineTo(...at(0.06, -0.02)).stroke({ color: 0xffe03d, width: h * 0.035 });
  },
  function clown(g, at, h, f) {
    for (const e of [-1, 1]) {
      g.circle(...at(e * 0.27, 0.27), h * 0.09).fill({ color: 0xff3d8b, alpha: 0.6 });
      g.ellipse(...at(e * 0.2, 0), h * 0.035, h * 0.17).fill({ color: 0x1ee3cf, alpha: 0.65 });
    }
    g.circle(f.nose.x, f.nose.y, h * 0.12).fill(0xf5203e);
    g.circle(f.nose.x - h * 0.035, f.nose.y - h * 0.04, h * 0.03).fill({ color: 0xffffff, alpha: 0.85 });
  },
  function gentleman(g, at, h) {
    for (const e of [-1, 1]) {
      g.moveTo(...at(0, 0.37)).bezierCurveTo(...at(e * 0.1, 0.27), ...at(e * 0.24, 0.35), ...at(e * 0.36, 0.23))
        .bezierCurveTo(...at(e * 0.36, 0.42), ...at(e * 0.12, 0.5), ...at(0, 0.4)).fill(INK);
    }
    g.circle(...at(0.21, 0), h * 0.16).fill({ color: 0xffffff, alpha: 0.18 }).stroke({ color: 0xffd23d, width: h * 0.035 });
    g.moveTo(...at(0.36, 0.04)).lineTo(...at(0.42, 0.6)).stroke({ color: 0xffd23d, width: h * 0.015 });
  },
  function cat(g, at, h, f) {
    for (const e of [-1, 1]) {
      g.poly([...at(e * 0.48, -0.3), ...at(e * 0.5, -0.78), ...at(e * 0.24, -0.52)]).fill(0xff8a1f).stroke({ color: INK, width: h * 0.025, join: 'round' });
      g.poly([...at(e * 0.45, -0.39), ...at(e * 0.46, -0.65), ...at(e * 0.32, -0.51)]).fill(0xffb6d3);
      for (const k of [-1, 0, 1]) g.moveTo(...at(e * 0.16, 0.29 + k * 0.03)).lineTo(...at(e * 0.52, 0.27 + k * 0.09)).stroke({ color: 0xffffff, width: h * 0.018, cap: 'round' });
    }
    g.circle(f.nose.x, f.nose.y, h * 0.065).fill(0xff6f91);
  },
];

const LIGHTS = [0xff2e88, 0xffe03d, 0x1ee3cf, 0x8b5cff, 0xff8a1f];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Sweeping beams and mirror-ball dots. Pulses stay soft and near two a second, never strobing. */
export function drawLights(g: Graphics, beat: number, energy: number) {
  const W = innerWidth, H = innerHeight, slow = calm.matches ? 0 : 1;
  const pulse = slow * (1 - (beat % 1)) ** 2;
  const shift = Math.floor(beat / 4);
  for (let i = 0; i < 6; i++) {
    const left = i % 2 === 0, x = left ? -20 : W + 20;
    const a = (left ? 0.62 : Math.PI - 0.62) + Math.sin(beat * 0.39 * slow + i * 1.9) * 0.55;
    const r = Math.hypot(W, H), s = 0.075;
    g.poly([x, -20, x + Math.cos(a - s) * r, Math.sin(a - s) * r, x + Math.cos(a + s) * r, Math.sin(a + s) * r])
      .fill({ color: LIGHTS[(i + shift) % LIGHTS.length], alpha: energy * (0.13 + pulse * 0.09) });
  }
  for (let i = 0; i < 44; i++) {
    const u = ((i * 0.618 + beat * 0.012 * slow) % 1) * 1.1 - 0.05, v = (i * 0.377 + Math.sin(beat * 0.1 * slow + i) * 0.03) % 1;
    g.ellipse(u * W, v * H, H * 0.016, H * 0.011).fill({ color: LIGHTS[(i + shift) % LIGHTS.length], alpha: energy * (0.28 + pulse * 0.25) });
  }
}
