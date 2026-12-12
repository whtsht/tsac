// Compares the AWFY benchmarks compiled by the base revision and by the working tree.
//
// The base revision (the merge base of HEAD and origin/main unless --base names one) is checked out in a
// git worktree; each side compiles benchmarks/awfy/harness.ts with its own compiler. benchmarks/awfy must
// be the same on both sides, so that both run the same programs.
//
// Run-to-run noise is not assumed to be small. Each round runs every benchmark once on each side, the
// benchmarks in a shuffled order and the two sides of a benchmark back to back in a random order, so that
// a slow period of the machine hits both sides of a pair. A sample is the time of all iterations of one
// process, as the harness measures it. For a benchmark, the estimate is the median over rounds of
// ln(head / base) of each pair. For all benchmarks, it is the median over rounds of the mean of ln(head /
// base) over the benchmarks of the round, that is of the geometric mean of the ratios. The confidence
// intervals are those of a median by the sign test, which assumes nothing about the distribution of the
// noise: 99% for a benchmark, since there are fourteen of them, and 95% for the geometric mean. A verdict
// is "faster" or "slower" only when the whole interval is on one side of 1; otherwise it is "same".
// The harness checks the result of every benchmark; a failed check or a missing time is an error.
//
// usage: deno run -A benchmarks/bench.ts [--base <rev>] [--rounds <n>] [--iterations <n>] [--json <path>]

import { checkoutBase, resolveBase, root, run } from "../tests/common.ts";

// The inner iterations of rebench.conf of are-we-fast-yet (commit 44ee62e2)
const BENCHMARKS: [string, number][] = [
  ["DeltaBlue", 12000],
  ["Richards", 100],
  ["Json", 100],
  ["CD", 250],
  ["Havlak", 1500],
  ["Bounce", 1500],
  ["List", 1500],
  ["Mandelbrot", 500],
  ["NBody", 250000],
  ["Permute", 1000],
  ["Queens", 1000],
  ["Sieve", 3000],
  ["Storage", 1000],
  ["Towers", 600],
];

const outDir = root + "out/bench/";

function option(name: string, fallback: string | undefined): string | undefined {
  const i = Deno.args.indexOf(name);
  return i < 0 ? fallback : Deno.args[i + 1];
}

// mulberry32: a seeded generator, so that the order of the runs is reproducible
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

function median(xs: number[]): number {
  const s = xs.slice().sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m] as number : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

// The confidence interval of the median of xs by the sign test: [x(k), x(n+1-k)] for the largest k with
// 2 P(B < k) <= 1 - level, where B ~ Binomial(n, 1/2). Infinite when n is too small for the level.
function medianInterval(xs: number[], level: number): [number, number] {
  const s = xs.slice().sort((x, y) => x - y);
  const n = s.length;
  let k = 0;
  let below = 0; // P(B < k + 1)
  let term = Math.pow(0.5, n); // P(B = k)
  while (k < n && 2 * (below + term) <= 1 - level) {
    below += term;
    term = term * (n - k) / (k + 1);
    k += 1;
  }
  return k === 0 ? [-Infinity, Infinity] : [s[k - 1] as number, s[n - k] as number];
}

async function build(srcRoot: string, exe: string): Promise<void> {
  const r = await run("deno", ["run", "-A", "src/main.ts", "benchmarks/awfy/harness.ts", "-o", exe], srcRoot);
  if (r.code !== 0) throw new Error("compiling the benchmarks in " + srcRoot + " failed:\n" + r.stderr);
}

// Runs one process and returns the sum of its iteration times in microseconds
async function sample(exe: string, name: string, iterations: number, inner: number): Promise<number> {
  const r = await run(exe, [name, String(iterations), String(inner)]);
  const times = [...r.stdout.matchAll(/: iterations=1 runtime: (\d+)us/g)].map((m) => Number(m[1]));
  if (r.code !== 0 || times.length !== iterations) {
    throw new Error(name + " failed (exit " + r.code + "):\n" + r.stdout + r.stderr);
  }
  return times.reduce((x, y) => x + y, 0);
}

