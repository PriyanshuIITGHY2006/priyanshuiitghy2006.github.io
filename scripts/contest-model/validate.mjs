// Compares generated rounds with the real ones they imitate:
//   node scripts/contest-model/validate.mjs [rounds per type] [min year]
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const E = createRequire(import.meta.url)("../../static/js/contest-engine.js");
const model = E.prepare(JSON.parse(readFileSync(new URL("../../static/contest/model.json", import.meta.url))));
const N = +process.argv[2] || 400, minYear = +process.argv[3] || 2020;
let seed = 7;
const rng = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));
const P = model.problems;

// For a list of rounds (each a list of [index, problem number]).
function describe(rounds) {
  const slot = {}, tags = {}, pairs = [];
  for (const r of rounds) {
    for (const [i, p] of r) {
      (slot[i[0]] ??= []).push(P[p][3]);
      for (const t of P[p][4]) tags[t] = (tags[t] || 0) + 1 / rounds.length;
    }
    r.forEach(([i, a], x) => r.slice(x + 1).forEach(([j, b]) => { if (i[0] !== j[0]) pairs.push(E.overlap(P[a][4], P[b][4])); }));
  }
  return { slot, tags, overlap: mean(pairs), size: mean(rounds.map((r) => r.length)) };
}

let bad = 0;
for (const kind of ["div2", "edu", "div3", "div4", "global", "div1"]) {
  const templates = model.templates.filter((t) => t.kind === kind);
  if (!templates.length) continue;
  const made = [];
  for (let i = 0; i < N; i++) {
    const c = E.generate(model, { kind, minYear, blocked: new Set(), rng });
    if (!c) { bad++; continue; }
    const ids = c.slots.map((s) => model.byKey[s.problem]);
    const t = model.templates.find((x) => x.id === c.template);
    if (new Set(ids).size !== ids.length || ids.some((p) => p === undefined || P[p][5] < minYear) || ids.length !== t.slots.length) bad++;
    made.push(c.slots.map((s, k) => [s.index, ids[k]]));
  }
  const a = describe(templates.map((t) => t.slots.map((s) => [s[0], s[1]]))), b = describe(made);
  console.log(`\n${kind}: ${templates.length} real, ${made.length} generated. Problems ${a.size.toFixed(2)} vs ${b.size.toFixed(2)}; tag overlap within a round ${a.overlap.toFixed(3)} vs ${b.overlap.toFixed(3)}`);
  console.log("  slot  rating mean (sd)  real | generated");
  for (const l of Object.keys(a.slot).sort()) if (a.slot[l].length >= 5)
    console.log(`  ${l}     ${mean(a.slot[l]).toFixed(0)} (${sd(a.slot[l]).toFixed(0)}) | ${mean(b.slot[l] || [0]).toFixed(0)} (${sd(b.slot[l] || [0]).toFixed(0)})`);
  const top = Object.keys(a.tags).sort((x, y) => a.tags[y] - a.tags[x]).slice(0, 12);
  console.log("  tags per round: " + top.map((t) => `${model.tags[t]} ${a.tags[t].toFixed(2)}|${(b.tags[t] || 0).toFixed(2)}`).join(", "));
}
console.log(bad ? `\n${bad} BROKEN ROUNDS` : "\nEvery generated round is complete, has no repeats and keeps its template's layout.");
process.exit(bad ? 1 : 0);
