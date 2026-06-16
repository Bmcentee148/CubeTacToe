# Cube-Tac-Toe

Tic-tac-toe played on the surface of a 3×3 Rubik's cube. The cube has a black body and
all-white stickers; your marks live **on the stickers**, so they slide around the cube every
time a face is turned.

## Run it

ES modules need to be served over HTTP (opening the file directly won't work). From this
folder:

```bash
python3 -m http.server 8000
```

Then open **http://localhost:8000** in a modern browser. (Three.js is loaded from a CDN, so
the first load needs an internet connection.)

## Controls

- **Tap a white sticker** to place your mark on it.
- **Drag a face** (a row/column of stickers) to turn that layer — required after every placement.
- **Drag the empty background** to rotate the whole cube and inspect every side.
- **New Game** resets the board.

## Rules

1. Player 1 is **X**, Player 2 is **O**. Player 1 goes first.
2. On your turn: first **place** your mark on any empty sticker, then make **exactly one**
   standard cube move (a 90° face turn).
3. Win by lining up **three of your marks in a row** — horizontally, vertically, or diagonally —
   on any single 3×3 face.
4. **Victory is checked only after the rotation finishes**, never right after a mark is placed.
   So a mark alone can't win, and the move you're forced to make can complete *or* break a line —
   including handing the win to your opponent if your turn lines up three of theirs.
5. All 54 stickers (including the 6 fixed centers) are fair game. If every sticker fills up with
   no line, it's a draw.

## How it's built

Plain static site, no build step:

- `index.html` — markup, HUD, and the Three.js import map.
- `styles.css` — HUD / overlay styling.
- `src/cube.js` — Three.js scene, the 26 cubies + 54 stickers, the layer-turn move engine, and
  the spatial face/cell mapping used for win detection.
- `src/game.js` — turn state machine and win detection.
- `src/input.js` — pointer gestures (tap to place, drag a face to turn, drag background to orbit).
- `src/main.js` — wiring, render loop, and a `window.__debug` API used for testing.
