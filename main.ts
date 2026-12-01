// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
//
// Strategy: exact line solving by forward/backward dynamic programming,
// propagation to a fixed point, then depth-first search that branches on the
// line with the fewest consistent placements (enumerating those placements
// when there are few, otherwise branching on one cell of the most
// constrained line). All budgets are counted in work (line solves and search
// nodes), never in wall-clock time, so two runs on the same set write the
// same bytes. Any puzzle left unsolved when its budget runs out is answered
// with its best partial grid (unknown cells empty), which is always a
// well-formed answer.
//
// Node 22 runs this file directly (erasable TypeScript only). It reads
// /input/<id>/puzzle.txt (or $MAKEFUN_INPUT_DIR) and writes
// /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR), and nothing else.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

type Clue = number[];

interface Puzzle {
  width: number;
  height: number;
  rows: Clue[];
  cols: Clue[];
}

function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.split(' ').map(Number);
  const clue = (l: string): Clue => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    width: width!,
    height: height!,
    rows: lines.slice(1, 1 + height!).map(clue),
    cols: lines.slice(1 + height!, 1 + height! + width!).map(clue),
  };
}

// ---------------------------------------------------------------------------
// Line solving: exact DP over the placements of one line's blocks.
// solveLine(line, clue, out): writes into `out` the cells every placement
// consistent with the line agrees on; returns false on contradiction.
// countPlacements(line, clue, cap): number of consistent placements, capped.
// enumPlacements(line, clue, cap): the consistent placements (as filled-cell
// masks over the line), at most `cap` of them.
// ---------------------------------------------------------------------------

class LineWork {
  // Scratch reused across calls, sized to the longest line seen.
  private emptyBefore = new Int32Array(0);
  private filledBefore = new Int32Array(0);
  private fwd = new Uint8Array(0);
  private bwd = new Uint8Array(0);
  private canEmpty = new Uint8Array(0);
  private fillMark = new Int32Array(0);
  private cnt = new Uint32Array(0);

  private ensure(L: number, k: number): void {
    if (this.emptyBefore.length < L + 1) {
      this.emptyBefore = new Int32Array(L + 1);
      this.filledBefore = new Int32Array(L + 1);
      this.canEmpty = new Uint8Array(L);
      this.fillMark = new Int32Array(L + 1);
    }
    if (this.fwd.length < (k + 1) * (L + 1)) this.fwd = new Uint8Array((k + 1) * (L + 1));
    if (this.bwd.length < (k + 1) * (L + 2)) this.bwd = new Uint8Array((k + 1) * (L + 2));
    if (this.cnt.length < (k + 1) * (L + 1)) this.cnt = new Uint32Array((k + 1) * (L + 1));
  }

