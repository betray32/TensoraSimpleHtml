/*
 * Tensora checks. Runs in Node (`node tests/run.cjs`) and in the browser (tests.html).
 * Each test receives (Core, DATA, I18N) and throws on failure.
 */
(function (root) {
  'use strict';

  function eq(actual, expected, label) {
    if (actual !== expected) throw new Error((label || 'value') + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
  function near(actual, expected, tol, label) {
    if (typeof actual !== 'number' || Math.abs(actual - expected) > tol)
      throw new Error((label || 'value') + ': expected ' + expected + ' ± ' + tol + ', got ' + actual);
  }
  function ok(cond, label) { if (!cond) throw new Error(label || 'assertion failed'); }
  function throwsKey(fn, key) {
    try { fn(); } catch (e) { eq(e.msg && e.msg.key, key, 'error key'); return; }
    throw new Error('expected error ' + key);
  }
  function bench(Core, DATA) { return new Core.Workbench(new Core.Catalog(DATA)); }

  var tests = [
    ['Default opens on Ernie Ball Super Slinky 9–42 in E standard at 25.5"', function (Core, DATA) {
      var w = bench(Core, DATA);
      eq(w.setId, 'ernieball-P02223', 'setId');
      eq(w.tuningId, '6-standard-0', 'tuning');
      eq(w.scale, 25.5, 'scale');
      eq(w.range(), '9–42', 'range');
      near(w.total(), 86.19535, 0.00001, 'total lbf');
      eq(Core.Workbench.convert(w.total(), 'kgf').toFixed(1), '39.1', 'total kgf');
      eq(w.estimates(), 0, 'estimates');
    }],
    ['Official Ernie Ball weights scale correctly and invalidate after edits', function (Core, DATA) {
      var w = bench(Core, DATA);
      near(w.rows[3].tension, 15.67367, 0.00001, 'D3');
      ok(w.rows[3].sourceUrl.indexOf('EB25_StringTensionGuide.pdf') >= 0, 'tension source');
      var base = w.rows[3].tension;
      w.rows[3].scale = 27; w.recalculate();
      near(w.rows[3].tension, base * Math.pow(27 / 25.5, 2), 1e-9, 'scale');
      w.rows[3].gauge = 0.026; w.recalculate();
      eq(w.rows[3].method(), 'method.estimate', 'changed gauge');
      w.rows[3].gauge = 0.024; w.rows[3].wound = false; w.recalculate();
      eq(w.rows[3].method(), 'method.estimate', 'changed construction');
    }],
    ['Elixir seven-string references use 27 inches', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.brand = 'Elixir'; w.count = 7; w.changeCount();
      w.setId = 'elixir-12007'; w.loadSet();
      w.rows.forEach(function (r) { r.scale = 27; }); w.recalculate();
      eq(w.estimates(), 0, 'references');
      near(w.rows[0].tension, 15, 1e-9, 'first');
      near(w.rows[6].tension, 14, 1e-9, 'last');
      near(w.total(), 110, 1e-9, 'total');
    }],
    ['Daddario product-page tables are used at 25.5 inches', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.brand = "D'Addario"; w.setId = 'daddario-NYXL1046'; w.loadSet();
      eq(w.estimates(), 0, 'NYXL1046');
      near(w.rows[3].tension, 18.3, 1e-9, 'D3');
      w.setId = 'daddario-XSE1046'; w.loadSet();
      eq(w.estimates(), 0, 'XSE1046');
      near(w.rows[5].tension, 16.8, 1e-9, 'E2');
      w.setId = 'daddario-EXL110'; w.loadSet();
      eq(w.estimates(), 0, 'EXL110');
      near(w.total(), 102.5, 1e-9, 'EXL110 total');
    }],
    ['Multiscale Daddario set stays estimated', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.brand = "D'Addario"; w.count = 7; w.changeCount();
      w.setId = 'daddario-NYXL09564SB'; w.loadSet();
      eq(w.estimates(), 7, 'no single reference scale');
    }],
    ['Ernie Ball partial references mix official and estimated strings', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.setId = 'ernieball-P02239'; w.loadSet();
      eq(w.estimates(), 3, 'RPS plain strings');
      near(w.rows[3].tension, 0.000108 * Math.pow(2 * 25.5 * 146.8323839587, 2) / 386.4, 1e-6, 'official wound weight');
    }],
    ['Elixir baritone uses the inferred 27 inch scale', function (Core, DATA) {
      var s = new Core.Catalog(DATA).find('elixir-12302');
      eq(s.referenceScaleIn, 27, 'scale');
      near(s.strings[0].referenceTensionLbf, 15, 1e-9, 'first string');
    }],
    ['7 strings: a D\'Addario 08–38 plus the .048 of an 11–48 set as the 7th', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.count = 7; w.changeCount();
      w.extendFromSix('daddario-EXL130', [{ setId: 'ernieball-P02220', number: 6 }]);
      eq(w.rows.map(function (r) { return r.gauge; }).join(' '), '0.008 0.01 0.015 0.021 0.03 0.038 0.048', 'gauges');
      eq(w.rows[6].note, 'B1', '7th note');
      eq(w.estimates(), 0, 'all referenced');
      var donor = new Core.Catalog(DATA).find('ernieball-P02220').strings[5];
      near(w.rows[6].tension, donor.referenceTensionLbf * Math.pow(Core.frequency('B1', 440) / Core.frequency(donor.note, 440), 2), 1e-9, '7th rescaled');
      eq(w.label.key + ' ' + w.label.args.join('|'), 'label.extended EXL130|P02220 .048', 'label');
    }],
    ['tuningFor recognises catalog tunings and rejects hand-edited ones', function (Core, DATA) {
      var w = bench(Core, DATA);
      eq(w.tuningFor(['E4', 'B3', 'G3', 'D3', 'A2', 'E2']).id, '6-standard-0', 'E standard');
      eq(w.tuningFor(['E4', 'B3', 'G3', 'D3', 'A2', 'C2']), null, 'custom');
    }],
    ['Multiscale layout is kept across loads and survives export/import', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.applyFan(25.5, 27);
      ok(w.multiscale, 'multiscale');
      near(w.rows[1].scale, 25.8, 1e-9, 'second string');
      w.setId = 'ernieball-P02220'; w.loadSet();
      near(w.rows[5].scale, 27, 1e-9, 'after loading a set');
      w.count = 7; w.changeCount();
      near(w.rows[1].scale, 25.75, 1e-9, '7 strings');
      w.extendFromSix('daddario-EXL130', [{ setId: 'ernieball-P02220', number: 6 }]);
      near(w.rows[6].scale, 27, 1e-9, 'extended build');
      var copy = bench(Core, DATA); copy.restore(JSON.parse(JSON.stringify(w.snapshot())));
      ok(copy.multiscale && copy.bassScale === 27, 'import keeps the layout');
      w.scale = 25.5; w.applyScale();
      ok(!w.multiscale && w.rows.every(function (r) { return r.scale === 25.5; }), 'back to one scale');
      eq(Core.Workbench.FAN_PRESETS.length, 4, 'presets');
    }],
    ['8 strings take two single strings', function (Core, DATA) {
      var w = bench(Core, DATA), cat = new Core.Catalog(DATA), seven = cat.allPlayable(7)[0];
      w.count = 8; w.changeCount();
      w.extendFromSix('ernieball-P02223', [{ setId: 'ernieball-P02220', number: 6 }, { setId: seven.id, number: 7 }]);
      eq(w.rows.length, 8, 'rows');
      near(w.rows[7].gauge, seven.strings[6].gaugeIn, 1e-12, '8th gauge');
      ok(w.isValid(), 'valid');
    }],
    ['Extended build rejects invalid choices and survives export/import', function (Core, DATA) {
      var w = bench(Core, DATA);
      var threw = function (fn) { try { fn(); return false; } catch (e) { return e instanceof Core.LabError; } };
      ok(threw(function () { w.extendFromSix('daddario-EXL130', []); }), 'six strings');
      w.count = 7; w.changeCount();
      ok(threw(function () { w.extendFromSix('daddario-EXL130', [{ setId: 'ernieball-P02220', number: 7 }]); }), 'no 7th in a 6-string set');
      w.extendFromSix('daddario-EXL130', [{ setId: 'ernieball-P02220', number: 6 }]);
      var copy = bench(Core, DATA); copy.restore(JSON.parse(JSON.stringify(w.snapshot())));
      eq(copy.estimates(), 0, 'references kept after import');
      near(copy.total(), w.total(), 1e-9, 'same total');
      ok(w.getSingleSources().every(function (s) { return s.stringCount <= 8; }), 'only 6-8 string sets');
      eq(Core.decimal(0.0095), '.0095', 'decimal');
    }],
    ['08–48 recipe gives .008 .011 .014 .028 .038 .048 in Eb standard', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.example();
      var g = w.rows.map(function (r) { return r.gauge; });
      [0.008, 0.011, 0.014, 0.028, 0.038, 0.048].forEach(function (x, i) { near(g[i], x, 1e-9, 'string ' + (i + 1)); });
      eq(w.range(), '8–48', 'range');
      eq(w.tuningId, '6-standard-1', 'tuning');
      eq(w.rows[0].note, 'D#4', 'first note');
      eq(w.rows[5].note, 'D#2', 'last note');
      eq(w.label.key, 'label.recipe', 'label');
      eq(w.rows[0].sourceId, 'ernieball-P02225', 'treble source');
      eq(w.rows[5].sourceId, 'ernieball-P02220', 'bass source');
      ok(w.isValid(), 'valid');
    }],
    ['i18n: every language has exactly the same keys and placeholders', function (Core, DATA, I18N) {
      var langs = Object.keys(I18N);
      eq(langs.join(','), 'en,es,pt', 'languages');
      var base = Object.keys(I18N.en).sort();
      langs.forEach(function (l) {
        var keys = Object.keys(I18N[l]).sort();
        var missing = base.filter(function (k) { return keys.indexOf(k) < 0; });
        var extra = keys.filter(function (k) { return base.indexOf(k) < 0; });
        ok(!missing.length && !extra.length, l + ': missing ' + missing.join(',') + ' extra ' + extra.join(','));
        base.forEach(function (k) {
          var ph = function (s) { return (s.match(/\{\d\}/g) || []).sort().join(); };
          eq(ph(I18N[l][k]), ph(I18N.en[k]), l + ' placeholders of ' + k);
          ok(I18N[l][k].trim().length > 0, l + ' empty ' + k);
        });
      });
    }],
    ['Physics: T = μ(2Lf)² and equal temperament', function (Core) {
      near(Core.frequency('A4', 440), 440, 1e-9, 'A4');
      near(Core.frequency('E2', 440), 82.4069, 1e-3, 'E2');
      near(Core.frequency('Bb3', 440), Core.frequency('A#3', 440), 1e-9, 'flat = sharp');
      // Linear density path: 1 g/m at 25.5" tuned to A4.
      var L = 25.5 * 0.0254, f = 440;
      near(Core.calculate(0.010, false, 25.5, 'A4', 440, null, null, null, 1), 0.001 * Math.pow(2 * L * f, 2) / 4.448221615, 1e-9, 'mass');
      // Reference scaling: doubling the scale quadruples tension; an octave up quadruples too.
      near(Core.calculate(0.010, false, 30, 'E4', 440, 10, 15, 'E4', null), 40, 1e-9, 'scale²');
      near(Core.calculate(0.010, false, 15, 'E5', 440, 10, 15, 'E4', null), 40, 1e-9, 'frequency²');
      // Wound strings use 80 % of the steel cross-section.
      near(Core.calculate(0.030, true, 25.5, 'A2', 440) / Core.calculate(0.030, false, 25.5, 'A2', 440), 0.8, 1e-12, 'wound factor');
      throwsKey(function () { Core.frequency('H2', 440); }, 'error.note');
      throwsKey(function () { Core.calculate(0.004, false, 25.5, 'E4', 440); }, 'error.range');
    }],
    ['Ordinary range .007–.080; extremes .005–.200 only when enabled', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.rows[5].gauge = 0.105; w.recalculate();
      ok(!w.isValid(), 'invalid without extremes');
      eq(w.total(), null, 'no partial total');
      eq(w.rows[5].error.key, 'error.extreme', 'row error');
      throwsKey(function () { w.savedCopy('x'); }, 'error.fixBeforeCompare');
      w.extreme = true; w.recalculate();
      ok(w.isValid(), 'valid with extremes');
      w.rows[5].gauge = 0.25; w.recalculate();
      eq(w.rows[5].error.key, 'error.range', 'beyond .200');
    }],
    ['Manufacturer reference is used, and dropped when the gauge changes', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.brand = 'Elixir'; w.setId = 'elixir-12052'; w.loadSet();
      eq(w.estimates(), 0, 'all referenced');
      eq(w.rows[0].method(), 'method.reference', 'method');
      w.rows[0].gauge = 0.011; w.recalculate();
      eq(w.estimates(), 1, 'one estimate');
      eq(w.rows[0].source().key, 'source.modified', 'modified');
    }],
    ['Multipacks identical to a single set are dropped', function (Core, DATA) {
      var c = new Core.Catalog(DATA);
      c.allSets.forEach(function (s) {
        var m = /^(.+)-(\d+)D$/.exec(s.sku || '');
        if (!m) return;
        ok(!c.allSets.some(function (o) {
          return o.brand === s.brand && o.sku === m[1] && o.stringCount === s.stringCount &&
            o.strings.every(function (w, i) { return Math.abs(w.gaugeIn - s.strings[i].gaugeIn) < 1e-9; });
        }), 'duplicate multipack kept: ' + s.sku);
      });
      var fake = JSON.parse(JSON.stringify(DATA));
      var single = fake.sets.filter(function (s) { return s.id === 'ernieball-P02223'; })[0];
      var copy = JSON.parse(JSON.stringify(single)); copy.id = 'ernieball-P02223-3D'; copy.sku = single.sku + '-3D';
      fake.sets.push(copy);
      var c2 = new Core.Catalog(fake);
      eq(c2.droppedMultipacks, c.droppedMultipacks + 1, 'dropped');
      ok(!c2.has('ernieball-P02223-3D'), 'not listed');
    }],
    ['Only 6, 7 and 8 strings, always starting from a verified set', function (Core, DATA) {
      var w = bench(Core, DATA);
      eq(Core.Workbench.COUNTS.join(','), '6,7,8', 'counts');
      w.brand = "D'Addario"; w.changeBrand();
      w.count = 8; w.changeCount();
      ok(w.brand !== "D'Addario", "D'Addario makes no 8-string set");
      ok(w.getBrands().indexOf("D'Addario") < 0, 'brand list');
      eq(w.label.key, 'label.set', 'a real set');
      Core.Workbench.COUNTS.forEach(function (n) { w.count = n; w.changeCount(); ok(w.setId != null, 'verified set for ' + n); });
    }],
    ['Every string count loads; tunings match counts', function (Core, DATA) {
      var w = bench(Core, DATA);
      Core.Workbench.COUNTS.forEach(function (n) {
        w.count = n; w.changeCount();
        eq(w.rows.length, n, 'rows for ' + n);
        w.getTunings().forEach(function (t) {
          eq(t.notes.length, n, 'tuning ' + t.id);
          t.notes.forEach(function (x) { ok(Core.Workbench.notes().indexOf(x) >= 0, 'selectable note ' + x); });
        });
      });
      w.count = 13;
      throwsKey(function () { w.changeCount(); }, 'error.count');
    }],
    ['Mixer, multiscale spread and drop tuning', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.tuningId = '6-drop-0'; w.applyTuning();
      eq(w.rows.map(function (r) { return r.note; }).join(' '), 'E4 B3 G3 D3 A2 D2', 'drop D');
      w.applyFan(25.5, 27);
      eq(w.rows[0].scale, 25.5, 'treble'); eq(w.rows[5].scale, 27, 'bass'); eq(w.rows[2].scale, 26.1, 'middle');
      throwsKey(function () { w.mix('ernieball-P02225', 'ernieball-P02220', 6); }, 'error.mix');
      w.mix('ernieball-P02225', 'ernieball-P02220', 2);
      eq(w.label.key, 'label.mix', 'label');
      near(w.rows[2].gauge, 0.018, 1e-9, 'third from bass set');
    }],
    ['Snapshot round-trip restores gauges, notes and references', function (Core, DATA) {
      var w = bench(Core, DATA);
      w.example(); w.concertA = 442; w.rows[1].mass = 0.5; w.recalculate();
      var snap = JSON.parse(JSON.stringify(w.snapshot()));
      eq(snap.format, 'tensora-setup-v3', 'format');
      var w2 = bench(Core, DATA);
      w2.restore(snap);
      eq(w2.range(), '8–48', 'range');
      eq(w2.concertA, 442, 'A4');
      eq(w2.label.key, 'label.recipe', 'label');
      eq(w2.rows[1].method(), 'method.mass', 'mass kept');
      near(w2.total(), w.total(), 1e-9, 'same total');
      eq(w2.rows[0].sourceId, 'ernieball-P02225', 'source kept');
      throwsKey(function () { w2.restore({ format: 'other' }); }, 'error.importInvalid');
      throwsKey(function () { w2.restore({ format: 'tensora-setup-v3', strings: [{ gaugeIn: 1 }] }); }, 'error.importInvalid');
      eq(w2.range(), '8–48', 'unchanged after a rejected import');
    }],
    ['Saved copies keep their own values and need a name', function (Core, DATA) {
      var w = bench(Core, DATA);
      throwsKey(function () { w.savedCopy('  '); }, 'error.saveName');
      var s = w.savedCopy('A very long name that goes well beyond forty characters');
      eq(s.name.length, 40, 'trimmed name');
      w.rows[0].gauge = 0.012; w.recalculate();
      near(s.gaugesIn[0], 0.009, 1e-9, 'copy unchanged');
      eq(s.setup.strings.length, 6, 'setup kept');
    }],
    ['Default set carries the pink pack marker; no other set does', function (Core, DATA) {
      var c = new Core.Catalog(DATA);
      eq(c.packColor('ernieball-P02223').hex, '#e85d9c', 'pink');
      eq(c.packColor('ernieball-P02220'), null, 'no colour');
    }]
  ];

  function run(Core, DATA, I18N) {
    return tests.map(function (t) {
      try { t[1](Core, DATA, I18N); return { name: t[0], ok: true }; }
      catch (e) { return { name: t[0], ok: false, error: e && e.message || String(e) }; }
    });
  }

  if (typeof module === 'object' && module.exports) module.exports = { run: run };
  else root.TensoraTests = { run: run };
}(typeof self !== 'undefined' ? self : this));
