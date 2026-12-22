// Page code for /contest. Rounds are generated in contest-engine.js; verdicts
// come from the public Codeforces API. Everything is kept in this browser.
(function () {
  "use strict";
  var root = document.getElementById("pc-root");
  if (!root) return;

  var E = window.ContestEngine;
  var HANDLE = root.dataset.handle, REPO = root.dataset.repo;
  var KEY = "practice-contest-v1", POLL = 20000;
  var KINDS = [["div2", "Div. 2"], ["edu", "Educational"], ["div3", "Div. 3"], ["div4", "Div. 4"], ["global", "Div. 1 + 2"], ["div1", "Div. 1"]];
  var NAME = {};
  KINDS.forEach(function (k) { NAME[k[0]] = k[1]; });

  var model, subs = [], coded = [], timer = null, poller = null, notice = "";
  var state = { kind: "div2", minYear: 2020, seen: true, active: null, history: [] };
  try { Object.assign(state, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { notice = "This browser would not save the contest, so keep this tab open."; }
  }

  // --- helpers ---
  function h(tag, attrs) {
    var el = document.createElement(tag), a = attrs || {};
    Object.keys(a).forEach(function (k) {
      if (k === "on") Object.keys(a.on).forEach(function (e) { el.addEventListener(e, a.on[e]); });
      else if (a[k] !== null && a[k] !== undefined && a[k] !== false) el.setAttribute(k, a[k] === true ? "" : a[k]);
    });
    [].slice.call(arguments, 2).flat(3).forEach(function (c) {
      if (c !== null && c !== undefined && c !== false) el.append(c);
    });
    return el;
  }
  function now() { return Date.now() / 1000; }
  function clock(s) {
    s = Math.max(0, Math.floor(s));
    return [s / 3600, s / 60 % 60, s % 60].map(function (n) { return String(Math.floor(n)).padStart(2, "0"); }).join(":");
  }
  function hm(s) { return Math.floor(s / 3600) + ":" + String(Math.floor(s / 60) % 60).padStart(2, "0"); }
  function problem(slot) { return model.problems[model.byKey[slot.problem]]; }
  function link(p) { return "https://codeforces.com/problemset/problem/" + p[0] + "/" + p[1]; }
  function endOf(c) { return c.end || c.start + c.minutes * 60; }

  // --- data ---
  function getSubs(count) {
    return fetch("https://codeforces.com/api/user.status?handle=" + encodeURIComponent(HANDLE) + (count ? "&from=1&count=" + count : ""))
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.status !== "OK") throw new Error(j.comment || "Codeforces error");
        var by = {};
        subs.concat(j.result).forEach(function (s) { by[s.id] = s; });
        subs = Object.keys(by).map(function (k) { return by[k]; });
      });
  }
  // Problems with code in the solutions repo but maybe no submission. Optional.
  function getCoded() {
    return fetch("https://api.github.com/repos/" + REPO + "/contents/solutions")
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (files) {
        coded = files.map(function (f) { return (/^(\d+[A-Z]\d?)\b/i.exec(f.name) || [])[1]; })
          .filter(Boolean).map(function (k) { return k.toUpperCase(); });
        try { localStorage.setItem(KEY + "-coded", JSON.stringify(coded)); } catch (e) {}
      })
      .catch(function () {
        try { coded = JSON.parse(localStorage.getItem(KEY + "-coded") || "[]"); } catch (e) {}
      });
  }
  function blocked() {
    var used = [];
    state.history.forEach(function (c) { c.slots.forEach(function (s) { used.push(s.problem); }); });
    return E.blockedSet(model, subs, coded.concat(used), state.seen);
  }

  // --- setup ---
  function setup() {
    var out = blocked();
    var open = model.problems.filter(function (p, i) { return !out.has(i) && p[5] >= state.minYear; }).length;
    var years = [2011, 2016, 2018, 2020, 2022, 2023, 2024];
    return [
      h("div", { class: "pc-kinds", role: "radiogroup", "aria-label": "Type of round" }, KINDS.map(function (k) {
        return h("label", { class: "pc-kind" },
          h("input", { type: "radio", name: "pc-kind", value: k[0], checked: state.kind === k[0], on: { change: function () { state.kind = k[0]; save(); render(); } } }),
          h("span", {}, k[1]));
      })),
      h("div", { class: "pc-options" },
        h("label", {}, "Problems from ",
          h("select", { on: { change: function (e) { state.minYear = +e.target.value; save(); render(); } } }, years.map(function (y) {
            return h("option", { value: y, selected: y === state.minYear }, y === 2011 ? "any year" : y + " on");
          }))),
        h("label", {},
          h("input", { type: "checkbox", checked: state.seen, on: { change: function (e) { state.seen = e.target.checked; save(); render(); } } }),
          " Also skip problems I tried or met in a contest")),
      h("p", { class: "pc-actions" },
        h("button", { type: "button", class: "pc-btn", on: { click: create } }, "Make a contest"),
        h("span", { class: "pc-note" }, open.toLocaleString("en") + " unseen problems to draw from")),
      shape(state.kind),
      history()
    ];
  }

  function create() {
    var c = E.generate(model, { kind: state.kind, minYear: state.minYear, blocked: blocked() });
    if (!c) { notice = "Not enough unseen problems for this type. Allow older problems and try again."; render(); return; }
    notice = "";
    c.number = state.history.reduce(function (a, x) { return Math.max(a, x.number); }, 0) + 1;
    c.start = null;
    state.active = c;
    save();
    render();
  }

  // What rounds of this type look like, straight from the model.
  function shape(kind) {
    var rows = {}, ts = model.templates.filter(function (t) { return t.kind === kind; });
    ts.forEach(function (t) {
      // Easy/hard versions are shown by their hardest part.
      var last = {};
      t.slots.forEach(function (s) { last[s[0][0]] = s; });
      Object.keys(last).forEach(function (l) { (rows[l] = rows[l] || []).push(last[l]); });
    });
    function q(a, f) { return a[Math.min(a.length - 1, Math.floor(a.length * f))]; }
    var LO = 800, HI = 3500;
    function x(r) { return (100 * (r - LO) / (HI - LO)).toFixed(1) + "%"; }
    var body = Object.keys(rows).sort().filter(function (l) { return rows[l].length >= ts.length * 0.15; }).map(function (l) {
      var r = rows[l].map(function (s) { return model.problems[s[1]][3]; }).sort(function (a, b) { return a - b; });
      var rate = rows[l].map(function (s) { return s[3]; }).sort(function (a, b) { return a - b; });
      var a = q(r, 0.1), m = q(r, 0.5), b = q(r, 0.9), sr = q(rate, 0.5) * 100;
      return h("tr", {},
        h("th", { scope: "row" }, l),
        h("td", { class: "pc-num" }, m),
        h("td", { class: "pc-num" }, a === b ? String(a) : a + " to " + b),
        h("td", { class: "pc-strip", "aria-hidden": "true" }, h("span", { class: "pc-bar" },
          h("i", { style: "left:" + x(a) + ";right:calc(100% - " + x(b) + ")" }), h("b", { style: "left:" + x(m) }))),
        h("td", { class: "pc-num" }, sr >= 10 ? Math.round(sr) + "%" : sr >= 0.1 ? sr.toFixed(1) + "%" : "<0.1%"));
    });
    return h("section", {},
      h("h2", {}, "What a " + NAME[kind] + " round looks like"),
      h("div", { class: "pc-scroll" }, h("table", { class: "pc-table" },
        h("thead", {}, h("tr", {}, ["Slot", "Median rating", "Usual range", "", "Solved by"].map(function (t) { return h("th", { scope: "col" }, t); }))),
        h("tbody", {}, body))),
      h("p", { class: "pc-note" }, "From " + ts.length + " rated rounds since 2023. The range covers the middle 80% of rounds, and split problems count at their hardest version. Model built " + model.built + "."));
  }

  function history() {
    if (!state.history.length) return null;
    return h("section", {}, h("h2", {}, "Past contests"),
      state.history.slice().reverse().map(function (c) {
        return h("details", { class: "pc-past" },
          h("summary", {}, title(c), h("span", { class: "pc-note" }, " " + new Date(c.start * 1000).toLocaleDateString() + ", " + summary(c))),
          table(c, true));
      }));
  }
  function title(c) { return "Practice Round " + c.number + " (" + NAME[c.kind] + ")"; }
  function summary(c) {
    var t = E.score(model, c, subs), perf = estimate(c, t);
    return t.solved + "/" + c.slots.length + " solved, " + (c.rate ? t.points + " points" : "penalty " + t.penalty) + (perf ? ", played like about " + perf : "");
  }
  function estimate(c, t) {
    return E.performance(c.slots.map(function (s) { return problem(s)[3]; }), t.rows.map(function (r) { return r.at !== null; }));
  }

  // --- the problem table; reveal adds what stays hidden during a round ---
  function table(c, reveal) {
    var t = E.score(model, c, subs), solvedEver = {};
    if (reveal) subs.forEach(function (s) { if (s.verdict === "OK") solvedEver[model.byKey[s.problem.contestId + s.problem.index]] = true; });
    var heads = ["#", "Problem"].concat(c.rate ? ["Points"] : [], ["Result"], reveal ? ["Rating"] : []);
    return h("div", { class: "pc-scroll" }, h("table", { class: "pc-table" },
      h("thead", {}, h("tr", {}, heads.map(function (x) { return h("th", { scope: "col" }, x); }))),
      h("tbody", {}, t.rows.map(function (r) {
        var p = problem(r.slot), cls = "", text = "";
        if (r.at !== null) { cls = "pc-ok"; text = (c.rate ? r.points : "+" + (r.wrong || "")) + " at " + hm(r.at); }
        else if (r.pending) text = "Judging";
        else if (r.wrong) { cls = "pc-bad"; text = "-" + r.wrong; }
        if (reveal && r.at === null && solvedEver[model.byKey[r.slot.problem]]) { cls = "pc-later"; text += (text ? ", " : "") + "solved later"; }
        return h("tr", { class: r.at !== null ? "pc-solved" : null },
          h("th", { scope: "row" }, r.slot.index),
          h("td", {}, h("a", { href: link(p), target: "_blank", rel: "noopener" }, p[2]),
            reveal && h("div", { class: "pc-note" }, p[4].map(function (i) { return model.tags[i]; }).join(", "))),
          c.rate && h("td", { class: "pc-num" }, r.slot.points),
          h("td", { class: cls }, text),
          reveal && h("td", { class: "pc-num" }, p[3]));
      }))));
  }

  // --- before, during and after ---
  function lobby(c) {
    return [
      h("h2", {}, title(c)),
      h("p", {}, c.slots.length + " problems, " + hm(c.minutes * 60) + " hours, " +
        (c.rate ? "scored by points that fall over time." : "scored by solves, then penalty time (10 minutes per wrong attempt).")),
      h("p", { class: "pc-note" }, "The problems appear when you start. Submit on Codeforces as usual and verdicts show up here. Codeforces lists tags beside a problem, so turn those off in its settings first if you don't want hints."),
      h("p", { class: "pc-actions" },
        h("button", { type: "button", class: "pc-btn", on: { click: function () { c.start = Math.floor(now()); save(); render(); } } }, "Start"),
        h("button", { type: "button", class: "pc-btn pc-plain", on: { click: function () { state.active = null; save(); render(); } } }, "Discard"))
    ];
  }

  function live(c) {
    var time = h("strong", { class: "pc-clock", role: "timer" }, clock(endOf(c) - now()));
    var total = E.score(model, c, subs);
    clearInterval(timer);
    timer = setInterval(function () {
      time.textContent = clock(endOf(c) - now());
      if (now() >= endOf(c)) finish(c);
    }, 500);
    return [
      h("div", { class: "pc-head" }, h("h2", {}, title(c)), time),
      table(c, false),
      h("p", { class: "pc-actions" },
        h("strong", {}, c.rate ? total.points + " points" : total.solved + " solved, penalty " + total.penalty),
        h("button", { type: "button", class: "pc-btn pc-plain", on: { click: poll } }, "Check verdicts"),
        h("button", { type: "button", class: "pc-btn pc-plain", on: { click: function () {
          if (confirm("End this contest now?")) { c.end = Math.floor(now()); finish(c); }
        } } }, "End contest"))
    ];
  }

  function finish(c) {
    clearInterval(timer);
    c.end = endOf(c);
    state.history.push(c);
    state.active = null;
    save();
    render();
    var first = root.querySelector("details.pc-past");
    if (first) { first.open = true; first.scrollIntoView({ block: "center" }); }
    // A verdict may still be on its way.
    setTimeout(poll, 3000);
  }

  function poll() {
    return getSubs(60).then(function () { notice = ""; }, function () { notice = "Codeforces did not answer. Your submissions still count; this will retry."; }).then(function () {
      var openPast = root.querySelector("details.pc-past[open]");
      render();
      if (openPast && !state.active) { var d = root.querySelector("details.pc-past"); if (d) d.open = true; }
    });
  }

  function render() {
    clearInterval(timer);
    clearInterval(poller);
    var c = state.active, view;
    if (c && c.start && now() >= endOf(c)) { finish(c); return; }
    if (c && c.start) {
      view = live(c);
      poller = setInterval(function () { if (!document.hidden) poll(); }, POLL);
    } else view = c ? lobby(c) : setup();
    root.replaceChildren.apply(root, [notice && h("p", { class: "pc-alert", role: "status" }, notice)].concat(view).filter(Boolean));
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && state.active && state.active.start) poll();
  });

  Promise.all([
    fetch(root.dataset.model).then(function (r) { if (!r.ok) throw new Error("model"); return r.json(); }).then(function (m) { model = E.prepare(m); }),
    getSubs().catch(function () { throw new Error("cf"); }),
    getCoded()
  ]).then(function () {
    // Forget anything that refers to problems a rebuilt model no longer has.
    var ok = function (c) { return c.slots.every(function (s) { return model.byKey[s.problem] !== undefined; }); };
    if (state.active && !ok(state.active)) state.active = null;
    state.history = state.history.filter(ok);
    render();
  }).catch(function (e) {
    root.replaceChildren(h("p", { class: "pc-alert" }, e.message === "cf"
      ? "Codeforces did not answer, so your solved problems could not be read. Reload in a minute."
      : "This page could not load. Reload to try again."));
  });
})();
