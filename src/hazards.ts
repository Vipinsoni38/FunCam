import type { Graphics } from 'pixi.js';
import type { Face } from './tracker';

export type Kind = 'arrow' | 'duck' | 'limbo' | 'drop';
export type Outcome = 'glass' | 'head' | 'dodged' | 'caught' | null;
export const SHOUT: Record<Kind, string> = { arrow: 'Duck!', duck: 'Dodge!', limbo: 'Limbo!', drop: 'Catch it!' };

/** The part of a player that can be hit, in screen pixels. (gx, gy) is the middle of the glass base. */
export interface Target { face: Face; h: number; gx: number; gy: number }
export interface Lane { left: number; right: number }

const GW = 0.42, GH = 0.57; // glass size in face-heights
const WARN = 0.7;           // seconds of warning before anything moves

/** One thing flying at one player. Everything is aimed at where the player was when it launched. */
export class Hazard {
  done = false;
  private age = 0;
  private x: number; private y: number; private vx = 0; private vy = 0;
  private angle = 0; private spin = 0;
  private h: number;
  private judged = false;
  private loose = false;                                  // bounced off, now just tumbling away
  private stuck: { x: number; y: number; t: number } | null = null;
  private barY = 0;

  constructor(readonly kind: Kind, readonly owner: number, private lane: Lane, readonly dir: number, t: Target, travel: number) {
    const h = (this.h = t.h);
    if (kind === 'arrow') {
      this.x = dir > 0 ? lane.left : lane.right; this.y = t.gy - GH * h * 0.6;
      this.vx = (t.gx - this.x) / travel;
    } else if (kind === 'limbo') {
      this.x = lane.left; this.y = -40;
      this.barY = t.gy - GH * h + 0.42 * h;
      this.vy = (this.barY - this.y) / travel;
    } else {
      this.x = Math.max(lane.left + h * 0.4, Math.min(lane.right - h * 0.4, t.gx + (kind === 'drop' ? dir * h * 0.7 : 0)));
      this.y = -h * 0.4;
      this.vy = (t.gy - this.y) / travel;
    }
  }

  update(dt: number, t: Target | null): Outcome {
    this.age += dt;
    if (this.stuck) { this.stuck.t -= dt; if (this.stuck.t <= 0 || !t) this.done = true; return null; }
    if (this.loose) {
      this.vy += 1500 * dt; this.x += this.vx * dt; this.y += this.vy * dt; this.angle += this.spin * dt;
      this.done = this.y > innerHeight + this.h;
      return null;
    }
    if (this.age < WARN) return null;
    return this.kind === 'limbo' ? this.limbo(dt, t) : this.fly(dt, t);
  }

  private fly(dt: number, t: Target | null): Outcome {
    const h = this.h, arrow = this.kind === 'arrow';
    this.x += this.vx * dt; this.y += this.vy * dt;
    if (arrow ? (this.dir > 0 ? this.x - h > this.lane.right : this.x + h < this.lane.left) : this.y > innerHeight + h) this.done = true;
    if (!t || this.judged) return null;

    // An arrow is a line from its tip backwards; the rest are roughly round.
    const r = arrow ? 0.03 * h : this.kind === 'drop' ? 0.2 * h : 0.16 * h;
    const x0 = arrow ? Math.min(this.x, this.x - this.dir * h * 0.9) : this.x, x1 = arrow ? Math.max(this.x, this.x - this.dir * h * 0.9) : this.x;
    const glass = x1 + r > t.gx - (GW / 2) * t.h && x0 - r < t.gx + (GW / 2) * t.h && this.y + r > t.gy - GH * t.h && this.y - r < t.gy;
    if (this.kind === 'drop') {
      if (glass) { this.judged = this.done = true; return 'caught'; }
      return null;
    }
    const head = Math.hypot(this.x - t.face.x, this.y - t.face.y) < 0.46 * t.h + r;
    if (glass || head) {
      this.judged = true;
      if (arrow && head && !glass) this.stuck = { x: (this.x - t.face.x) / t.h, y: (this.y - t.face.y) / t.h, t: 1.8 };
      else this.bounce(t);
      return glass ? 'glass' : 'head';
    }
    const past = arrow ? (this.dir > 0 ? x0 > t.gx + 0.5 * t.h : x1 < t.gx - 0.5 * t.h) : this.y > t.face.y + 0.6 * t.h;
    if (past) { this.judged = true; return 'dodged'; }
    return null;
  }

  private bounce(t: Target) {
    this.loose = true;
    const side = this.kind === 'arrow' ? -this.dir : Math.sign(this.x - t.gx) || this.dir;
    this.vx = side * t.h * 1.6; this.vy = -t.h * 2.4; this.spin = side * 7;
  }

