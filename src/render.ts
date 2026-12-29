import { Application, Graphics } from 'pixi.js';
import { GLASS_ASPECT, type Glass } from './physics';
import type { Hazard, Target } from './hazards';
import { COSTUMES, drawLights } from './party';
import type { Face, Pt } from './tracker';

export const COLORS = [0xffcf33, 0xff6f91];
interface Bit { x: number; y: number; vx: number; vy: number; r: number; spin: number; a: number; life: number; shard: boolean; paper?: number }
interface Falling { x: number; y: number; vx: number; vy: number; a: number; spin: number; w: number; level: number; done: () => void }

export class Renderer {
  private app = new Application();
  private lights = new Graphics();
  private g = new Graphics();
  private bits: Bit[] = [];
  private falling: Falling[] = [];
  private shake = 0;
  private t = 0;

  async init(el: HTMLElement) {
    await this.app.init({
      backgroundAlpha: 0, resizeTo: window, antialias: true, autoDensity: true,
      resolution: Math.min(devicePixelRatio, 2), autoStart: false, preference: 'webgl',
      preserveDrawingBuffer: true, // so photos can include the glass and costume
    });
    el.appendChild(this.app.canvas);
    this.lights.blendMode = 'add';
    this.app.stage.addChild(this.lights, this.g);
  }
  get canvas() { return this.app.canvas; }

