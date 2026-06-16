// Headless Cube-Tac-Toe engine.
//
// A turn is: place one mark, then rotate one layer 90°. A win is scored right
// after your own rotation — and if your rotation completes the OPPONENT'S line
// (and not your own), the opponent wins. So the engine must look at the board
// produced by (place + rotate), exactly like game.resolveTurn() does.
//
// This module never touches THREE objects in the scene; it works on a plain,
// cloneable snapshot so it can brute-force candidate moves and play headless
// self-play games for tuning.

import * as THREE from 'three';
import { nearestAxis, axisVec } from './cube.js';

const FACES = ['+x', '-x', '+y', '-y', '+z', '-z'];
const AXIS_INDEX = { x: 0, y: 1, z: 2 };
const INPLANE = { x: [1, 2], y: [0, 2], z: [0, 1] }; // [u, v] position-component indices

// The 8 winning lines of a 3×3 face (rows, cols, diagonals).
const LINES = (() => {
  const L = [];
  for (let r = 0; r < 3; r++) L.push([[r, 0], [r, 1], [r, 2]]);
  for (let c = 0; c < 3; c++) L.push([[0, c], [1, c], [2, c]]);
  L.push([[0, 0], [1, 1], [2, 2]]);
  L.push([[0, 2], [1, 1], [2, 0]]);
  return L;
})();

// Every legal layer rotation: 3 axes × 3 layers × 2 directions = 18.
const ROTATIONS = (() => {
  const r = [];
  for (const axis of ['x', 'y', 'z']) for (const layer of [-1, 0, 1]) for (const dir of [1, -1]) {
    r.push({ axis, layer, dir });
  }
  return r;
})();

const WIN = 1e7;
const other = (m) => (m === 'X' ? 'O' : 'X');

// ---- State shape -----------------------------------------------------------
// { cubies: [{ p:[x,y,z], q:[x,y,z,w] }], stickers: [{ cubie:i, n:[x,y,z], mark }] }
// Sticker order matches the source (cube.stickers, or solvedState()'s build order),
// so a chosen placement index maps straight back to a real sticker.

export function snapshot(cube) {
  const index = new Map(cube.cubies.map((c, i) => [c, i]));
  const cubies = cube.cubies.map((c) => ({
    p: [Math.round(c.position.x), Math.round(c.position.y), Math.round(c.position.z)],
    q: [c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w],
  }));
  const stickers = cube.stickers.map((s) => ({
    cubie: index.get(s.userData.cubie),
    n: [s.userData.baseNormal.x, s.userData.baseNormal.y, s.userData.baseNormal.z],
    mark: s.userData.mark,
  }));
  return { cubies, stickers };
}

// A solved, unmarked cube — used for headless self-play / tuning.
export function solvedState() {
  const cubies = [];
  const stickers = [];
  let ci = 0;
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (x === 0 && y === 0 && z === 0) continue;
    cubies.push({ p: [x, y, z], q: [0, 0, 0, 1] });
    if (x !== 0) stickers.push({ cubie: ci, n: [Math.sign(x), 0, 0], mark: null });
    if (y !== 0) stickers.push({ cubie: ci, n: [0, Math.sign(y), 0], mark: null });
    if (z !== 0) stickers.push({ cubie: ci, n: [0, 0, Math.sign(z)], mark: null });
    ci++;
  }
  return { cubies, stickers };
}

// ---- Transitions (return fresh states; share untouched sub-objects) --------
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _rot = new THREE.Quaternion();

function placed(state, si, mark) {
  const stickers = state.stickers.slice();
  stickers[si] = { ...stickers[si], mark };
  return { cubies: state.cubies, stickers };
}