  private limbo(dt: number, t: Target | null): Outcome {
    const down = (this.barY + 40) / this.vy, since = this.age - WARN;
    if (this.judged || since > down + 1.1) this.y -= 900 * dt;
    else this.y = Math.min(this.barY, this.y + this.vy * dt);
    if (this.y < -60) this.done = true;
    if (this.judged || !t) return null;
    if (this.y > t.gy - (GH - 0.05) * t.h) { this.judged = true; return 'glass'; }
    if (since > down + 1.1) { this.judged = true; return 'dodged'; }
    return null;
  }

  draw(g: Graphics, t: Target | null) {
    const h = this.h;
    if (this.age < WARN) { // blinking arrowhead at the edge it will come from
      if (this.age % 0.35 > 0.22) return;
      const color = this.kind === 'drop' ? 0x4cc9f0 : 0xff2e5e, s = h * 0.2;
      if (this.kind === 'arrow') {
        const x = this.x + this.dir * s * 0.6;
        g.poly([x, this.y - s, x + this.dir * s * 1.5, this.y, x, this.y + s]).fill(color).stroke({ color: 0xffffff, width: 4, join: 'round' });
      } else {
        const x = this.kind === 'limbo' ? (this.lane.left + this.lane.right) / 2 : this.x, y = 100;
        g.poly([x - s, y, x, y + s * 1.5, x + s, y]).fill(color).stroke({ color: 0xffffff, width: 4, join: 'round' });
      }
      return;
    }
    let { x, y } = this;
    if (this.stuck && t) { x = t.face.x + this.stuck.x * t.h; y = t.face.y + this.stuck.y * t.h; }
    const a = this.stuck ? Math.sin(this.age * 30) * 0.12 * this.stuck.t : this.angle, c = Math.cos(a), s = Math.sin(a);
    const at = (u: number, v: number): [number, number] => [x + (u * c - v * s) * h, y + (u * s + v * c) * h];

    if (this.kind === 'arrow') {
      const d = -this.dir; // local axis pointing back towards the feathers
      g.moveTo(...at(d * 0.08, 0)).lineTo(...at(d * 0.9, 0)).stroke({ color: 0xffffff, width: h * 0.085, cap: 'round' });
      g.moveTo(...at(d * 0.08, 0)).lineTo(...at(d * 0.9, 0)).stroke({ color: 0xb8692e, width: h * 0.05, cap: 'round' });
      for (const e of [-1, 1]) g.poly([...at(d * 0.68, 0), ...at(d * 0.8, e * 0.12), ...at(d * 1, e * 0.12), ...at(d * 0.9, 0)]).fill(0x1ee3cf).stroke({ color: 0xffffff, width: h * 0.015 });
      g.poly([...at(0, -0.13), ...at(0, 0.13), ...at(d * 0.07, 0.09), ...at(d * 0.13, 0.03), ...at(d * 0.13, -0.03), ...at(d * 0.07, -0.09)])
        .fill(0xff2e5e).stroke({ color: 0xffffff, width: h * 0.02, join: 'round' });
    } else if (this.kind === 'duck') {
      g.ellipse(...at(0, 0.08), h * 0.24, h * 0.15).circle(...at(0.12, -0.1), h * 0.13).stroke({ color: 0xffffff, width: h * 0.05 });
      g.ellipse(...at(0, 0.08), h * 0.24, h * 0.15).circle(...at(0.12, -0.1), h * 0.13).fill(0xffd60a);
      g.poly([...at(0.22, -0.13), ...at(0.36, -0.08), ...at(0.22, -0.03)]).fill(0xff7b00);
      g.circle(...at(0.15, -0.14), h * 0.025).fill(0x24083f);
      g.ellipse(...at(-0.05, 0.07), h * 0.1, h * 0.06).fill(0xf4b400);
    } else if (this.kind === 'drop') {
      const pulse = 1 + Math.sin(this.age * 8) * 0.06;
      g.circle(x, y, h * 0.3 * pulse).fill({ color: 0xbdf3ff, alpha: 0.3 });
      g.moveTo(...at(0, -0.27)).bezierCurveTo(...at(0.06, -0.12), ...at(0.17, -0.02), ...at(0.17, 0.07))
        .bezierCurveTo(...at(0.17, 0.27), ...at(-0.17, 0.27), ...at(-0.17, 0.07)).bezierCurveTo(...at(-0.17, -0.02), ...at(-0.06, -0.12), ...at(0, -0.27))
        .fill(0x22b8ee).stroke({ color: 0xffffff, width: h * 0.03 });
      g.circle(...at(-0.06, 0.06), h * 0.035).fill({ color: 0xffffff, alpha: 0.9 });
    } else {
      const w = this.lane.right - this.lane.left, b = h * 0.12, n = 12;
      g.rect(this.lane.left, y - b, w, b).fill(0xffffff);
      for (let i = 0; i < n; i++) {
        const u = this.lane.left + (i / n) * w, k = w / n / 2;
        g.poly([u, y, u + b * 0.5, y - b, u + b * 0.5 + k, y - b, u + k, y]).fill(0xff2e88);
      }
    }
  }
}