  begin(dt: number, beat: number, energy: number) {
    this.t += dt;
    this.g.clear(); this.lights.clear();
    if (energy > 0) drawLights(this.lights, beat, energy);
    this.shake *= Math.exp(-dt * 7);
    this.app.stage.position.set((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
  }

  /** Where the glass base sits on this head. */
  seat(face: Face, h: number, glass: Glass): Pt {
    const r = face.roll, x = glass.x * h, y = glass.x * glass.x * 0.6 * h;
    return { x: face.top.x + Math.cos(r) * x - Math.sin(r) * y, y: face.top.y + Math.sin(r) * x + Math.cos(r) * y };
  }

  glass(face: Face, h: number, glass: Glass, lift = 0) {
    const p = this.seat(face, h, glass);
    this.drawGlass(p.x, p.y - lift, h * 0.42, glass.angle, glass.level, glass.surface - glass.angle);
  }

  private drawGlass(x: number, y: number, w: number, angle: number, level: number, local: number) {
    const H = w * GLASS_ASPECT, c = Math.cos(angle), s = Math.sin(angle), g = this.g;
    const at = (lx: number, ly: number) => [x + lx * c - ly * s, y + lx * s + ly * c];
    const half = (up: number) => (w / 2) * (0.78 + 0.22 * up);
    const body = [...at(-half(0), 0), ...at(half(0), 0), ...at(half(1), -H), ...at(-half(1), -H)];
    g.poly(body).fill({ color: 0xffffff, alpha: 0.2 });
    if (level > 0.01) {
      const surf: number[] = [], slope = Math.tan(Math.max(-1.2, Math.min(1.2, local)));
      for (let i = 0; i <= 10; i++) {
        const u = i / 5 - 1, ripple = Math.sin(this.t * 9 + i) * w * 0.008;
        const up = Math.max(0.02, Math.min(1, level - (slope * u * w * 0.5 + ripple) / H));
        surf.push(...at(u * half(up) * 0.94, -up * H));
      }
      g.poly([...at(half(0) * 0.92, -H * 0.03), ...at(-half(0) * 0.92, -H * 0.03), ...surf]).fill({ color: 0x4cc9f0, alpha: 0.8 });
      g.poly(surf, false).stroke({ color: 0xe0f8ff, width: Math.max(2, w * 0.03) });
    }
    g.poly(body).stroke({ color: 0xffffff, width: Math.max(2.5, w * 0.045), join: 'round', alpha: 0.95 });
    g.poly([...at(-half(0.2) * 0.72, -H * 0.2), ...at(-half(0.8) * 0.72, -H * 0.8)], false)
      .stroke({ color: 0xffffff, width: w * 0.06, alpha: 0.6, cap: 'round' });
  }

  spill(face: Face, h: number, glass: Glass, amount: number, side: number) {
    const p = this.seat(face, h, glass), w = h * 0.42, a = glass.angle;
    const lx = (side * w) / 2, ly = -w * GLASS_ASPECT;
    const n = Math.min(24, Math.floor(amount * 220 + Math.random()));
    for (let i = 0; i < n; i++) this.bits.push({
      x: p.x + lx * Math.cos(a) - ly * Math.sin(a), y: p.y + lx * Math.sin(a) + ly * Math.cos(a),
      vx: side * (40 + Math.random() * 170), vy: -Math.random() * 220,
      r: h * (0.012 + Math.random() * 0.025), spin: 0, a: 0, life: 2, shard: false,
    });
  }

  drop(face: Face, h: number, glass: Glass, done: () => void) {
    const p = this.seat(face, h, glass), d = Math.sign(glass.x) || 1;
    this.falling.push({ ...p, vx: d * h * 1.1, vy: -h * 0.4, a: glass.angle, spin: d * 4.5, w: h * 0.42, level: glass.level, done });
  }

  ring(face: Face, player: number, progress: number) {
    const r = face.h * 0.85, cy = face.y + face.h * 0.05;
    this.g.circle(face.x, cy, r).stroke({ color: 0xffffff, width: 8, alpha: 0.35 });
    if (progress > 0) this.g.moveTo(face.x, cy - r).arc(face.x, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, progress))
      .stroke({ color: COLORS[player], width: 10 });
  }

  costume(face: Face, h: number, index: number) {
    const c = Math.cos(face.roll) * h, s = Math.sin(face.roll) * h;
    COSTUMES[index](this.g, (x, y) => [face.x + x * c - y * s, face.y + x * s + y * c], h, face);
  }

  confetti(x: number, y: number, n: number, dir = -Math.PI / 2, spread = 1.2, power = 900) {
    const colors = [0xff2e88, 0xffe03d, 0x1ee3cf, 0x8b5cff, 0xff8a1f, 0xffffff];
    for (let i = 0; i < n && this.bits.length < 700; i++) {
      const a = dir + (Math.random() - 0.5) * spread, v = power * (0.3 + Math.random() * 0.7);
      this.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 6 + Math.random() * 7, spin: (Math.random() - 0.5) * 12, a: Math.random() * 6, life: 4, shard: false, paper: colors[i % 6] });
    }
  }
  cannons() {
    this.confetti(0, innerHeight * 0.85, 110, -Math.PI / 3, 0.8, 1700);
    this.confetti(innerWidth, innerHeight * 0.85, 110, (-Math.PI * 2) / 3, 0.8, 1700);
  }

  /** Cartoon head for demo mode. */
  head(f: Face, player: number) {
    const c = Math.cos(f.roll) * f.h, s = Math.sin(f.roll) * f.h;
    const at = (x: number, y: number): [number, number] => [f.x + x * c - y * s, f.y + x * s + y * c];
    this.g.circle(...at(0, 0.02), f.h * 0.6).fill(COLORS[player]);
    for (const e of [-1, 1]) this.g.circle(...at(e * 0.21, 0), f.h * 0.07).fill(0x24083f);
    this.g.circle(...at(0, 0.38), f.h * 0.06).fill(0x24083f);
  }

  target(face: Face, h: number, glass: Glass): Target {
    const p = this.seat(face, h, glass);
    return { face, h, gx: p.x, gy: p.y };
  }
  hazard(z: Hazard, t: Target | null) { z.draw(this.g, t); }

  end(dt: number) {
    const floor = innerHeight - 14, grav = 1900;
    this.falling = this.falling.filter((f) => {
      f.vy += grav * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.a += f.spin * dt;
      if (f.y < floor) { this.drawGlass(f.x, f.y, f.w, f.a, f.level, -f.a); return true; }
      for (let i = 0; i < 70; i++) {
        const shard = i < 30, a = -Math.PI * Math.random(), v = 200 + Math.random() * 750;
        this.bits.push({ x: f.x, y: floor - 4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: f.w * (0.04 + Math.random() * 0.1), spin: (Math.random() - 0.5) * 16, a: 0, life: 1.6, shard });
      }
      this.shake = 34; f.done();
      return false;
    });
    this.bits = this.bits.filter((b) => {
      if (b.paper !== undefined) { const drag = Math.exp(-dt * 1.7); b.vx *= drag; b.vy = b.vy * drag + 620 * dt; }
      else b.vy += grav * 0.7 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.spin * dt; b.life -= dt;
      if (b.paper !== undefined) {
        const w = b.r, k = b.r * 0.6 * Math.cos(b.a * 2.3), c = Math.cos(b.a), s = Math.sin(b.a); // k narrows as it flutters
        this.g.poly([b.x - w * c - k * s, b.y - w * s + k * c, b.x + w * c - k * s, b.y + w * s + k * c, b.x + w * c + k * s, b.y + w * s - k * c, b.x - w * c + k * s, b.y - w * s - k * c]).fill(b.paper);
      } else if (b.shard) {
        const v = [0, 2.2, 4].flatMap((k) => [b.x + Math.cos(b.a + k) * b.r * 1.5, b.y + Math.sin(b.a + k) * b.r * 1.5]);
        this.g.poly(v).fill({ color: 0xffffff, alpha: 0.85 });
      } else this.g.circle(b.x, b.y, b.r).fill({ color: 0x4cc9f0, alpha: 0.9 });
      return b.life > 0 && b.y < innerHeight + 30;
    });
    this.app.render();
  }

  reset() { this.bits = []; this.falling = []; }
}
