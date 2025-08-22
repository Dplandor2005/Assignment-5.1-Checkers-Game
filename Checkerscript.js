/**  forced captures, multi-jumps, kinging, win check, sounds */
const size = 8;
const RED = "red";
const BLACK = "black";

const boardEl = document.getElementById("board");
const turnInfo = document.getElementById("turnInfo");
const hintInfo = document.getElementById("hintInfo");
const resetBtn = document.getElementById("resetBtn");

// --------- Game State ---------
let board; // 8x8 array of null or { color: 'red'|'black', king: boolean }
let current = RED;
let selected = null; // {r,c}
let forcedChain = null; // if in multi-capture chain, lock to a single piece {r,c}

init();

resetBtn.addEventListener("click", init);

function init(){
  board = Array.from({ length: size }, () => Array(size).fill(null));
  // Place pieces on dark squares: rows 0-2 BLACK, rows 5-7 RED
  for (let r = 0; r < size; r++){
    for (let c = 0; c < size; c++){
      const dark = (r + c) % 2 === 1;
      if (!dark) continue;
      if (r < 3) board[r][c] = { color: BLACK, king: false };
      if (r > 4) board[r][c] = { color: RED, king: false };
    }
  }
  current = RED;
  selected = null;
  forcedChain = null;
  render();
  updateStatus();
}

// --------- Rendering ---------
function render(){
  boardEl.innerHTML = "";
  for (let r = 0; r < size; r++){
    for (let c = 0; c < size; c++){
      const sq = document.createElement("div");
      sq.className = "square " + (((r + c) % 2 === 0) ? "light" : "dark");
      sq.dataset.r = r; sq.dataset.c = c;
      sq.setAttribute("role","gridcell");

      const cell = board[r][c];
      if (cell){
        const p = document.createElement("button");
        p.className = `piece ${cell.color}` + (cell.king ? " king" : "");
        p.dataset.r = r; p.dataset.c = c;
        p.ariaLabel = `${cell.color} piece${cell.king ? " (king)" : ""} at ${r},${c}`;
        if (selected && selected.r === r && selected.c === c) p.classList.add("selected");
        p.addEventListener("click", onPieceClick);
        sq.appendChild(p);
      }
      sq.addEventListener("click", onSquareClick);
      boardEl.appendChild(sq);
    }
  }
  // Draw move hints if a piece is selected
  drawMoveHints();
}

function drawMoveHints(){
  // Clear existing hints by re-looping squares
  const legal = selected ? getLegalMoves(selected.r, selected.c, /*enforceGlobalCapture*/ true) : [];
  for (const child of boardEl.children){
    child.classList.remove("highlight","capture-target");
    const r = +child.dataset.r, c = +child.dataset.c;
    if (!selected) continue;
    // mark origin piece square
    if (r === selected.r && c === selected.c) child.classList.add("highlight");
    // mark available destinations
    const hit = legal.find(m => m.to.r === r && m.to.c === c);
    if (hit){
      child.classList.add("highlight");
      const hint = document.createElement("div");
      hint.className = "move-hint";
      const dot = document.createElement("div");
      dot.className = "move-dot";
      hint.appendChild(dot);
      if (hit.capture) child.classList.add("capture-target");
      child.appendChild(hint);
    }
  }
}

function updateStatus(msg){
  turnInfo.textContent = `Turn: ${cap(current)}`;
  hintInfo.textContent = msg ?? captureReminder();
}

function captureReminder(){
  const caps = playerHasAnyCapture(current);
  return caps ? "A capture is available and must be taken." : "";
}

// --------- Input Handlers ---------
function onPieceClick(e){
  const r = +e.currentTarget.dataset.r, c = +e.currentTarget.dataset.c;
  const piece = board[r][c];
  if (!piece) return;

  // Only allow selecting current player's piece
  if (piece.color !== current) return playTone("deny");

  // If in forced capture chain, only allow that piece
  if (forcedChain && (forcedChain.r !== r || forcedChain.c !== c)){
    return playTone("deny");
  }

  // Toggle selection
  if (selected && selected.r === r && selected.c === c){
    selected = null;
    render();
    playTone("click");
    return;
  }
  selected = { r, c };
  render();
  playTone("click");
}

function onSquareClick(e){
  const sq = e.currentTarget;
  const r = +sq.dataset.r, c = +sq.dataset.c;

  if (!selected) return;

  // Only move to empty dark squares
  if ((r + c) % 2 === 0) return;
  if (board[r][c]) return;

  const moves = getLegalMoves(selected.r, selected.c, /*enforceGlobalCapture*/ true);
  const chosen = moves.find(m => m.to.r === r && m.to.c === c);
  if (!chosen) { playTone("deny"); return; }

  // Execute move
  applyMove(selected, chosen);
}

// --------- Rules & Moves ---------
function getDirections(piece){
  // Kings move both ways; men move forward (red up: decreasing r, black down: increasing r)
  if (piece.king) return [[-1,-1],[-1,1],[1,-1],[1,1]];
  return (piece.color === RED) ? [[-1,-1],[-1,1]] : [[1,-1],[1,1]];
}

