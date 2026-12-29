import './style.css';
import { hush, music, say, sfx, toggleMute, unlock } from './audio';
import { DemoSource } from './demo';
import { Hazard, SHOUT, type Kind, type Target } from './hazards';
import { COSTUMES, DARES, FAILS, NAMES, pick, PRAISE, shuffle, SMASHES } from './party';
import { Glass } from './physics';
import { Renderer } from './render';
import { CameraSource, type Face, type Source } from './tracker';

const ROUND_SECONDS = 30, WINS_NEEDED = 2;
const FREEZE_SECONDS = 3.6, REACT = 0.8;                                // time to stop moving
const COST = { glass: 0.18, head: 0.1, moved: 0.15 }, REFILL = 0.1;   // share of a full glass
/** Rounds get faster: seconds between waves, and seconds for a hazard to reach you. */
const waveGap = () => Math.max(1.5, 3.0 - round * 0.35) * (hurry ? 0.75 : 1);
const travelTime = () => Math.max(1.15, 2.2 - round * 0.27);
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

type Phase = 'home' | 'lobby' | 'countdown' | 'play' | 'roundEnd' | 'over';
interface Player {
  face: Face | null; h: number; seen: number;
  rest: number; // usual head height on screen, ignoring ducks, so hazards aim at the standing player
  glass: Glass; still: { base: Face; moved: boolean } | null;
  wins: number;
  smashed: boolean; // out of the round, because the glass fell or ran dry
  empty: boolean;   // ran dry: out, but still wearing the glass
  sabotaged: boolean; avatar: string; photo: string;
  name: string; costume: number;
}

const demo = new URLSearchParams(location.search).has('demo');
const renderer = new Renderer();
let source: Source | null = null;
let phase: Phase = 'home';
let players: Player[] = [];
let round = 1, clock = 0, timeLeft = ROUND_SECONDS, readyFor = 0, lastBeep = 0, lastDrip = 0;
let hazards: Hazard[] = [], bag: Kind[] = [], nextWave = 0, waves = 0;
let frozenFor = -1; // seconds into a freeze, or -1
let hurry = false;
let finish = -1; // seconds until the results once the round is decided, or -1
const FINISH_SECONDS = 1.8; // long enough to see the glass smash

const newPlayer = (): Player => ({
  face: null, h: 0, seen: 0, rest: 0, glass: new Glass(1), still: null,
  wins: 0, smashed: false, empty: false, sabotaged: false, avatar: '', photo: '', name: '', costume: 0,
});

/** The final screen has its own buttons. */
const canRestart = () => phase !== 'home' && phase !== 'over';
function restart() {
  if (!canRestart()) return;
  $('#restart').blur(); // so a later key press doesn't click it again
  goHome();
}

/** Back to the title screen, with the camera and music off. */
function goHome() {
  source?.stop(); source = null; players = [];
  music.stop(); hush(); renderer.reset(); setPhase('home');
}

function setPhase(p: Phase) {
  phase = p; clock = 0;
  $('#home').hidden = p !== 'home';
  $('#hud').hidden = p === 'home' || p === 'lobby' || p === 'over';
  $('#results').hidden = p !== 'roundEnd' && p !== 'over';
  $('#resButtons').hidden = p !== 'over';
  $('#restart').hidden = !canRestart();
  if (p !== 'play') { hazards = []; frozenFor = -1; $('#command').hidden = true; }
  big('');
  $('#hint').textContent = p === 'play' && players.length === 2 ? 'Spectators: one gust each per round. Q hits the left player, P hits the right. M mutes, R restarts.' : '';
}
/** Text that pops up over a player's head and floats away. */
function pop(p: Player, text: string, kind = '') {
  if (!p.face) return;
  const el = document.createElement('div');
  el.className = `pop ${kind}`; el.textContent = text;
  el.style.left = `${Math.max(120, Math.min(innerWidth - 120, p.face.x))}px`; el.style.top = `${p.face.y + p.h * 0.75}px`;
  el.onanimationend = () => el.remove();
  document.body.append(el);
}
function big(text: string, small = false) {
  const el = $('#big');
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('small', small);
}