  solveLine(line: Int8Array, clue: Clue, out: Int8Array): boolean {
    const L = line.length;
    const k = clue.length;
    this.ensure(L, k);
    const eb = this.emptyBefore;
    const fb = this.filledBefore;
    for (let i = 0; i < L; i++) {
      eb[i + 1] = eb[i] + (line[i] === EMPTY ? 1 : 0);
      fb[i + 1] = fb[i] + (line[i] === FILLED ? 1 : 0);
    }
    const noEmpty = (a: number, b: number): boolean => eb[b] - eb[a] === 0;
    const noFilled = (a: number, b: number): boolean => fb[b] - fb[a] === 0;
    const W1 = L + 1;
    const fwd = this.fwd;
    for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
    // Boundary cells the DP never writes (fwd[j][0], j >= 1) must be zero:
    // the arrays are reused across calls, so stale values would leak in.
    for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1]!;
      const base = j * W1;
      const prev = (j - 1) * W1;
      for (let i = 1; i <= L; i++) {
        let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
        if (!ok) {
          const s = i - len;
          if (s >= 0 && noEmpty(s, i)) {
            if (j === 1) ok = fwd[s] === 1;
            else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
          }
        }
        fwd[base + i] = ok ? 1 : 0;
      }
    }
    if (fwd[k * W1 + L] !== 1) return false;
    const W2 = L + 2;
    const bwd = this.bwd;
    for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
    // Same stale-value guard for bwd[j][L], j < k, which the DP never writes.
    for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
    for (let j = k - 1; j >= 0; j--) {
      const len = clue[j]!;
      const base = j * W2;
      const next = (j + 1) * W2;
      for (let i = L - 1; i >= 0; i--) {
        let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
        if (!ok) {
          const e = i + len;
          if (e <= L && noEmpty(i, e)) {
            if (j === k - 1) ok = bwd[k * W2 + e] === 1;
            else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
          }
        }
        bwd[base + i] = ok ? 1 : 0;
      }
    }
    const canEmpty = this.canEmpty;
    const fillMark = this.fillMark;
    canEmpty.fill(0, 0, L);
    fillMark.fill(0, 0, L + 1);
    for (let c = 0; c < L; c++) {
      if (line[c] === FILLED) continue;
      for (let j = 0; j <= k; j++) {
        if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
          canEmpty[c] = 1;
          break;
        }
      }
    }
    for (let j = 0; j < k; j++) {
      const len = clue[j]!;
      const prev = j * W1;
      const next = (j + 1) * W2;
      for (let s = 0; s + len <= L; s++) {
        if (!noEmpty(s, s + len)) continue;
        const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
        if (!left) continue;
        const e = s + len;
        const right =
          j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
        if (!right) continue;
        fillMark[s]++;
        fillMark[e]--;
      }
    }
    let run = 0;
    for (let c = 0; c < L; c++) {
      run += fillMark[c];
      const f = run > 0;
      const e = canEmpty[c] === 1;
      if (!f && !e) return false;
      out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
    }
    return true;
  }

  /** Number of placements of `clue` consistent with `line`, capped at cap+1. */
  countPlacements(line: Int8Array, clue: Clue, cap: number): number {
    const L = line.length;
    const k = clue.length;
    this.ensure(L, k);
    const eb = this.emptyBefore;
    const fb = this.filledBefore;
    for (let i = 0; i < L; i++) {
      eb[i + 1] = eb[i] + (line[i] === EMPTY ? 1 : 0);
      fb[i + 1] = fb[i] + (line[i] === FILLED ? 1 : 0);
    }
    const noEmpty = (a: number, b: number): boolean => eb[b] - eb[a] === 0;
    const noFilled = (a: number, b: number): boolean => fb[b] - fb[a] === 0;
    const W1 = L + 1;
    const cnt = this.cnt;
    const lim = cap + 1;
    for (let i = 0; i <= L; i++) cnt[i] = noFilled(0, i) ? 1 : 0;
    // Same stale-value guard for cnt[j][0], j >= 1.
    for (let j = 1; j <= k; j++) cnt[j * W1] = 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1]!;
      const base = j * W1;
      const prev = (j - 1) * W1;
      for (let i = 1; i <= L; i++) {
        let v = line[i - 1] !== FILLED ? cnt[base + i - 1] : 0;
        const s = i - len;
        if (s >= 0 && noEmpty(s, i)) {
          if (j === 1) v += cnt[s];
          else if (s >= 1 && line[s - 1] !== FILLED) v += cnt[prev + s - 1];
        }
        cnt[base + i] = v > lim ? lim : v;
      }
    }
    return cnt[k * W1 + L];
  }

  /** All placements of `clue` consistent with `line`, as arrays of block starts; at most cap. */
  enumPlacements(line: Int8Array, clue: Clue, cap: number): number[][] {
    const L = line.length;
    const k = clue.length;
    const out: number[][] = [];
    const starts: number[] = new Array(k).fill(0);
    // suffix minimum length of blocks j..k-1 including mandatory separators
    const suffix = new Int32Array(k + 1);
    for (let j = k - 1; j >= 0; j--) suffix[j] = suffix[j + 1] + clue[j]! + 1;
    const rec = (j: number, pos: number): void => {
      if (out.length >= cap) return;
      if (j === k) {
        // tail must hold no filled cell
        for (let i = pos; i < L; i++) if (line[i] === FILLED) return;
        out.push(starts.slice());
        return;
      }
      const len = clue[j]!;
      const last = L - (suffix[j] - 1);
      for (let s = pos; s <= last; s++) {
        // gap [pos, s) must hold no filled cell; block [s, s+len) no empty cell
        let ok = true;
        for (let i = pos; i < s; i++) if (line[i] === FILLED) { ok = false; break; }
        if (!ok) break; // a filled cell in the gap blocks every later start too
        for (let i = s; i < s + len; i++) if (line[i] === EMPTY) { ok = false; break; }
        if (!ok) continue;
        // separator after the block (unless last) must not be filled
        if (j < k - 1 && line[s + len] === FILLED) continue;
        starts[j] = s;
        rec(j + 1, s + len + 1);
        if (out.length >= cap) return;
      }
    };
    rec(0, 0);
    return out;
  }
}

// ---------------------------------------------------------------------------
// Solver: propagation + DFS over placements.
// ---------------------------------------------------------------------------

const SOLVED = 0;
const STUCK = 1;
const CONTRADICTION = 2;
const BUDGET_OUT = 3;

class Solver {
  private lw = new LineWork();
  private rowBuf: Int8Array;
  private rowOut: Int8Array;
  private colBuf: Int8Array;
  private colOut: Int8Array;
  private rowDirty: Uint8Array;
  private colDirty: Uint8Array;
  private puzzle: Puzzle;
  work = 0; // line solves spent
  nodes = 0; // search nodes visited
  workBudget: number;
  nodeBudget: number;

