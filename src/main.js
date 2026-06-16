import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createCube } from './cube.js';
import { createGame } from './game.js';
import { setupInput } from './input.js';
import { chooseMove, snapshot, playGame } from './ai.js';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color('#15171c');

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(4, 4.5, 6.5);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.enablePan = false;
controls.minDistance = 6.5;
controls.maxDistance = 16;
controls.target.set(0, 0, 0);

scene.add(new THREE.AmbientLight(0xffffff, 0.9));
const key = new THREE.DirectionalLight(0xffffff, 0.5); key.position.set(6, 9, 7); scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 0.25); fill.position.set(-6, -4, -5); scene.add(fill);

const cube = createCube(scene);

// ---- HUD ----
const badge = document.getElementById('badge');
const statusEl = document.getElementById('status');
const overlay = document.getElementById('overlay');
const result = document.getElementById('result');
const toast = document.getElementById('toast');
let toastTimer = null;

const hud = {
  oppIsAI: false, // true in 1-player mode
  aiMark: 'O',    // which mark the computer plays
  setOpponent(isAI, aiMark) { this.oppIsAI = isAI; this.aiMark = aiMark; },
  nameOf(mark) {
    if (this.oppIsAI) return mark === this.aiMark ? `Computer (${mark})` : `You (${mark})`;
    return mark === 'X' ? 'Player 1 (X)' : 'Player 2 (O)';
  },
  update(state) {
    badge.textContent = state.player;
    badge.className = 'badge ' + (state.player === 'X' ? 'x' : 'o');
    const isAITurn = this.oppIsAI && state.player === this.aiMark;
    const name = this.nameOf(state.player);
    if (state.phase === 'place') statusEl.textContent = isAITurn ? 'Computer is thinking…' : `${name} — tap an empty sticker`;
    else if (state.phase === 'move') statusEl.textContent = isAITurn ? 'Computer is thinking…' : `${name} — drag a face to turn`;
    else if (state.phase === 'animating') statusEl.textContent = isAITurn ? 'Computer is moving…' : `${name} — turning…`;

    if (state.phase === 'over') {
      result.textContent = state.draw
        ? 'Draw — every sticker is filled!'
        : `${this.nameOf(state.winner)} wins!`;
      overlay.classList.remove('hidden');
    } else {
      overlay.classList.add('hidden');
    }
  },
  flash(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1600);
  },
};

const game = createGame(cube, hud);

// ---- Game mode (picked from the start menu) ----
let mode = null;       // '2p' | 'ai' | null (menu still open)
let level = 'medium';  // AI difficulty: 'easy' | 'medium' | 'hard'
let started = false;
let aiMark = 'O';      // which mark the computer plays (X always moves first)

// Moving first is a decisive advantage here, so difficulty also sets who starts:
// easy -> human first, hard -> computer first, medium -> a coin flip.
function aiMarkFor(lvl) {
  if (lvl === 'easy') return 'O'; // human is X, goes first
  if (lvl === 'hard') return 'X'; // computer is X, goes first
  return Math.random() < 0.5 ? 'X' : 'O';
}

// The human controls only their own turns. During the computer's turn the
// background still orbits, but taps/drags on stickers are ignored.
const humanCanAct = () => started && (mode !== 'ai' || game.state.player !== aiMark);
setupInput(canvas, camera, controls, cube, game, hud, { humanCanAct });

// ---- Computer opponent ----
const THINK_MS = 420; // pause before the computer places, so it feels deliberate
const MOVE_MS = 360;  // pause between placing a mark and turning a face
const ai = (() => {
  let acting = false;
  const timers = [];
  const cancel = () => { while (timers.length) clearTimeout(timers.pop()); acting = false; };
  function think() {
    const st = game.state;
    if (acting || !started || mode !== 'ai') return;
    if (st.winner || st.phase !== 'place' || st.player !== aiMark || cube.isAnimating()) return;
    acting = true;
    timers.push(setTimeout(() => {
      const move = chooseMove(snapshot(cube), aiMark, level);
      if (!move) { acting = false; return; }
      game.place(cube.stickers[move.si]);          // place a mark -> phase 'move'
      timers.push(setTimeout(() => {
        game.beginMove();
        cube.rotateLayer(move.axis, move.layer, move.dir).then(() => {
          game.resolveTurn();                       // back to the human
          acting = false;
        });
      }, MOVE_MS));
    }, THINK_MS));
  }
  return { think, cancel };
})();
game.setOnChange(() => ai.think()); // nudge the computer whenever the turn changes

// ---- Start menu ----
const startOverlay = document.getElementById('start');
function openMenu() {
  ai.cancel();
  started = false;
  mode = null;
  overlay.classList.add('hidden');
  startOverlay.classList.remove('hidden');
}
function startGame(m, lvl) {
  ai.cancel();
  mode = m;
  if (lvl) level = lvl;
  aiMark = m === 'ai' ? aiMarkFor(level) : 'O';
  hud.setOpponent(m === 'ai', aiMark);
  started = true;
  startOverlay.classList.add('hidden');
  game.reset(); // resets to X-to-move; if the computer is X it now plays first
}
startOverlay.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-mode]');
  if (btn) startGame(btn.dataset.mode, btn.dataset.level);
});

document.getElementById('newgame').addEventListener('click', openMenu);
document.getElementById('again').addEventListener('click', () => {
  if (mode) startGame(mode, level); else openMenu();
});

hud.update(game.getState());

// ---- Resize ----
function onResize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
onResize();

// ---- Render loop ----
renderer.setAnimationLoop(() => {
  cube.tick();
  controls.update();
  renderer.render(scene, camera);
});

// ---- Debug / test API (used for automated verification) ----
const byId = (id) => cube.stickers.find((s) => s.userData.id === id);
window.__debug = {
  counts: () => ({ cubies: cube.cubies.length, stickers: cube.stickers.length }),
  state: () => game.getState(),
  faceGrids: () => cube.faceGrids(),
  faceOf: (id) => cube.stickerFaceCell(byId(id)),
  stickerAt: (face, row, col) => {
    const s = cube.stickers.find((s) => {
      const fc = cube.stickerFaceCell(s);
      return fc.face === face && fc.row === row && fc.col === col;
    });
    return s ? s.userData.id : null;
  },
  emptyIds: () => cube.stickers.filter((s) => !s.userData.mark).map((s) => s.userData.id),
  setMark: (id, mark) => { cube.setMark(byId(id), mark); return cube.stickerFaceCell(byId(id)); },
  clearMarks: () => { for (const s of cube.stickers) cube.setMark(s, null); },
  rotate: (axis, layer, dir) => cube.rotateLayer(axis, layer, dir, 1),
  place: (id) => game.place(byId(id)),
  resolveTurn: () => game.resolveTurn(),
  checkWin: () => game.checkWin(),
  setPlayer: (p) => { game.state.player = p; },
  setPhase: (p) => { game.state.phase = p; },
  newGame: () => game.reset(),
  start: (m, lvl) => startGame(m, lvl),
  // headless self-play for tuning: returns {X, O, draw} counts over n games
  selfPlay: (levelX, levelO, n = 100) => {
    const tally = { X: 0, O: 0, draw: 0 };
    for (let i = 0; i < n; i++) tally[playGame(levelX, levelO)]++;
    return tally;
  },
  // world point -> client (clientX/clientY) pixel, for synthetic-gesture tests
  project: (x, y, z) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: (v.x * 0.5 + 0.5) * r.width + r.left, y: (-v.y * 0.5 + 0.5) * r.height + r.top };
  },
};
