import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---- Tunables ----
const SIZE = 0.95;          // cubie body size (a 0.05 gap shows the black body between cubies)
const STICKER = 0.82;       // white sticker square
const HALF = SIZE / 2;
const STICKER_OFFSET = HALF + 0.012; // sit the sticker just proud of the body
const TURN_MS = 220;

// Hover tint: the sticker under the cursor takes on the current player's color,
// so it's obvious which space a tap will claim. (Multiplied onto the white sticker.)
const HOVER_X = 0x5b9bff;   // a vivid, lightened blue  (X / --x)
const HOVER_O = 0xff924d;   // a vivid, lightened orange (O / --o)
const NO_TINT = 0xffffff;   // white = the sticker's normal, untinted color

const FACE_KEYS = ['+x', '-x', '+y', '-y', '+z', '-z'];

// ---- Small axis helpers (shared with input.js) ----
export function nearestAxis(v) {
  const ax = Math.abs(v.x), ay = Math.abs(v.y), az = Math.abs(v.z);
  if (ax >= ay && ax >= az) return { axis: 'x', sign: Math.sign(v.x) || 1 };
  if (ay >= ax && ay >= az) return { axis: 'y', sign: Math.sign(v.y) || 1 };
  return { axis: 'z', sign: Math.sign(v.z) || 1 };
}
export function axisVec(axis, sign = 1) {
  return new THREE.Vector3(axis === 'x' ? sign : 0, axis === 'y' ? sign : 0, axis === 'z' ? sign : 0);
}
function inPlaneAxes(axis) {
  return axis === 'x' ? ['y', 'z'] : axis === 'y' ? ['x', 'z'] : ['x', 'y'];
}