function rotated(state, axis, layer, dir) {
  const ai = AXIS_INDEX[axis];
  _rot.setFromAxisAngle(axisVec(axis), dir * Math.PI / 2);
  const cubies = state.cubies.map((c) => {
    if (Math.round(c.p[ai]) !== layer) return c; // outside the layer — share it
    _v.set(c.p[0], c.p[1], c.p[2]).applyQuaternion(_rot);
    _q.set(c.q[0], c.q[1], c.q[2], c.q[3]).premultiply(_rot);
    return { p: [Math.round(_v.x), Math.round(_v.y), Math.round(_v.z)], q: [_q.x, _q.y, _q.z, _q.w] };
  });
  return { cubies, stickers: state.stickers };
}

export function applyMove(state, mark, move) {
  return rotated(placed(state, move.si, mark), move.axis, move.layer, move.dir);
}

// ---- Reading the board -----------------------------------------------------
function grids(state) {
  const g = {};
  for (const f of FACES) g[f] = [[null, null, null], [null, null, null], [null, null, null]];
  for (const s of state.stickers) {
    const c = state.cubies[s.cubie];
    _v.set(s.n[0], s.n[1], s.n[2]).applyQuaternion(_q.set(c.q[0], c.q[1], c.q[2], c.q[3]));
    const a = nearestAxis(_v);
    const u = INPLANE[a.axis][0], v = INPLANE[a.axis][1];
    g[(a.sign > 0 ? '+' : '-') + a.axis][c.p[v] + 1][c.p[u] + 1] = s.mark;
  }
  return g;
}

function linesPresent(g) {
  const found = { X: false, O: false };
  for (const f of FACES) {
    const G = g[f];
    for (const ln of LINES) {
      const a = G[ln[0][0]][ln[0][1]];
      if (a && a === G[ln[1][0]][ln[1][1]] && a === G[ln[2][0]][ln[2][1]]) found[a] = true;
    }
  }
  return found;
}

// Who would win if `mark` just completed this turn (active player wins ties)?
export function outcome(state, mark) {
  const f = linesPresent(grids(state));
  if (f[mark]) return mark;
  if (f[other(mark)]) return other(mark);
  return null;
}

export function emptyCount(state) {
  let n = 0;
  for (const s of state.stickers) if (!s.mark) n++;
  return n;
}
export const isFull = (state) => emptyCount(state) === 0;

// Positional heuristic from `me`'s point of view: reward my open threats,
// punish the opponent's (an open 2-in-a-row weighs much more than a single).
function evaluate(g, me) {
  const opp = other(me);
  let s = 0;
  for (const f of FACES) {
    const G = g[f];
    for (const ln of LINES) {
      let m = 0, o = 0;
      for (const cell of ln) {
        const val = G[cell[0]][cell[1]];
        if (val === me) m++; else if (val === opp) o++;
      }
      if (m && o) continue; // contested line — dead, ignore
      if (m === 2) s += 60; else if (m === 1) s += 3;
      if (o === 2) s -= 70; else if (o === 1) s -= 3;
    }
  }
  return s;
}

// ---- Move selection --------------------------------------------------------
function emptyStickers(state) {
  const out = [];
  for (let i = 0; i < state.stickers.length; i++) if (!state.stickers[i].mark) out.push(i);
  return out;
}

const pick = (arr, rng) => arr[(rng() * arr.length) | 0];
const clean = (m) => ({ si: m.si, axis: m.axis, layer: m.layer, dir: m.dir });

// Per-level search settings. `depth` is plies of look-ahead (1 = greedy), `K`
// the beam width, `slip` the chance of a deliberate sub-optimal move.
//   easy   — handled separately (pure random flailing)
//   medium — shallow search that sometimes slips, ~half the games go to a decent human
//   hard   — deep search, no mistakes; overcomes the human's first-move advantage
// `greedy` is an internal calibration proxy for "a thoughtful human" (not in the menu).
const LEVELS = {
  greedy: { depth: 1, K: 1, slip: 0 },
  medium: { depth: 2, K: 8, slip: 0.28 },
  hard:   { depth: 3, K: 10, slip: 0 },
};

