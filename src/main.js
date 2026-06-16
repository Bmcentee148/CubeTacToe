import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createCube } from './cube.js';
import { createGame } from './game.js';
import { setupInput } from './input.js';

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
  update(state) {
    badge.textContent = state.player;
    badge.className = 'badge ' + (state.player === 'X' ? 'x' : 'o');
    const name = state.player === 'X' ? 'Player 1 (X)' : 'Player 2 (O)';
    if (state.phase === 'place') statusEl.textContent = `${name} — tap an empty sticker`;
    else if (state.phase === 'move') statusEl.textContent = `${name} — drag a face to turn`;
    else if (state.phase === 'animating') statusEl.textContent = `${name} — turning…`;

    if (state.phase === 'over') {
      result.textContent = state.draw
        ? 'Draw — every sticker is filled!'
        : `${state.winner === 'X' ? 'Player 1 (X)' : 'Player 2 (O)'} wins!`;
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
setupInput(canvas, camera, controls, cube, game, hud);
hud.update(game.getState());

document.getElementById('newgame').addEventListener('click', () => game.reset());
document.getElementById('again').addEventListener('click', () => game.reset());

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
  // world point -> client (clientX/clientY) pixel, for synthetic-gesture tests
  project: (x, y, z) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: (v.x * 0.5 + 0.5) * r.width + r.left, y: (-v.y * 0.5 + 0.5) * r.height + r.top };
  },
};
