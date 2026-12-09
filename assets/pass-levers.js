/* How a failing deal can pass. For each failing gate, each lever is moved on its own, everything else held, until the
   gate stops failing. Every step is a full run of the caller's model (the approved engine), so nothing is estimated.
   Pure: the caller passes run(lever, value) -> the 14 gates, or null when the model cannot run. */
(function (root) {
  'use strict';

  const SAMPLES = 12;
  const REFINE = 12;

  // run(changes) takes [[lever, value], ...]. A fixed first move can be held while a second lever is solved.
  function makeRunner(run, fixed) {
    const cache = {};
    const pre = fixed ? [fixed] : [];
    const tag = fixed ? fixed[0].key + '=' + fixed[1] + '|' : '';
    return function (lever, value) {
      const k = tag + lever.key + ':' + (Math.round(value * 1e6) / 1e6);
      if (!(k in cache)) cache[k] = run(pre.concat([[lever, value]])) || null;
      return cache[k];
    };
  }
  function failing(gates) { return (gates || []).filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n; }); }

  // Nearest value from lever.cur, towards bound, at which test(gates) holds. Null if none in range.
  function nearestOneWay(runAt, lever, bound, test) {
    if (bound == null || Math.abs(bound - lever.cur) < 1e-12) return null;
    const pts = [];
    if (lever.discrete) {
      const dir = bound > lever.cur ? 1 : -1;
      for (let v = lever.cur + dir * lever.step; dir > 0 ? v <= bound + 1e-9 : v >= bound - 1e-9; v += dir * lever.step) pts.push(v);
    } else {
      for (let i = 1; i <= SAMPLES; i++) pts.push(lever.cur + (bound - lever.cur) * i / SAMPLES);
    }
    let prev = lever.cur;
    for (let i = 0; i < pts.length; i++) {
      const g = runAt(lever, pts[i]);
      if (g && test(g)) {
        if (lever.discrete) return pts[i];
        let ok = pts[i], bad = prev;
        for (let j = 0; j < REFINE && Math.abs(ok - bad) > (lever.tol || 0); j++) {
          const mid = (ok + bad) / 2;
          const gm = runAt(lever, mid);
          if (gm && test(gm)) ok = mid; else bad = mid;
        }
        return lever.round ? lever.round(ok, ok > lever.cur ? 1 : -1) : ok;
      }
      prev = pts[i];
    }
    return null;
  }
  function nearest(runAt, lever, test) {
    const cands = [];
    if (lever.dir !== 'up') { const v = nearestOneWay(runAt, lever, lever.lo, test); if (v != null) cands.push(v); }
    if (lever.dir !== 'down') { const v = nearestOneWay(runAt, lever, lever.hi, test); if (v != null) cands.push(v); }
    if (!cands.length) return null;
    return cands.sort(function (a, b) { return Math.abs(a - lever.cur) - Math.abs(b - lever.cur); })[0];
  }
  function sizeOf(lever, v) {
    if (lever.scale) return Math.abs(v - lever.cur) / lever.scale;
    return lever.cur ? Math.abs(v - lever.cur) / Math.abs(lever.cur) : Math.abs(v - lever.cur);
  }
  function answer(runAt, lever, v, before) {
    const g = runAt(lever, v);
    const now = failing(g);
    return {key: lever.key, label: lever.label, from: lever.cur, value: v, text: lever.say(v, lever.cur), size: sizeOf(lever, v),
      breaks: now.filter(function (n) { return before.indexOf(n) < 0; }), stillFailing: now, clearsAll: now.length === 0};
  }

  // base: the 14 gates now. levers: [{key, label, cur, lo, hi, dir, step, discrete, tol, scale, round, say}].
  function solve(base, levers, run) {
    const runAt = makeRunner(run);
    const before = failing(base);
    const gates = before.map(function (n) {
      const g = base[n - 1];
      const test = function (gs) { return gs[n - 1] && gs[n - 1].status !== 'fail'; };
      const options = levers.map(function (lv) {
        const v = nearest(runAt, lv, test);
        return v == null ? null : answer(runAt, lv, v, before);
      }).filter(Boolean).sort(function (a, b) { return (a.breaks.length ? 1 : 0) - (b.breaks.length ? 1 : 0) || a.size - b.size; });
      const none = levers.filter(function (lv) { return !options.some(function (o) { return o.key === lv.key; }); }).map(function (lv) { return lv.label; });
      return {n: n, name: g.name, value: g.valueText, threshold: g.thresholdText, options: options, noLever: none};
    });
    const clear = function (gs) { return failing(gs).length === 0; };
    const all = levers.map(function (lv) {
      const v = nearest(runAt, lv, clear);
      return v == null ? null : answer(runAt, lv, v, before);
    }).filter(Boolean).sort(function (a, b) { return a.size - b.size; });
    // No single move clears everything: take the gate with the fewest ways out, make its smallest move first, then
    // solve each other lever for the rest. Two moves, both shown.
    let pairs = [];
    if (!all.length && gates.length) {
      const hard = gates.filter(function (g) { return g.options.length; }).sort(function (a, b) { return a.options.length - b.options.length; })[0];
      (hard ? hard.options.slice(0, 2) : []).forEach(function (first) {
        const lvA = levers.find(function (lv) { return lv.key === first.key; });
        const runB = makeRunner(run, [lvA, first.value]);
        levers.forEach(function (lvB) {
          if (lvB.key === lvA.key) return;
          const v = nearest(runB, lvB, clear);
          if (v != null) pairs.push({first: first, second: answer(runB, lvB, v, before), size: first.size + sizeOf(lvB, v)});
        });
      });
      pairs = pairs.sort(function (a, b) { return a.size - b.size; }).slice(0, 4);
    }
    return {failing: before, gates: gates, all: all, pairs: pairs};
  }

  function money(v) { return '£' + Math.round(v).toLocaleString('en-GB'); }
  function pctPts(v, dp) { return v.toFixed(dp == null ? 2 : dp) + '%'; }
  // A change, in words: "£142,000 or below (5% lower)".
  function change(v, cur, unit) {
    if (!cur) return '';
    const d = (v - cur) / Math.abs(cur);
    return ' (' + Math.abs(Math.round(d * 100)) + '% ' + (d < 0 ? 'lower' : 'higher') + ')';
  }

  root.PassLevers = Object.freeze({solve: solve, failing: failing, money: money, pctPts: pctPts, change: change});
})(typeof globalThis !== 'undefined' ? globalThis : this);
