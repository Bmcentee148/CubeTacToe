// Pure game logic: turn flow + win detection.
// Win is checked ONLY in resolveTurn() (i.e. after a rotation completes) — never in placeMark().

const LINES = (() => {
  const lines = [];
  for (let r = 0; r < 3; r++) lines.push([[r, 0], [r, 1], [r, 2]]); // rows
  for (let c = 0; c < 3; c++) lines.push([[0, c], [1, c], [2, c]]); // columns
  lines.push([[0, 0], [1, 1], [2, 2]]);                              // diagonals
  lines.push([[0, 2], [1, 1], [2, 0]]);
  return lines;
})();

const TOTAL_STICKERS = 54;

export function createGame(cube, hud) {
  const state = { player: 'X', phase: 'place', winner: null, draw: false, marks: 0 };

  // Observers (e.g. the AI controller) are notified after every state change.
  let onChange = null;
  function sync() {
    hud.update(state);
    if (onChange) onChange(state);
  }

  function place(sticker) {
    if (state.phase !== 'place' || state.winner) return false;
    if (sticker.userData.mark) return false;
    cube.setMark(sticker, state.player);
    state.marks++;
    state.phase = 'move'; // must now make exactly one cube move
    sync();
    return true;
  }

  function beginMove() {
    state.phase = 'animating';
    sync();
  }

  // Scan all six faces. Active (just-moved) player wins ties; otherwise an
  // opponent line the move happened to complete also wins.
  function checkWin() {
    const grids = cube.faceGrids();
    const found = { X: false, O: false };
    for (const key in grids) {
      const g = grids[key];
      for (const ln of LINES) {
        const a = g[ln[0][0]][ln[0][1]];
        if (!a) continue;
        if (a === g[ln[1][0]][ln[1][1]] && a === g[ln[2][0]][ln[2][1]]) found[a] = true;
      }
    }
    const opp = state.player === 'X' ? 'O' : 'X';
    if (found[state.player]) return state.player;
    if (found[opp]) return opp;
    return null;
  }

  // Called once the cube rotation has finished.
  function resolveTurn() {
    const winner = checkWin();
    if (winner) {
      state.winner = winner;
      state.phase = 'over';
    } else if (state.marks >= TOTAL_STICKERS) {
      state.draw = true;
      state.phase = 'over';
    } else {
      state.player = state.player === 'X' ? 'O' : 'X';
      state.phase = 'place';
    }
    sync();
    return winner;
  }

  function reset() {
    cube.reset();
    state.player = 'X';
    state.phase = 'place';
    state.winner = null;
    state.draw = false;
    state.marks = 0;
    sync();
  }

  const getState = () => ({ ...state });
  const setOnChange = (fn) => { onChange = fn; };

  return { state, place, beginMove, resolveTurn, checkWin, reset, getState, setOnChange };
}