// ---- Sticker textures (white rounded square, optionally an X or O) ----
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function makeStickerTexture(mark) {
  const S = 160;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  roundRect(ctx, 10, 10, S - 20, S - 20, 26);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  if (mark === 'X') {
    ctx.strokeStyle = '#2f6bff';
    ctx.lineWidth = 24;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(52, 52); ctx.lineTo(108, 108);
    ctx.moveTo(108, 52); ctx.lineTo(52, 108);
    ctx.stroke();
  } else if (mark === 'O') {
    ctx.strokeStyle = '#ff7a33';
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.arc(80, 80, 34, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createCube(scene) {
  const cubies = [];
  const stickers = [];
  let nextId = 0;

  const blankTex = makeStickerTexture(null);
  const bodyGeo = new RoundedBoxGeometry(SIZE, SIZE, SIZE, 3, 0.06);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.55, metalness: 0.05 });
  const stickerGeo = new THREE.PlaneGeometry(STICKER, STICKER);
  const Z = new THREE.Vector3(0, 0, 1);

  let hovered = null; // the sticker currently tinted under the cursor (place phase only)

  function addSticker(cubie, dir) {
    const mat = new THREE.MeshBasicMaterial({ map: blankTex, transparent: true });
    const mesh = new THREE.Mesh(stickerGeo, mat);
    mesh.position.copy(dir).multiplyScalar(STICKER_OFFSET);
    mesh.quaternion.setFromUnitVectors(Z, dir);
    mesh.userData = { id: nextId++, mark: null, cubie, baseNormal: dir.clone() };
    cubie.add(mesh);
    stickers.push(mesh);
  }

  function build() {
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          if (x === 0 && y === 0 && z === 0) continue; // hidden core
          const cubie = new THREE.Group();
          cubie.position.set(x, y, z);
          cubie.userData.home = new THREE.Vector3(x, y, z);
          cubie.add(new THREE.Mesh(bodyGeo, bodyMat));
          if (x !== 0) addSticker(cubie, new THREE.Vector3(Math.sign(x), 0, 0));
          if (y !== 0) addSticker(cubie, new THREE.Vector3(0, Math.sign(y), 0));
          if (z !== 0) addSticker(cubie, new THREE.Vector3(0, 0, Math.sign(z)));
          scene.add(cubie);
          cubies.push(cubie);
        }
      }
    }
  }
  build();

  // ---- Snap a cubie back to the integer grid + an axis-aligned orientation ----
  function snapCubie(c) {
    c.position.set(Math.round(c.position.x), Math.round(c.position.y), Math.round(c.position.z));
    const m = new THREE.Matrix4().makeRotationFromQuaternion(c.quaternion);
    const e = m.elements;
    const bx = nearestAxis(new THREE.Vector3(e[0], e[1], e[2]));
    const by = nearestAxis(new THREE.Vector3(e[4], e[5], e[6]));
    const bz = nearestAxis(new THREE.Vector3(e[8], e[9], e[10]));
    const m2 = new THREE.Matrix4().makeBasis(
      axisVec(bx.axis, bx.sign), axisVec(by.axis, by.sign), axisVec(bz.axis, bz.sign)
    );
    c.quaternion.setFromRotationMatrix(m2);
  }

  // ---- Move engine: rotate a layer 90deg and bake ----
  let active = null;
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  function rotateLayer(axis, layer, dir, duration = TURN_MS) {
    return new Promise((resolve) => {
      const pivot = new THREE.Group();
      scene.add(pivot);
      const sel = cubies.filter((c) => Math.round(c.position[axis]) === layer);
      sel.forEach((c) => pivot.attach(c));
      active = {
        pivot, sel,
        axisVec: axisVec(axis, 1),
        target: dir * Math.PI / 2,
        start: performance.now(),
        duration,
        resolve,
      };
    });
  }

  function tick() {
    if (!active) return;
    const t = Math.min(1, (performance.now() - active.start) / active.duration);
    active.pivot.setRotationFromAxisAngle(active.axisVec, active.target * easeInOut(t));
    if (t >= 1) {
      active.sel.forEach((c) => { scene.attach(c); snapCubie(c); });
      scene.remove(active.pivot);
      const done = active.resolve;
      active = null;
      done();
    }
  }
  const isAnimating = () => !!active;

  // ---- Marks ----
  function setMark(sticker, mark) {
    sticker.userData.mark = mark;
    const old = sticker.material.map;
    sticker.material.map = mark ? makeStickerTexture(mark) : blankTex;
    if (old && old !== blankTex && old !== sticker.material.map) old.dispose();
    sticker.material.needsUpdate = true;
  }

  // ---- Where does a sticker currently live? (face + 3x3 cell) ----
  const _n = new THREE.Vector3();
  function stickerFaceCell(s) {
    const c = s.userData.cubie;
    _n.copy(s.userData.baseNormal).applyQuaternion(c.quaternion);
    const a = nearestAxis(_n);
    const p = {
      x: Math.round(c.position.x),
      y: Math.round(c.position.y),
      z: Math.round(c.position.z),
    };
    const [u, v] = inPlaneAxes(a.axis);
    return {
      face: (a.sign > 0 ? '+' : '-') + a.axis,
      row: p[v] + 1,
      col: p[u] + 1,
    };
  }

  function faceGrids() {
    const g = {};
    for (const k of FACE_KEYS) g[k] = [[null, null, null], [null, null, null], [null, null, null]];
    for (const s of stickers) {
      const fc = stickerFaceCell(s);
      g[fc.face][fc.row][fc.col] = s.userData.mark;
    }
    return g;
  }

  // ---- Hover tint (driven by input.js; only used during the place phase) ----
  // Color the sticker under the cursor in the current player's color so it's clear
  // which space a tap will claim. Restores the previous sticker to plain white first.
  function setHover(sticker, mark) {
    if (sticker === hovered) return;
    if (hovered) hovered.material.color.setHex(NO_TINT);
    hovered = sticker || null;
    if (hovered) hovered.material.color.setHex(mark === 'O' ? HOVER_O : HOVER_X);
  }

  // ---- Reset to a solved, unmarked cube ----
  function reset() {
    for (const c of cubies) {
      c.position.copy(c.userData.home);
      c.quaternion.identity();
    }
    for (const s of stickers) setMark(s, null);
    setHover(null);
  }

  return {
    cubies, stickers,
    rotateLayer, tick, isAnimating,
    setMark, stickerFaceCell, faceGrids, reset,
    setHover, inPlaneAxes,
  };
}
