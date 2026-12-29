import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from '@mediapipe/tasks-vision';

export interface Pt { x: number; y: number }

/** One detected face, in mirrored screen pixels. */
export interface Face {
  x: number; y: number;        // midpoint between the eyes
  top: Pt;                     // crown of the head, where the glass sits
  nose: Pt;
  chinY: number;
  h: number;                   // forehead-to-chin length
  roll: number;                // radians, positive = leaning to the player's right
}

export interface Source {
  /**
   * New faces if a new frame was processed, otherwise null.
   * `focus` limits tracking to the faces nearest those points; null also searches for new ones.
   */
  faces(now: number, focus: Pt[] | null): Face[] | null;
  /** Square photo around a point, optionally with the drawn glass and costume on top. */
  snapshot(centre: Pt, size: number, overlay?: HTMLCanvasElement): string;
  stop(): void;
}

export function paste(g: CanvasRenderingContext2D, overlay: HTMLCanvasElement, c: Pt, size: number) {
  const k = g.canvas.width / size;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(overlay, -(c.x - size / 2) * k, -(c.y - size / 2) * k, innerWidth * k, innerHeight * k);
}

/** A square of the camera picture, in camera pixels. */
interface Crop { x: number; y: number; size: number }
interface Track { x: number; y: number; h: number; face: Face }

const CROP_PX = 512;
const MAX_TRACKS = 4;

/**
 * The face detector shrinks its input to a tiny square, so on the full frame it misses anyone
 * standing back from the laptop. Instead, each known face is followed in its own zoomed crop,
 * and one search tile per frame looks for new faces.
 */
export class CameraSource implements Source {
  private lastFrame = -1;
  private tracks: Track[] = [];
  private queue: (Track | 'search')[] = [];
  private tile = 0;
  private canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;

  private constructor(
    private video: HTMLVideoElement, private stream: MediaStream, private face: FaceLandmarker,
  ) {
    this.canvas.width = this.canvas.height = CROP_PX;
    this.g = this.canvas.getContext('2d')!;
  }