type Verdict = "faster" | "slower" | "same";

function verdict(lo: number, hi: number): Verdict {
  return hi < 0 ? "faster" : lo > 0 ? "slower" : "same";
}

function percent(logRatio: number): string {
  const p = (Math.exp(logRatio) - 1) * 100;
  return (p >= 0 ? "+" : "") + p.toFixed(1) + "%";
}

async function main(): Promise<void> {
  const rounds = Number(option("--rounds", "20"));
  const iterations = Number(option("--iterations", "2"));
  const commit = await resolveBase(option("--base", undefined));
  const same = await run("git", ["diff", "--quiet", commit, "--", "benchmarks/awfy"]);
  if (same.code !== 0) {
    throw new Error("benchmarks/awfy differs from " + commit + "; the sides would not run the same programs");
  }

  Deno.mkdirSync(outDir, { recursive: true });
  const exes = { base: outDir + "awfy.base", head: outDir + "awfy.head" };
  await Promise.all([build(await checkoutBase(commit), exes.base), build(root, exes.head)]);

  const rnd = random(1);
  const times: Record<string, { base: number[]; head: number[] }> = {};
  for (const [name] of BENCHMARKS) times[name] = { base: [], head: [] };
  for (let r = 0; r < rounds; r++) {
    for (const [name, inner] of shuffle(BENCHMARKS, rnd)) {
      const t = times[name] as { base: number[]; head: number[] };
      const sides: ("base" | "head")[] = rnd() < 0.5 ? ["base", "head"] : ["head", "base"];
      for (const side of sides) t[side].push(await sample(exes[side], name, iterations, inner));
    }
    console.error("round " + (r + 1) + " of " + rounds);
  }

  // logs[b][r] = ln(head / base) of benchmark b in round r
  const logs = BENCHMARKS.map(([name]) => {
    const t = times[name] as { base: number[]; head: number[] };
    return t.base.map((b, r) => Math.log((t.head[r] as number) / b));
  });
  const rows = BENCHMARKS.map(([name], b) => {
    const t = times[name] as { base: number[]; head: number[] };
    const ls = logs[b] as number[];
    const est = median(ls);
    const [lo, hi] = medianInterval(ls, 0.99);
    return {
      name,
      baseMs: median(t.base) / 1000,
      headMs: median(t.head) / 1000,
      ratio: Math.exp(est),
      ci: [Math.exp(lo), Math.exp(hi)],
      verdict: verdict(lo, hi),
      text: "| " + name + " | " + (median(t.base) / 1000).toFixed(1) + " | " +
        (median(t.head) / 1000).toFixed(1) +
        " | " + percent(est) + " | " + percent(lo) + " … " + percent(hi) + " | " + verdict(lo, hi) + " |",
    };
  });
  const perRound = Array.from(
    { length: rounds },
    (_, r) => logs.reduce((x, ls) => x + (ls[r] as number), 0) / logs.length,
  );
  const est = median(perRound);
  const [lo, hi] = medianInterval(perRound, 0.95);

  console.log("base " + commit.slice(0, 12) + ", " + rounds + " rounds of " + iterations + " iterations\n");
  console.log("| benchmark | base ms | head ms | change | 99% CI | verdict |");
  console.log("|---|---:|---:|---:|---|---|");
  for (const r of rows) console.log(r.text);
  console.log(
    "\ngeometric mean: " + percent(est) + " (95% CI " + percent(lo) + " … " + percent(hi) + "), " +
      verdict(lo, hi),
  );
  const json = option("--json", outDir + "result.json") as string;
  Deno.writeTextFileSync(
    json,
    JSON.stringify(
      {
        base: commit,
        rounds,
        iterations,
        geomean: { ratio: Math.exp(est), ci: [Math.exp(lo), Math.exp(hi)], verdict: verdict(lo, hi) },
        benchmarks: rows.map(({ text: _, ...r }) => ({ ...r, samples: times[r.name] })),
      },
      null,
      2,
    ) + "\n",
  );
}

await main();
