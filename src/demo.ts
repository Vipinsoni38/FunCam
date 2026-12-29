import type { Kind } from './hazards';
import { paste, type Face, type Pt, type Source } from './tracker';

interface Bot { roll: number; dx: number; dy: number; t: number; plans: { kind: Kind | 'freeze'; from: number; to: number; obey: boolean }[] }

/** Scripted players for ?demo: lets the game run and be tested without a camera. */
export class DemoSource implements Source {
  private bots: Bot[];
  private last = 0;
  constructor(private players: number, private skill = [0.85, 0.65]) {
    this.bots = Array.from({ length: players }, (_, i) => ({ roll: 0, dx: 0, dy: 0, t: i * 7, plans: [] }));
  }

  react(i: number, kind: Kind | 'freeze', now: number, travel: number) {
    const s = now / 1000, end = kind === 'limbo' ? travel + 1.9 : travel + 1.3;
    this.bots[i].plans.push({ kind, from: s + (kind === 'freeze' ? 0 : travel * 0.45), to: s + end, obey: Math.random() < this.skill[i] });
  }

  faces(now: number): Face[] {
    const s = now / 1000, dt = Math.min(0.05, Math.max(0, s - this.last)); this.last = s;
    const h = Math.min(innerHeight * 0.2, innerWidth * 0.13);
    return this.bots.map((b, i) => {
      b.plans = b.plans.filter((p) => s <= p.to);
      const does = (...k: string[]) => b.plans.some((p) => s >= p.from && p.obey && k.includes(p.kind));
      const twitchy = b.plans.some((p) => p.kind === 'freeze' && !p.obey);
      if (!does('freeze')) b.t += dt;
      const k = 1 - Math.exp(-dt * 6);
      b.roll += (Math.sin(b.t * (twitchy ? 5 : 1.3)) * (twitchy ? 0.24 : 0.05) - b.roll) * k;
      b.dy += ((does('arrow', 'limbo') ? 0.75 : 0) - b.dy) * k;
      b.dx += ((does('duck') ? 0.85 : does('drop') ? 0.6 * (i ? -1 : 1) : 0) - b.dx) * k;
      const x = innerWidth * (this.players === 1 ? 0.5 : i ? 0.75 : 0.25) + (b.dx + Math.sin(b.t * 0.9) * 0.1) * h;
      const y = innerHeight * 0.56 + b.dy * h, up = { x: Math.sin(b.roll), y: -Math.cos(b.roll) };
      return {
        x, y, h, roll: b.roll, chinY: y + h * 0.6, nose: { x: x - up.x * h * 0.2, y: y - up.y * h * 0.2 },
        top: { x: x + up.x * h * 0.58, y: y + up.y * h * 0.58 },
      };
    });
  }
  snapshot(at: Pt, size: number, overlay?: HTMLCanvasElement): string {
    const c = document.createElement('canvas'); c.width = c.height = 320;
    const g = c.getContext('2d')!; g.fillStyle = '#4cc9f0'; g.fillRect(0, 0, 320, 320);
    if (overlay) paste(g, overlay, at, size);
    else { g.font = '220px serif'; g.fillText('🤖', 40, 240); }
    return c.toDataURL();
  }
  stop() {}
}