  constructor(puzzle: Puzzle, workBudget: number, nodeBudget: number) {
    this.puzzle = puzzle;
    const { width: W, height: H } = puzzle;
    this.rowBuf = new Int8Array(W);
    this.rowOut = new Int8Array(W);
    this.colBuf = new Int8Array(H);
    this.colOut = new Int8Array(H);
    this.rowDirty = new Uint8Array(H);
    this.colDirty = new Uint8Array(W);
    this.workBudget = workBudget;
    this.nodeBudget = nodeBudget;
  }

  /**
   * Propagate `grid` to a fixed point (in place). With `initRd`/`initCd` only
   * those lines start dirty (a trial that changed one cell); without them
   * every line starts dirty (a fresh grid).
   */
  propagate(grid: Int8Array, initRd: Uint8Array | null = null, initCd: Uint8Array | null = null): number {
    const { width: W, height: H, rows, cols } = this.puzzle;
    const rd = this.rowDirty;
    const cd = this.colDirty;
    if (initRd !== null) rd.set(initRd);
    else rd.fill(1);
    if (initCd !== null) cd.set(initCd);
    else cd.fill(1);
    for (let more = true; more; ) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!rd[y]) continue;
        rd[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) {
          this.rowBuf[x] = grid[y * W + x];
          if (this.rowBuf[x] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (++this.work > this.workBudget) return BUDGET_OUT;
        if (!this.lw.solveLine(this.rowBuf, rows[y]!, this.rowOut)) return CONTRADICTION;
        for (let x = 0; x < W; x++) {
          if (this.rowOut[x] !== this.rowBuf[x]) {
            grid[y * W + x] = this.rowOut[x];
            cd[x] = 1;
            more = true;
          }
        }
      }
      for (let x = 0; x < W; x++) {
        if (!cd[x]) continue;
        cd[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) {
          this.colBuf[y] = grid[y * W + x];
          if (this.colBuf[y] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (++this.work > this.workBudget) return BUDGET_OUT;
        if (!this.lw.solveLine(this.colBuf, cols[x]!, this.colOut)) return CONTRADICTION;
        for (let y = 0; y < H; y++) {
          if (this.colOut[y] !== this.colBuf[y]) {
            grid[y * W + x] = this.colOut[y];
            rd[y] = 1;
            more = true;
          }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return STUCK;
    return SOLVED;
  }

  /** One trial: `grid` copied, `cell` set to `value`, propagated from that cell's lines. */
  private trial(grid: Int8Array, cell: number, value: number): { grid: Int8Array; status: number } {
    const { width: W, height: H } = this.puzzle;
    const g = grid.slice();
    g[cell] = value;
    const dr = new Uint8Array(H);
    const dc = new Uint8Array(W);
    dr[(cell / W) | 0] = 1;
    dc[cell % W] = 1;
    return { grid: g, status: this.propagate(g, dr, dc) };
  }

  /**
   * Probing (in place): line solving, then every unknown cell tried both
   * ways. A value that contradicts is ruled out (the other trial's propagated
   * grid is adopted); cells both trials agree on are set. Repeats until a
   * full pass moves nothing.
   */
  probe(grid: Int8Array): number {
    let status = this.propagate(grid);
    if (status !== STUCK) return status;
    for (let moved = true; moved; ) {
      moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        if (this.work > this.workBudget) return BUDGET_OUT;
        const a = this.trial(grid, cell, FILLED);
        if (a.status === SOLVED) {
          grid.set(a.grid);
          return SOLVED;
        }
        const b = this.trial(grid, cell, EMPTY);
        if (this.work > this.workBudget) return BUDGET_OUT;
        if (b.status === SOLVED && a.status === CONTRADICTION) {
          grid.set(b.grid);
          return SOLVED;
        }
        if (a.status === CONTRADICTION && b.status === CONTRADICTION) return CONTRADICTION;
        let changed = false;
        if (a.status === CONTRADICTION) {
          grid.set(b.grid);
          changed = true;
        } else if (b.status === CONTRADICTION) {
          grid.set(a.grid);
          changed = true;
        } else {
          for (let i = 0; i < grid.length; i++) {
            if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
              grid[i] = a.grid[i];
              changed = true;
            }
          }
          if (changed) {
            status = this.propagate(grid);
            if (status !== STUCK) return status;
          }
        }
        if (changed) moved = true;
      }
    }
    return STUCK;
  }

  /** The line (row or column) with the fewest unknown cells, and its first unknown cell. */
  private pickBranch(grid: Int8Array): { isRow: boolean; index: number; cell: number; unknowns: number } | null {
    const { width: W, height: H } = this.puzzle;
    let best: { isRow: boolean; index: number; cell: number; unknowns: number } | null = null;
    for (let y = 0; y < H; y++) {
      let n = 0;
      let first = -1;
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
      if (n > 0 && (best === null || n < best.unknowns)) best = { isRow: true, index: y, cell: first, unknowns: n };
    }
    for (let x = 0; x < W; x++) {
      let n = 0;
      let first = -1;
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
      if (n > 0 && (best === null || n < best.unknowns)) best = { isRow: false, index: x, cell: first, unknowns: n };
    }
    return best;
  }

  /** Apply one placement of a line to a grid copy: blocks filled, the rest empty. */
  private applyPlacement(grid: Int8Array, isRow: boolean, index: number, clue: Clue, starts: number[]): void {
    const { width: W } = this.puzzle;
    const L = isRow ? W : this.puzzle.height;
    const filled = new Uint8Array(L);
    for (let j = 0; j < clue.length; j++) {
      for (let i = 0; i < clue[j]!; i++) filled[starts[j]! + i] = 1;
    }
    for (let i = 0; i < L; i++) {
      const cell = isRow ? index * W + i : i * W + index;
      grid[cell] = filled[i] ? FILLED : EMPTY;
    }
  }

  /** DFS; returns a solved grid, or null when the budget runs out / no solution. */
  search(start: Int8Array): Int8Array | null {
    const dfs = (grid: Int8Array): Int8Array | null => {
      if (++this.nodes > this.nodeBudget) return null;
      const status = this.probe(grid);
      if (status === SOLVED) return grid;
      if (status !== STUCK) return null; // contradiction or budget out
      const branch = this.pickBranch(grid);
      if (branch === null) return null;
      const { width: W, height: H, rows, cols } = this.puzzle;
      // Branch over the line's placements when there are few of them: each
      // placement sets the whole line, so the tree stays shallow.
      const line = branch.isRow ? this.rowBuf : this.colBuf;
      const clue = branch.isRow ? rows[branch.index]! : cols[branch.index]!;
      if (branch.isRow) for (let x = 0; x < W; x++) line[x] = grid[branch.index * W + x];
      else for (let y = 0; y < H; y++) line[y] = grid[y * W + branch.index];
      const count = this.lw.countPlacements(line, clue, 32);
      if (count >= 2 && count <= 32) {
        const placements = this.lw.enumPlacements(line, clue, 64);
        if (placements.length === count) {
          for (const starts of placements) {
            const g = grid.slice();
            this.applyPlacement(g, branch.isRow, branch.index, clue, starts);
            const found = dfs(g);
            if (found !== null) return found;
            if (this.nodes > this.nodeBudget || this.work > this.workBudget) return null;
          }
          return null;
        }
      }
      // Otherwise branch on one cell of the most constrained line.
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[branch.cell] = v;
        const found = dfs(g);
        if (found !== null) return found;
        if (this.nodes > this.nodeBudget || this.work > this.workBudget) return null;
      }
      return null;
    };
    return dfs(start);
  }
}

// ---------------------------------------------------------------------------
// Driver: one run over the whole set. Budgets are per puzzle, scaled by size,
// so the total work stays bounded whatever the set draws.
// ---------------------------------------------------------------------------

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function solveOne(puzzle: Puzzle): Int8Array {
  const cells = puzzle.width * puzzle.height;
  // Large puzzles: line solving and probing settle almost nothing on random
  // 60-70 grids, and search thrashes there, so answer the line-solved
  // partial grid (always a well-formed answer) and spend the work where it
  // pays: the smaller puzzles below.
  if (cells > 2500) {
    const fallback = new Solver(puzzle, 50_000, 1000);
    const start = new Int8Array(cells);
    fallback.propagate(start);
    return start;
  }
  // Work budget: generous for small puzzles, capped so the set stays in time.
  const workBudget = 600_000 + cells * 400;
  const nodeBudget = 60_000;
  const solver = new Solver(puzzle, workBudget, nodeBudget);
  const start = new Int8Array(cells);
  const found = solver.search(start);
  if (found !== null) return found;
  // Budget out or no solution found: answer the best partial grid we have
  // (propagate once more from scratch and keep whatever it settles).
  const fallback = new Solver(puzzle, workBudget, nodeBudget);
  fallback.propagate(start);
  return start;
}

function gridText(puzzle: Puzzle, grid: Int8Array): string {
  const { width: W, height: H } = puzzle;
  const lines: string[] = [];
  for (let y = 0; y < H; y++) {
    let s = '';
    for (let x = 0; x < W; x++) s += grid[y * W + x] === FILLED ? '#' : '.';
    lines.push(s);
  }
  return lines.join('\n') + '\n';
}

for (const id of readdirSync(INPUT).sort()) {
  const puzzle = readPuzzle(readFileSync(join(INPUT, id, 'puzzle.txt'), 'utf8'));
  const grid = solveOne(puzzle);
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'solution.txt'), gridText(puzzle, grid));
}