/** Get legal moves for a given piece.
 * If enforceGlobalCapture = true and any capture exists for the player,
 * only return capture moves (forced capture rule).
 */
function getLegalMoves(r, c, enforceGlobalCapture){
  const piece = board[r][c];
  if (!piece) return [];
  if (piece.color !== current) return [];

  const dirs = getDirections(piece);
  const moves = [];
  const captures = [];

  for (const [dr, dc] of dirs){
    const r1 = r + dr, c1 = c + dc;
    // Simple move
    if (inBounds(r1,c1) && !board[r1][c1]){
      moves.push({ to:{r:r1,c:c1}, capture:null });
    }
    // Capture
    const r2 = r + 2*dr, c2 = c + 2*dc;
    if (inBounds(r2,c2) && !board[r2][c2] && board[r1]?.[c1] && board[r1][c1].color !== piece.color){
      captures.push({ to:{r:r2,c:c2}, capture:{ r:r1, c:c1 } });
    }
  }

  // If in forced chain, only allow captures
  if (forcedChain && (forcedChain.r === r && forcedChain.c === c)){
    return captures;
  }

  if (enforceGlobalCapture && playerHasAnyCapture(current)){
    return captures;
  }

  return captures.length ? captures : moves;
}

function playerHasAnyCapture(color){
  for (let r=0;r<size;r++){
    for (let c=0;c<size;c++){
      const p = board[r][c];
      if (p && p.color === color){
        if (getLegalMoves(r,c,false).some(m => m.capture)) return true;
      }
    }
  }
  return false;
}

function inBounds(r,c){ return r>=0 && r<size && c>=0 && c<size; }

function applyMove(from, move){
  const piece = board[from.r][from.c];
  const to = move.to;

  // Move piece
  board[to.r][to.c] = piece;
  board[from.r][from.c] = null;

  // Capture, if any
  let didCapture = false;
  if (move.capture){
    const { r:cr, c:cc } = move.capture;
    board[cr][cc] = null;
    didCapture = true;
  }

  // King promotion
  const reachTop = (piece.color === RED && to.r === 0);
  const reachBottom = (piece.color === BLACK && to.r === size-1);
  const crownedNow = (!piece.king && (reachTop || reachBottom));
  if (crownedNow) piece.king = true;

  render();

  if (didCapture){
    playTone(crownedNow ? "king" : "capture");
  } else {
    playTone("move");
  }

  // Multi-capture: if captured, check for more captures from the new position
  if (didCapture){
    const further = getLegalMoves(to.r, to.c, /*enforceGlobalCapture*/ false).filter(m => m.capture);
    if (further.length){
      // lock to this piece until no more captures
      forcedChain = { r: to.r, c: to.c };
      selected = { r: to.r, c: to.c };
      render();
      updateStatus("You made a capture — continue jumping if possible.");
      return;
    }
  }

  // End of turn
  forcedChain = null;
  selected = null;
  current = (current === RED) ? BLACK : RED;

  // Win check
  const winner = getWinner();
  if (winner){
    updateStatus(`${cap(winner)} wins!`);
    playTone("win");
    // disable further moves by clearing current (optional)
    return;
  }

  render();
  updateStatus();
}

function getWinner(){
  const opp = (current === RED) ? BLACK : RED;
  const oppPieces = [];
  for (let r=0;r<size;r++){
    for (let c=0;c<size;c++){
      if (board[r][c]?.color === opp) oppPieces.push({r,c});
    }
  }
  if (oppPieces.length === 0) return current;

  // If opponent has no legal moves, current wins
  const oppHasMove = oppPieces.some(({r,c}) => getLegalMovesForColor(r,c,opp).length > 0);
  return oppHasMove ? null : current;
}

function getLegalMovesForColor(r,c,color){
  const saveCurrent = current;
  current = color;
  const res = getLegalMoves(r,c,true);
  current = saveCurrent;
  return res;
}

// --------- Sound (WebAudio, no external files) ---------
let audioCtx;
function makeCtx(){
  if (!audioCtx) {
    try{ audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }catch{}
  }
}
function playTone(type){
  makeCtx();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.connect(g); g.connect(audioCtx.destination);

  let freq = 440, dur = 0.08;
  switch(type){
    case "click": freq=520; dur=.06; break;
    case "move": freq=420; dur=.09; break;
    case "capture": freq=280; dur=.12; break;
    case "king": freq=660; dur=.18; break;
    case "deny": freq=160; dur=.12; break;
    case "win": freq=740; dur=.4; break;
  }

  o.frequency.value = freq;
  o.type = (type==="win"||type==="king") ? "triangle" : "sine";
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.2, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  o.start(now);
  o.stop(now + dur + 0.02);
}

// --------- Helpers ---------
function cap(s){ return s[0].toUpperCase()+s.slice(1); }