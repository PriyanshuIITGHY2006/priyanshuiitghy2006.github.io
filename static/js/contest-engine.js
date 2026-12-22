// The contest generator behind /contest, free of any page code so that
// scripts/contest-model/validate.mjs can test it against real rounds.
//
// A generated round copies the shape of a real one: a rated round from the
// model is drawn at random and each of its slots is refilled with an unseen
// problem of about the same rating that held about the same position in the
// same sort of round. Points, duration and scoring come from the real round.
(function (root) {
  "use strict";
  var CODE = { div1: "1", div2: "2", div3: "3", div4: "4", edu: "E", global: "G" };

  function letter(index) { return index.charCodeAt(0) - 65; }

  // Adds the lookups the generator needs to a freshly loaded model.
  function prepare(model) {
    model.byKey = {};
    model.groups = {};
    model.problems.forEach(function (p, i) {
      p.uses = p[6].map(function (u) {
        var x = u.split("/");
        model.byKey[x[0] + x[1]] = i;
        return { contest: +x[0], index: x[1], kind: x[2] };
      });
      // Easy/hard versions (D1, D2, ...) are only ever used together.
      if (/\d/.test(p[1])) {
        var g = p[0] + p[1][0];
        (model.groups[g] = model.groups[g] || []).push(i);
      }
    });
    model.singles = [];
    model.problems.forEach(function (p, i) { if (!/\d/.test(p[1])) model.singles.push([i]); });
    model.splits = Object.keys(model.groups).map(function (g) {
      return model.groups[g].sort(function (a, b) { return model.problems[a][1] < model.problems[b][1] ? -1 : 1; });
    }).filter(function (g) {
      // Drops groups with a version missing from the pool.
      return g.length > 1 && g.every(function (i, k) { return +model.problems[i][1].slice(1) === k + 1; });
    });
    return model;
  }

  // How well a problem's original position suits a slot.
  function roleWeight(p, code, pos) {
    var best = 0.06;
    p.uses.forEach(function (u) {
      if (u.kind !== code) return;
      var d = Math.abs(letter(u.index) - pos);
      best = Math.max(best, d === 0 ? 1 : d === 1 ? 0.4 : 0.1);
    });
    return best;
  }

  function overlap(a, b) {
    if (!a.length || !b.length) return 0;
    var n = a.filter(function (t) { return b.indexOf(t) >= 0; }).length;
    return n / (a.length + b.length - n);
  }

  function pick(items, weights, rng) {
    var sum = weights.reduce(function (a, b) { return a + b; }, 0), r = rng() * sum;
    for (var i = 0; i < items.length; i++) if ((r -= weights[i]) < 0) return items[i];
    return items[items.length - 1];
  }

  // Splits a template's slots into runs: [["A"], ["B"], ["C1", "C2"], ...].
  function slotGroups(t) {
    var out = [];
    t.slots.forEach(function (s) {
      var last = out[out.length - 1];
      if (last && last[0][0][0] === s[0][0]) last.push(s); else out.push([s]);
    });
    return out;
  }

  // opts: kind, minYear, blocked (Set of problem numbers), rng.
  // Returns null when there are not enough unseen problems.
  function generate(model, opts) {
    var rng = opts.rng || Math.random, P = model.problems;
    var templates = model.templates.filter(function (t) { return t.kind === opts.kind; });
    function open(g) {
      return g.every(function (i) { return !opts.blocked.has(i) && P[i][5] >= opts.minYear; });
    }
    var singles = model.singles.filter(open), splits = model.splits.filter(open);
    for (var attempt = 0; attempt < 30 && templates.length; attempt++) {
      var t = templates[Math.floor(rng() * templates.length)];
      var made = fill(model, t, singles, splits, rng);
      if (made) return made;
    }
    return null;
  }

  function fill(model, t, singles, splits, rng) {
    var P = model.problems, code = CODE[t.kind], chosen = [], usedContests = {}, slots = [];
    var groups = slotGroups(t);
    for (var g = 0; g < groups.length; g++) {
      var want = groups[g], pos = letter(want[0][0]), cands = [], weights = [];
      (want.length > 1 ? splits : singles).forEach(function (c) {
        if (c.length !== want.length || usedContests[P[c[0]][0]]) return;
        var w = 1;
        for (var k = 0; k < c.length; k++) {
          var d = Math.abs(P[c[k]][3] - P[want[k][1]][3]);
          // Split problems are rarer, so they get more room.
          if (d > (want.length > 1 ? 300 : 200)) return;
          w *= Math.exp(-Math.pow(d / (want.length > 1 ? 130 : 70), 2));
        }
        w *= roleWeight(P[c[0]], code, pos);
        chosen.forEach(function (i) { if (overlap(P[i][4], P[c[0]][4]) >= 0.5) w *= 0.5; });
        cands.push(c); weights.push(w);
      });
      if (!cands.length) return null;
      var got = pick(cands, weights, rng);
      // Both rounds of a Div. 1 / Div. 2 pair count as used.
      got.forEach(function (i, k) {
        P[i].uses.forEach(function (u) { usedContests[u.contest] = true; });
        chosen.push(i);
        slots.push({ index: want[k][0], problem: P[i][0] + P[i][1], points: want[k][2] });
      });
    }
    return { kind: t.kind, template: t.id, minutes: t.min, rate: t.rate, slots: slots };
  }

  // Problems to leave out. subs is user.status; seen adds everything attempted
  // or met in a contest rather than only what was solved.
  function blockedSet(model, subs, extraKeys, seen) {
    var out = new Set(), met = {};
    function add(key) { if (model.byKey[key] !== undefined) out.add(model.byKey[key]); }
    subs.forEach(function (s) {
      if (s.verdict === "OK" || seen) add(s.problem.contestId + s.problem.index);
      if (seen && s.author.participantType !== "PRACTICE") met[s.problem.contestId] = true;
    });
    extraKeys.forEach(add);
    if (seen) model.problems.forEach(function (p, i) {
      if (p.uses.some(function (u) { return met[u.contest]; })) out.add(i);
    });
    return out;
  }

  // Applies Codeforces scoring to the submissions made during a round.
  function score(model, contest, subs) {
    var end = contest.end || contest.start + contest.minutes * 60;
    var rows = contest.slots.map(function (s) { return { slot: s, wrong: 0, at: null, pending: false, points: 0 }; });
    var num = {};
    contest.slots.forEach(function (s, i) { num[model.byKey[s.problem]] = i; });
    subs.slice().sort(function (a, b) { return a.creationTimeSeconds - b.creationTimeSeconds || a.id - b.id; }).forEach(function (s) {
      var n = num[model.byKey[s.problem.contestId + s.problem.index]];
      if (n === undefined || s.creationTimeSeconds < contest.start || s.creationTimeSeconds >= end) return;
      var r = rows[n];
      if (r.at !== null) return;
      if (!s.verdict || s.verdict === "TESTING") { r.pending = true; return; }
      if (s.verdict === "OK") {
        r.at = s.creationTimeSeconds - contest.start;
        r.pending = false;
      } else if (s.verdict !== "COMPILATION_ERROR" && s.verdict !== "SKIPPED" && s.passedTestCount > 0) {
        r.wrong++; // Failing on the first test is free on Codeforces.
      }
    });
    var total = { solved: 0, points: 0, penalty: 0, rows: rows };
    rows.forEach(function (r) {
      if (r.at === null) return;
      var m = Math.floor(r.at / 60), p = r.slot.points;
      total.solved++;
      if (contest.rate) {
        r.points = Math.max(Math.ceil(0.3 * p - 1e-9), p - Math.floor(p * m * contest.rate + 1e-6) - 50 * r.wrong);
        total.points += r.points;
      } else {
        total.penalty += m + 10 * r.wrong;
      }
    });
    return total;
  }

  // The rating whose expected number of solves on this set equals the actual
  // number, given that a problem rated d is solved half the time at rating d.
  function performance(ratings, solvedFlags) {
    var solved = solvedFlags.filter(Boolean).length;
    if (!solved || solved === ratings.length) return null;
    var lo = 0, hi = 4500;
    for (var i = 0; i < 40; i++) {
      var mid = (lo + hi) / 2;
      var e = ratings.reduce(function (a, d) { return a + 1 / (1 + Math.pow(10, (d - mid) / 400)); }, 0);
      if (e < solved) lo = mid; else hi = mid;
    }
    return Math.round(lo / 50) * 50; // Good to about 100 points against real standings.
  }

  var api = { prepare: prepare, generate: generate, blockedSet: blockedSet, score: score, performance: performance, letter: letter, overlap: overlap };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContestEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