async function start(count: number) {
  unlock();
  const buttons = [$<HTMLButtonElement>('#one'), $<HTMLButtonElement>('#two')], status = $('#status');
  buttons.forEach((b) => (b.disabled = true));
  status.className = ''; status.textContent = 'Allow the camera, then give the tracking a moment to load…';
  try {
    source = demo ? new DemoSource(count) : await CameraSource.open($<HTMLVideoElement>('#cam'));
    players = Array.from({ length: count }, newPlayer);
    lobby();
    status.textContent = 'Uses your camera. Video never leaves this device.';
  } catch (e) {
    console.error(e);
    const name = (e as Error).name;
    status.className = 'err';
    status.textContent =
      name === 'NotAllowedError' ? 'The camera is blocked. Allow it from the icon in the address bar, then try again.'
      : name === 'NotFoundError' ? 'No camera found. Plug one in and try again.'
      : name === 'NotReadableError' ? 'Another app is using the camera. Close it and try again.'
      : `Couldn't start: ${(e as Error).message}`;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

function lobby() {
  round = 1; readyFor = 0;
  const names = shuffle(NAMES);
  players.forEach((p, i) => Object.assign(p, newPlayer(), { name: names[i] }));
  music.play(108); music.freeze(false);
  setPhase('lobby');
}

function startRound() {
  renderer.reset();
  timeLeft = ROUND_SECONDS; bag = []; hazards = []; nextWave = 0.8; waves = 0; frozenFor = -1; finish = -1; lastBeep = 0; hurry = false;
  const outfits = shuffle(COSTUMES.map((_, i) => i));
  players.forEach((p, i) => Object.assign(p, {
    glass: new Glass(0.95 + round * 0.17), smashed: false, empty: false, sabotaged: false, still: null, photo: '', costume: outfits[i],
  }));
  music.play(108 + round * 6);
  if (round === 1) say(players.length === 2 ? `${players[0].name}, versus, ${players[1].name}!` : `Make some noise for ${players[0].name}!`, true);
  else say(`Round ${round}!`, true);
  setPhase('countdown');
  document.querySelectorAll<HTMLElement>('.card').forEach((card, i) => {
    card.hidden = i >= players.length;
    if (players[i]) { card.querySelector('img')!.src = players[i].avatar; card.querySelector('.name')!.textContent = players[i].name; }
  });
}

/** Keep each face with the same player from frame to frame. */
function assign(faces: Face[], now: number) {
  if (phase === 'lobby') {
    // Biggest faces are the players, bystanders are ignored. Left on screen is player 1.
    const chosen = [...faces].sort((a, b) => b.h - a.h).slice(0, players.length).sort((a, b) => a.x - b.x);
    players.forEach((p, i) => { p.face = chosen[i] ?? null; if (p.face) { p.h = p.face.h; p.rest = p.face.y; p.seen = now; } });
    return;
  }
  const pairs = players.flatMap((p) => faces.map((f) => ({ p, f, d: p.face ? Math.hypot(p.face.x - f.x, p.face.y - f.y) : Infinity })))
    .filter((c) => c.d < c.p.h * 2 || now - c.p.seen > 600).sort((a, b) => a.d - b.d);
  const used = new Set<unknown>();
  for (const { p, f } of pairs) {
    if (used.has(p) || used.has(f)) continue;
    used.add(p).add(f);
    if (p.face === f) { p.seen = now; continue; } // not re-measured this frame
    if (now - p.seen > 400) p.glass.snap();
    else if (p.face) { // take the camera jitter out of what's drawn
      const o = p.face, mix = (a: number, b: number) => a + (b - a) * 0.65;
      f.top = { x: mix(o.top.x, f.top.x), y: mix(o.top.y, f.top.y) }; f.roll = mix(o.roll, f.roll);
    }
    p.face = f; p.seen = now;
    p.rest += (f.y - p.rest) * (f.y < p.rest ? 0.15 : 0.004); // rises quickly, sinks over several seconds
    p.h += (f.h - p.h) * 0.08; // slow, because opening your mouth stretches the face
  }
}

const searching = (now: number) => phase === 'lobby' || players.some((p) => !p.face || now - p.seen > 100);

/** Is there space on screen above this head for the glass? */
const roomy = (p: Player) => p.face!.top.y - p.face!.h * 0.62 > 25;
const targetOf = (i: number): Target | null => {
  const p = players[i];
  return p.face && !p.smashed && performance.now() - p.seen < 1200 ? renderer.target(p.face, p.h, p.glass) : null;
};

/** Everyone gets the same hazard at the same moment, mirrored, so rounds stay fair. */
function launchWave(now: number) {
  waves++;
  const up = players.map((p, i) => {
    const t = targetOf(i);
    return t && { ...t, gy: t.gy + p.rest - t.face.y };
  });
  // Ducking needs space below the chin, or the camera loses the face.
  const canDuck = up.every((t, i) => !t || (players[i].rest + t.h * 1.15 < innerHeight && t.gy - t.h * 0.57 > 0));
  const ok = (k: Kind) => canDuck || k === 'duck' || k === 'drop';
  if (!bag.some(ok)) bag = shuffle<Kind>(['arrow', 'arrow', 'arrow', 'duck', 'duck', 'limbo', 'drop']);
  const kind = waves === 1 && canDuck ? 'arrow' : bag.splice(bag.findIndex(ok), 1)[0];
  const side = Math.random() < 0.5 ? 1 : -1, travel = travelTime(), half = innerWidth / 2;
  up.forEach((t, i) => {
    if (!t) return;
    const duo = players.length === 2;
    const lane = duo ? { left: i * half, right: (i + 1) * half } : { left: 0, right: innerWidth };
    const dir = duo ? (i ? -1 : 1) : side; // with two players, arrows come from the outside edges
    hazards.push(new Hazard(kind, i, lane, dir, t, travel));
    pop(players[i], SHOUT[kind], kind === 'drop' ? 'bonus' : '');
    if (source instanceof DemoSource) source.react(i, kind, now, travel + 0.7);
  });
  say(SHOUT[kind], true);
  sfx.launch();
}

function startFreeze(now: number) {
  frozenFor = 0; waves = 0;
  for (const p of players) p.still = null;
  $('#cmdText').textContent = 'FREEZE!'; $('#command').hidden = false;
  music.freeze(true); sfx.scratch(); say('Freeze!', true);
  if (source instanceof DemoSource) for (let i = 0; i < players.length; i++) source.react(i, 'freeze', now, FREEZE_SECONDS - 1.3);
}

function freeze(dt: number, now: number) {
  frozenFor += dt;
  $('#cmdBar i').style.width = `${Math.max(0, 1 - frozenFor / FREEZE_SECONDS) * 100}%`;
  const over = frozenFor > FREEZE_SECONDS;
  for (const p of players) {
    if (p.smashed || !p.face) continue;
    p.still ??= { base: p.face, moved: false };
    if (p.still.moved) continue;
    if (frozenFor < REACT) p.still.base = p.face;
    const b = p.still.base;
    const moved = Math.hypot(p.face.x - b.x, p.face.y - b.y) > p.h * 0.17 || Math.abs(p.face.roll - b.roll) > 0.14;
    if (moved || now - p.seen > 1000) { p.still.moved = true; hurt(p, COST.moved, 0, 'Busted!'); }
    else if (over) cheer(p, 'Ice cold!');
  }
  if (over) { frozenFor = -1; nextWave = 0.6; $('#command').hidden = true; music.freeze(false); }
}

function play(dt: number, now: number) {
  // Last one standing wins: the first player out decides the round, and the survivor can't lose any more.
  if (finish < 0 && players.some((p) => p.smashed)) {
    finish = FINISH_SECONDS; hazards = [];
    if (frozenFor >= 0) { frozenFor = -1; $('#command').hidden = true; music.freeze(false); }
  }
  if (finish >= 0) { finish -= dt; if (finish < 0) endRound(); return; }

  timeLeft -= dt;
  if (!hurry && timeLeft < 10) {
    hurry = true; music.play(126 + round * 6);
    if (frozenFor >= 0) music.freeze(true); else say('Ten seconds!');
  }
  if (frozenFor >= 0) freeze(dt, now);
  else {
    nextWave -= dt;
    const freezeDue = waves >= 4 && timeLeft > FREEZE_SECONDS + 1;
    if (freezeDue) { if (!hazards.length) startFreeze(now); } // let the screen clear first
    else if (nextWave <= 0 && timeLeft > travelTime() + 1) { launchWave(now); nextWave = waveGap(); }
  }
  for (const z of hazards) {
    const p = players[z.owner], out = z.update(dt, targetOf(z.owner));
    if (out === 'dodged') cheer(p, pick(PRAISE));
    else if (out === 'caught') { p.glass.refill(REFILL); cheer(p, 'Refill!', true); }
    else if (out) {
      const push = z.kind === 'arrow' && out === 'glass' ? z.dir * 0.6 : 0;
      hurt(p, COST[out], push, out === 'head' ? 'Bonk!' : pick(FAILS));
    }
  }
  hazards = hazards.filter((z) => !z.done);
  if (timeLeft <= 0) endRound();
}

function cheer(p: Player, text: string, bonus = false) {
  pop(p, text, bonus ? 'bonus' : '');
  if (p.face) renderer.confetti(p.face.x, p.face.y, bonus ? 50 : 18);
  if (bonus) sfx.cheer();
  sfx.good();
}
function hurt(p: Player, amount: number, push: number, text: string) {
  const lost = p.glass.jolt(amount, push);
  if (p.face) renderer.spill(p.face, p.h, p.glass, lost, Math.sign(push) || (Math.random() < 0.5 ? 1 : -1));
  pop(p, text, 'bad'); sfx.bonk();
}

function updateGlasses(dt: number, now: number) {
  let missing = '';
  players.forEach((p) => {
    if (p.face && p.empty) p.glass.update(dt, p.face, p.h, false); // keep the empty glass on the head
    if (!p.face || p.smashed) return;
    const lost = now - p.seen > 1200;
    p.glass.update(dt, p.face, p.h, phase === 'play' && finish < 0 && !lost);
    if (phase === 'play' && finish < 0 && lost) {
      p.glass.level = Math.max(0, p.glass.level - 0.08 * dt); // hiding from the camera isn't a strategy
      missing = players.length === 1 ? 'Come back!' : `${p.name}, come back!`;
    }
    if (p.glass.spilling > 0) {
      renderer.spill(p.face, p.h, p.glass, p.glass.spilling, p.glass.spillSide);
      if (now - lastDrip > 90) { lastDrip = now; sfx.drip(); }
    }
    if (phase === 'play' && !p.glass.fallen && p.glass.level < 0.005) { // shows as 0%
      p.smashed = p.empty = true;
      pop(p, 'Out of water!', 'bad'); sfx.out(); say(`${p.name} is out!`, true);
      p.photo = shot(p, true);
    }
    if (p.glass.fallen) {
      p.smashed = true;
      renderer.drop(p.face, p.h, p.glass, sfx.smash);
      say(pick(SMASHES), true);
      setTimeout(() => { if (source && p.face) p.photo = shot(p, true); }, 350); // the face just after it goes
    }
  });
  if (phase === 'play') big(missing, true);
}

const shot = (p: Player, dressed = false) =>
  source!.snapshot({ x: p.face!.x, y: p.face!.y - p.h * (dressed ? 0.35 : 0.15) }, p.h * (dressed ? 2.5 : 2.1), dressed ? renderer.canvas : undefined);
const score = (p: Player) => (p.smashed ? 0 : Math.round(p.glass.level * 100));

function endRound() {
  for (const p of players) if (!p.photo && p.face) p.photo = shot(p, true);
  const s = players.map(score);
  let title: string, text = '', over = true, dare = '';
  if (players.length === 1) {
    const best = Number(localStorage.getItem('dontspill.best') ?? 0);
    title = players[0].empty ? 'Bone dry!' : players[0].smashed ? 'Smashed it!' : `${s[0]}% left`;
    text = s[0] > best ? 'New best!' : `Best so far: ${best}%`;
    if (players[0].smashed) dare = pick(DARES);
    localStorage.setItem('dontspill.best', String(Math.max(best, s[0])));
  } else {
    const w = s[0] === s[1] ? -1 : s[0] > s[1] ? 0 : 1;
    if (w >= 0) players[w].wins++;
    over = players.some((p) => p.wins >= WINS_NEEDED);
    title = w < 0 ? "It's a draw!" : `${players[w].name} wins ${over ? 'the match!' : `round ${round}!`}`;
    if (over) dare = `${players[1 - w].name}: ${pick(DARES)}`;
    text = over ? `Final score: ${players[0].wins} – ${players[1].wins}` : `${players[0].wins} – ${players[1].wins}. Next round is faster…`;
  }
  $('#resTitle').textContent = title; $('#resText').textContent = text;
  $('#dare').hidden = !dare; $('#dareText').textContent = dare;
  $('#photos').replaceChildren(...players.map((p, i) => {
    const f = document.createElement('figure'), img = new Image(), cap = document.createElement('figcaption');
    img.src = p.photo || p.avatar; img.alt = '';
    cap.textContent = p.empty ? 'Out of water!' : p.smashed ? 'Smashed!' : `${s[i]}% left`;
    const who = document.createElement('strong'); who.textContent = p.name; cap.prepend(who);
    f.append(img, cap);
    return f;
  }));
  music.freeze(false); music.play(over ? 124 : 108);
  sfx.win();
  if (players.length === 2 || !players[0].smashed) renderer.cannons();
  say(title + (dare ? ' Now for the dare!' : ''));
  setPhase(over ? 'over' : 'roundEnd');
}

function drawHud() {
  document.querySelectorAll<HTMLElement>('.card').forEach((card, i) => {
    const p = players[i];
    if (!p) return;
    card.querySelector('b')!.textContent = p.smashed ? 'OUT' : `${score(p)}%`;
    card.querySelector<HTMLElement>('.meter i')!.style.width = `${score(p)}%`;
    card.querySelector('.wins')!.textContent = '⭐'.repeat(p.wins);
    card.classList.toggle('out', p.smashed);
  });
  $('#timer').textContent = String(Math.max(0, Math.ceil(timeLeft)));
  $('#timer').classList.toggle('low', timeLeft < 6);
}

let last = performance.now();
function frame(now = 0) {
  requestAnimationFrame(frame);
  now = performance.now(); // same clock everywhere; the callback's own timestamp lags behind
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now; clock += dt;
  const beat = music.beat(), still = frozenFor >= 0;
  renderer.begin(dt, beat, phase === 'home' || still ? 0 : 1);
  document.body.style.setProperty('--beat', still ? '0' : ((1 - (((beat % 1) + 1) % 1)) ** 2).toFixed(3));
  document.body.classList.toggle('frozen', still);
  const faces = source && phase !== 'home' ? source.faces(now, searching(now) ? null : players.map((p) => p.face!)) : null;
  if (faces) assign(faces, now);
  if (demo) players.forEach((p, i) => p.face && phase !== 'home' && renderer.head(p.face, i));

  if (phase === 'lobby') {
    const here = players.every((p) => p.face), cramped = players.some((p) => p.face && !roomy(p));
    const ready = here && !cramped;
    readyFor = ready ? readyFor + dt : 0;
    players.forEach((p, i) => p.face && renderer.ring(p.face, i, readyFor / 2));
    big(ready ? 'Hold still…' : here ? 'Step back: your glass needs room above your head' : players.length === 2 ? 'Both players, step into view' : 'Step into view', true);
    if (readyFor > 2) { for (const p of players) p.avatar = shot(p); startRound(); }
  } else if (phase === 'countdown') {
    const n = 3 - Math.floor(clock);
    if (n !== lastBeep) { lastBeep = n; if (n > 0) sfx.tick(); }
    big(String(Math.max(1, n)));
    if (clock >= 3) { sfx.go(); setPhase('play'); }
  } else if (phase === 'play') play(dt, now);
  else if (phase === 'over') { if (players.length === 2 && clock < 6 && Math.random() < dt * 3) renderer.confetti(Math.random() * innerWidth, -10, 25, Math.PI / 2, 2, 300); }
  else if (phase === 'roundEnd' && clock > 6) { round++; startRound(); }

  if (phase === 'countdown' || phase === 'play') {
    updateGlasses(dt, now);
    const lift = phase === 'countdown' ? Math.max(0, 1 - clock / 0.8) ** 2 * innerHeight * 0.6 : 0;
    for (const p of players) if (p.face) {
      renderer.costume(p.face, p.h, p.costume);
      if (p.smashed && !p.empty) continue;
      renderer.glass(p.face, p.h, p.glass, lift);
    }
    for (const z of hazards) renderer.hazard(z, targetOf(z.owner));
    drawHud();
  }
  renderer.end(dt);
}

$('#one').onclick = () => start(1);
$('#two').onclick = () => start(2);
$('#again').onclick = lobby;
$('#restart').onclick = restart;
$('#menu').onclick = goHome;
addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'm' && !e.repeat) { toggleMute(); return; }
  if (e.key.toLowerCase() === 'r' && !e.repeat && !e.metaKey && !e.ctrlKey) { restart(); return; }
  if (phase !== 'play' || finish >= 0 || players.length < 2 || e.repeat) return;
  const p = players[e.key.toLowerCase() === 'q' ? 0 : e.key.toLowerCase() === 'p' ? 1 : -1];
  if (!p || p.sabotaged || p.smashed) return;
  p.sabotaged = true; pop(p, 'Whoosh!', 'bad'); p.glass.gust(Math.random() < 0.5 ? 1 : -1); sfx.gust();
});

await renderer.init($('#stage'));
requestAnimationFrame(frame);

// Lets automated checks read the game state; stripped from production builds.
if (import.meta.env.DEV) Object.assign(window, { funcam: () => ({ phase, round, timeLeft, frozenFor, hazards, players }) });
