import * as THREE from 'three';
import { nearestAxis, axisVec } from './cube.js';

const DRAG_THRESHOLD = 8; // px before a sticker drag becomes a layer turn

export function setupInput(dom, camera, controls, cube, game, hud, opts = {}) {
  // In 1-player mode the human only controls their own turns; this gates out
  // taps/drags (and the hover tint) while the computer is thinking/moving.
  const humanCanAct = opts.humanCanAct || (() => true);
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pending = null;

  function pick(clientX, clientY) {
    const r = dom.getBoundingClientRect();
    ndc.x = ((clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -((clientY - r.top) / r.height) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(cube.stickers, false);
    return hits.length ? hits[0].object : null;
  }

  const _v = new THREE.Vector3();
  function worldToScreen(p) {
    _v.copy(p).project(camera);
    const r = dom.getBoundingClientRect();
    return { x: (_v.x * 0.5 + 0.5) * r.width, y: (-_v.y * 0.5 + 0.5) * r.height };
  }
  function screenDir(origin, axisName) {
    const a = worldToScreen(origin.clone().add(axisVec(axisName, 0.6)));
    let dx = a.x - originScreen.x, dy = a.y - originScreen.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  }
  let originScreen = { x: 0, y: 0 };

  // Capture phase so we can suppress OrbitControls before it reacts to a turn drag.
  dom.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  dom.addEventListener('pointermove', onHover);
  dom.addEventListener('pointerleave', clearHover);

  // Tint the empty sticker under the cursor, but only while it's the player's turn
  // to place a mark — never during the rotate ("move") phase or an animation.
  function onHover(e) {
    const st = game.state;
    if (pending || cube.isAnimating() || st.phase !== 'place' || !humanCanAct()) { clearHover(); return; }
    const sticker = pick(e.clientX, e.clientY);
    const placeable = sticker && !sticker.userData.mark;
    cube.setHover(placeable ? sticker : null, st.player);
    dom.style.cursor = placeable ? 'pointer' : '';
  }
  function clearHover() {
    cube.setHover(null);
    dom.style.cursor = '';
  }

  function onDown(e) {
    if (cube.isAnimating()) return;
    const st = game.state;
    if (st.phase === 'over') return; // let OrbitControls keep orbiting the result
    if (!humanCanAct()) return;      // not your turn (computer is playing) — let it orbit only

    clearHover(); // a gesture is starting — drop the hover tint
    const sticker = pick(e.clientX, e.clientY);
    if (!sticker) { pending = null; return; } // background -> OrbitControls orbits

    if (st.phase === 'place') {
      // Leave controls enabled: a small move is a "tap" (place); a real drag orbits.
      pending = { type: 'place', sticker, x: e.clientX, y: e.clientY };
      return;
    }

    if (st.phase === 'move') {
      // We own this gesture: it is a layer turn, not an orbit.
      controls.enabled = false;
      const cubie = sticker.userData.cubie;
      const worldNormal = sticker.userData.baseNormal.clone().applyQuaternion(cubie.quaternion);
      const N = nearestAxis(worldNormal);
      const [u, v] = cube.inPlaneAxes(N.axis);
      originScreen = worldToScreen(cubie.position);
      pending = {
        type: 'turn', sticker, cubie, N, u, v,
        uDir: screenDir(cubie.position, u),
        vDir: screenDir(cubie.position, v),
        x: e.clientX, y: e.clientY, committed: false,
      };
    }
  }

  function onMove(e) {
    if (!pending || pending.type !== 'turn' || pending.committed) return;
    const dx = e.clientX - pending.x;
    const dy = e.clientY - pending.y;
    if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;

    // Which in-plane axis is the drag aligned with?
    const du = dx * pending.uDir.x + dy * pending.uDir.y;
    const dv = dx * pending.vDir.x + dy * pending.vDir.y;
    const T = Math.abs(du) >= Math.abs(dv)
      ? axisVec(pending.u, Math.sign(du) || 1)
      : axisVec(pending.v, Math.sign(dv) || 1);

    // Rotation axis W = N x T; dragging the sticker pushes it toward T.
    const Nvec = axisVec(pending.N.axis, pending.N.sign);
    const W = nearestAxis(new THREE.Vector3().crossVectors(Nvec, T));
    const layer = Math.round(pending.cubie.position[W.axis]);

    pending.committed = true;
    pending = null;

    game.beginMove();
    cube.rotateLayer(W.axis, layer, W.sign).then(() => {
      controls.enabled = true;
      game.resolveTurn();
    });
  }

  function onUp(e) {
    if (!pending) return;
    const dx = e.clientX - pending.x;
    const dy = e.clientY - pending.y;
    const moved = Math.hypot(dx, dy);

    if (pending.type === 'place' && moved < DRAG_THRESHOLD) {
      if (!game.place(pending.sticker)) {
        hud.flash('That sticker is taken — pick an empty one.');
      } else {
        clearHover(); // placed — it's the rotate phase now, no tint
      }
    } else if (pending.type === 'turn' && !pending.committed) {
      controls.enabled = true; // was just a tap in the move phase
      hud.flash('Drag a face to turn the cube.');
    }
    pending = null;
  }
}