// Expand every (place, rotate) for `toMove`, scored 1 ply and sorted best-first.
// `term`: +1 this move wins now, -1 it loses now (completes only the opponent's
// line on your own turn), 0 otherwise.
function expand(state, toMove) {
  const opp = other(toMove);
  const out = [];
  for (const si of emptyStickers(state)) {
    const ps = placed(state, si, toMove);
    for (const r of ROTATIONS) {
      const ns = rotated(ps, r.axis, r.layer, r.dir);
      const f = linesPresent(grids(ns));
      let term = 0, q;
      if (f[toMove]) { term = 1; q = WIN; }
      else if (f[opp]) { term = -1; q = -WIN; }
      else q = evaluate(grids(ns), toMove);
      out.push({ si, axis: r.axis, layer: r.layer, dir: r.dir, ns, q, term });
    }
  }
  out.sort((a, b) => b.q - a.q);
  return out;
}

// Beam-limited negamax with alpha-beta. Returns the value of `state` from the
// perspective of whoever is `toMove`.
function negamax(state, toMove, depth, K, alpha, beta) {
  const moves = expand(state, toMove);
  if (moves.length === 0) return 0;       // full board -> draw
  if (moves[0].term === 1) return WIN;    // a winning move exists
  if (depth <= 1) return moves[0].q;      // leaf: best static value
  let best = -Infinity;
  const lim = Math.min(K, moves.length);
  for (let i = 0; i < lim; i++) {
    const m = moves[i];
    const val = m.term === -1 ? -WIN : -negamax(m.ns, other(toMove), depth - 1, K, -beta, -alpha);
    if (val > best) best = val;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;             // prune
  }
  return best;
}

// Choose a full turn ({ si, axis, layer, dir }) for `me` at the given level.
export function chooseMove(state, me, level, rng = Math.random) {
  const empties = emptyStickers(state);
  if (empties.length === 0) return null;

  // Easy: flail. Random sticker, random rotation — a focused human beats this easily.
  if (level === 'easy') {
    const r = pick(ROTATIONS, rng);
    return { si: pick(empties, rng), axis: r.axis, layer: r.layer, dir: r.dir };
  }

  const cfg = LEVELS[level] || LEVELS.medium;
  const moves = expand(state, me);

  // Always take an immediate win.
  const winNow = moves.filter((m) => m.term === 1);
  if (winNow.length) return clean(pick(winNow, rng));

  // Never lose on the spot if there's an alternative.
  let safe = moves.filter((m) => m.term !== -1);
  if (safe.length === 0) safe = moves;

  // Medium sometimes plays a random safe move — a human-like slip.
  if (cfg.slip && rng() < cfg.slip) return clean(pick(safe, rng));

  // Greedy / leaf depth: best static move.
  if (cfg.depth <= 1) {
    const best = safe[0].q;
    return clean(pick(safe.filter((m) => m.q >= best - 1e-9), rng));
  }

  // Look ahead: rank candidates by the opponent's best reply.
  safe.sort((a, b) => b.q - a.q);
  const lim = Math.min(cfg.K, safe.length);
  let bestVal = -Infinity, bestMoves = [];
  for (let i = 0; i < lim; i++) {
    const m = safe[i];
    const val = -negamax(m.ns, other(me), cfg.depth - 1, cfg.K, -Infinity, Infinity);
    if (val > bestVal + 1e-9) { bestVal = val; bestMoves = [m]; }
    else if (val > bestVal - 1e-9) bestMoves.push(m);
  }
  return clean(pick(bestMoves.length ? bestMoves : safe, rng));
}

// ---- Headless self-play (tuning / validation only) -------------------------
export function playGame(levelX, levelO, rng = Math.random) {
  let state = solvedState();
  let turn = 'X';
  for (let t = 0; t < 220; t++) {
    if (isFull(state)) return 'draw';
    const move = chooseMove(state, turn, turn === 'X' ? levelX : levelO, rng);
    if (!move) return 'draw';
    state = applyMove(state, turn, move);
    const w = outcome(state, turn);
    if (w) return w;
    turn = other(turn);
  }
  return 'draw';
}