  static async open(video: HTMLVideoElement): Promise<CameraSource> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('The camera only works on localhost or over HTTPS.');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false,
    });
    try {
      video.srcObject = stream;
      await video.play();
      const base = import.meta.env.BASE_URL;
      const files = await FilesetResolver.forVisionTasks(`${base}wasm`);
      const face = await FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${base}models/face_landmarker.task`, delegate: 'GPU' },
        runningMode: 'IMAGE', numFaces: MAX_TRACKS,
      });
      const src = new CameraSource(video, stream, face);
      // The model's first run takes seconds on some GPUs, so do it behind the loading message.
      src.detect(src.tiles()[0]);
      return src;
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
  }

  private tiles(): Crop[] {
    const { videoWidth: w, videoHeight: h } = this.video;
    const out: Crop[] = [];
    for (const size of [Math.max(w, h), h, h * 0.6]) {
      const nx = Math.max(1, Math.ceil((w / size - 1) / 0.7) + 1), ny = size >= h ? 1 : 2;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        out.push({ size, x: nx > 1 ? (i / (nx - 1)) * (w - size) : (w - size) / 2, y: ny > 1 ? j * (h - size) : (h - size) / 2 });
      }
    }
    return out;
  }

  /** Same maths as CSS object-fit: cover. */
  private fit() {
    const { videoWidth: vw, videoHeight: vh } = this.video;
    const s = Math.max(innerWidth / vw, innerHeight / vh);
    return { s, w: vw * s, h: vh * s, ox: (innerWidth - vw * s) / 2, oy: (innerHeight - vh * s) / 2 };
  }

  private load(c: Crop) {
    const k = CROP_PX / c.size;
    this.g.fillRect(0, 0, CROP_PX, CROP_PX);
    this.g.drawImage(this.video, -c.x * k, -c.y * k, this.video.videoWidth * k, this.video.videoHeight * k);
  }
  /** Maps a landmark in a crop to mirrored screen pixels. */
  private mapper(c: Crop) {
    const f = this.fit();
    return (l: NormalizedLandmark): Pt => ({ x: f.ox + f.w - (c.x + l.x * c.size) * f.s, y: f.oy + (c.y + l.y * c.size) * f.s });
  }

  private detect(c: Crop): Track[] {
    this.load(c);
    const res = this.face.detect(this.canvas), pt = this.mapper(c), f = this.fit();
    return res.faceLandmarks.map((lm) => {
      // After mirroring, landmark 263 is on screen left and 33 on screen right.
      const l = pt(lm[263]), r = pt(lm[33]), brow = pt(lm[10]), chin = pt(lm[152]), nose = pt(lm[1]);
      const roll = Math.atan2(r.y - l.y, r.x - l.x);
      const mid = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
      const h = Math.hypot(brow.x - chin.x, brow.y - chin.y);
      const up = { x: Math.sin(roll), y: -Math.cos(roll) };
      const face: Face = {
        ...mid, h, roll, nose, chinY: chin.y,
        top: { x: brow.x + up.x * h * 0.24, y: brow.y + up.y * h * 0.24 },
      };
      return { x: (f.ox + f.w - mid.x) / f.s, y: (mid.y - f.oy) / f.s, h: h / f.s, face };
    });
  }

  /** Does at most one detection per call: each blocks on the GPU, and two in a row would drop a screen frame. */
  faces(_now: number, focus: Pt[] | null): Face[] | null {
    if (this.video.readyState < 2) return null;
    if (!this.queue.length && this.video.currentTime !== this.lastFrame) {
      this.lastFrame = this.video.currentTime;
      if (focus) {
        const near = focus.map((p) => [...this.tracks].sort((a, b) =>
          Math.hypot(a.face.x - p.x, a.face.y - p.y) - Math.hypot(b.face.x - p.x, b.face.y - p.y))[0]);
        this.tracks = this.tracks.filter((t) => near.includes(t));
      }
      this.queue = focus ? [...this.tracks] : [...this.tracks, 'search'];
    }
    const job = this.queue.shift();
    if (!job) return null;

    const far = (a: Track, b: Track) => Math.hypot(a.x - b.x, a.y - b.y);
    const isNew = (t: Track) => !this.tracks.some((o) => far(o, t) < Math.max(o.h, t.h) * 0.6);
    if (job === 'search') {
      const tiles = this.tiles();
      for (const t of this.detect(tiles[this.tile++ % tiles.length])) if (this.tracks.length < MAX_TRACKS && isNew(t)) this.tracks.push(t);
    } else {
      const size = job.h * 4;
      const found = this.detect({ x: job.x - size / 2, y: job.y - size / 2, size }).sort((a, b) => far(a, job) - far(b, job))[0];
      this.tracks = this.tracks.filter((t) => t !== job);
      if (found && far(found, job) < job.h * 1.5 && isNew(found)) this.tracks.push(found);
    }
    return this.tracks.map((t) => t.face);
  }

  snapshot(c: Pt, size: number, overlay?: HTMLCanvasElement): string {
    const f = this.fit(), out = document.createElement('canvas');
    out.width = out.height = 320;
    const g = out.getContext('2d')!;
    const k = 320 / size;
    g.translate(320, 0); g.scale(-1, 1);
    // Undo the mirroring: screen x -> source x.
    const left = (innerWidth - (c.x + size / 2) - f.ox) * k;
    g.drawImage(this.video, -left, -(c.y - size / 2 - f.oy) * k, f.w * k, f.h * k);
    if (overlay) paste(g, overlay, c, size);
    return out.toDataURL('image/jpeg', 0.8);
  }

  stop() {
    this.stream.getTracks().forEach((t) => t.stop());
    this.video.srcObject = null;
    this.face.close();
  }
}
