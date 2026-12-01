# Line-Probe Search Nonogram Solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/zairzuab/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/zairzuab/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver for the [make.fun bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202): one program answers a whole set of 10 puzzles in a single run.

## How it solves

- **Exact line solving** — forward/backward dynamic programming over each row's and column's block placements, to a fixed point. The DP scratch arrays are reused across calls (with their unwritten boundary cells zeroed each call).
- **Probing** — every unknown cell is tried both ways; a value that contradicts is ruled out, and cells both trials agree on are set. Probing repeats until a full pass moves nothing.
- **Search** — depth-first search that branches on the most constrained line: its placements are enumerated when there are few of them (each placement sets the whole line), otherwise it branches on one cell of that line.
- **Deterministic budgets** — every budget is counted in work (line solves and search nodes), never in wall-clock time, so two runs on the same set write the same bytes. A puzzle that exhausts its budget is answered with its line-solved partial grid, which is always a well-formed answer.

## Practice result

On the kit's practice set: **600,000 / 1,000,000** — solves 6 of 10 puzzles (all of the 15–50 side ones) in ~3.5 s total, against the house baseline's 200,000. The four 60–70 puzzles are answered with their line-solved partial grids.

## Run it

```sh
node main.ts   # reads /input/<id>/puzzle.txt, writes /output/<id>/solution.txt
```

Node 22, standard library only, no dependencies. `main.ts` is plain TypeScript with erasable syntax only, so Node runs it directly.
