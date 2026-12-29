import type { Face } from './tracker';

export const GLASS_ASPECT = 1.35;      // height / width
export const START_LEVEL = 0.9;
const FULL = 0.95;
const G = 49;                          // gravity in face-heights / s²
const EDGE = 0.36;                     // how far the glass can slide before it falls
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** A glass of water on one head. Lengths are in face-heights, so distance to the camera doesn't matter. */
export class Glass {
  level = START_LEVEL;
  x = 0; v = 0;                        // position along the top of the head
  surface = 0; private surfaceV = 0;   // world angle of the water surface
  spilling = 0; spillSide = 1;         // this frame's spill, for particles
  fallen = false;
  private hx = 0; private hy = 0; private vx = 0; private vy = 0; private roll = 0;
  private ready = false;

  constructor(private difficulty: number) {}

  /** Forget motion history, e.g. after the face was lost, so a jump isn't read as a jerk. */
  snap() { this.ready = false; }

  /** Tilt used to draw the glass: it follows the head and tips further near the edge. */
  get angle() { return this.roll + this.x * 0.5; }

  update(dt: number, face: Face, h: number, live: boolean) {
    this.spilling = 0;
    const tx = face.x / h, ty = face.y / h;
    if (!this.ready) {
      this.hx = tx; this.hy = ty; this.vx = this.vy = 0; this.roll = face.roll; this.ready = true;
    }
    const n = Math.max(1, Math.ceil(dt * 120)), s = dt / n;
    for (let i = 0; i < n; i++) this.step(s, tx, ty, face.roll, live);
  }

  private step(dt: number, tx: number, ty: number, roll: number, live: boolean) {
    // A critically damped follower turns jittery positions into a smooth acceleration.
    const o = 14;
    const ax = (tx - this.hx) * o * o - 2 * o * this.vx;
    const ay = (ty - this.hy) * o * o - 2 * o * this.vy;
    this.vx += ax * dt; this.vy += ay * dt;
    this.hx += this.vx * dt; this.hy += this.vy * dt;
    this.roll += (roll - this.roll) * Math.min(1, dt * 16);

    const g = clamp(G - ay, G * 0.45, G * 1.6);
    const target = Math.atan((ax * 0.55 * this.difficulty) / g);
    this.surfaceV += (-100 * (this.surface - target) - 3.6 * this.surfaceV) * dt;
    this.surface = clamp(this.surface + this.surfaceV * dt, -1.1, 1.1);
    if (!live || this.fallen) return;

    // Sliding, with static friction so that small wobbles do nothing.
    const push = Math.sin(this.roll) * g - ax;
    if (Math.abs(this.v) > 0.02 || Math.abs(push) > 0.36 * g) {
      const dir = Math.abs(this.v) > 0.02 ? Math.sign(this.v) : Math.sign(push);
      const before = this.v;
      this.v += (push - dir * 0.2 * g) * 0.19 * this.difficulty * dt;
      if (before !== 0 && Math.sign(before) !== Math.sign(this.v)) this.v = 0;
      this.x += this.v * dt;
    } else this.v = 0;
    if (Math.abs(this.roll) < 0.12) this.x -= this.x * 0.35 * dt; // forgiving: settles when level
    if (Math.abs(this.x) > EDGE) { this.fallen = true; return; }

    const local = this.surface - this.angle;
    const brim = Math.max(0.05, 1 - (Math.tan(Math.min(1.2, Math.abs(local))) * 0.5) / GLASS_ASPECT);
    if (this.level > brim) {
      const lost = Math.min((this.level - brim) * 6, 1.2) * dt;
      this.level -= lost; this.spilling += lost;
      this.spillSide = -Math.sign(local) || 1;
    }
  }

  /** Knocked by something: loses water, and `push` shoves it along the head. */
  jolt(amount: number, push = 0) {
    const lost = Math.min(this.level, amount);
    this.level -= lost; this.v += push; this.surfaceV += (Math.sign(push) || 1) * 4;
    return lost;
  }
  refill(amount: number) { this.level = Math.min(FULL, this.level + amount); }
  /** Spectator sabotage: a sideways blow that is survivable if you hold still. */
  gust(dir: number) { this.v += dir * 0.85; this.surfaceV += dir * 5; }
}
