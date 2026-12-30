/*
 * Tensora core: catalog, tension physics and the editable workbench, as plain JavaScript.
 * No DOM access here, so the same file runs in the browser, in Node (tests) or inside a mobile wrapper.
 * Tensions are always kept in pounds-force; convert with Workbench.convert() for display.
 * Operations throw a LabError carrying a translatable message { key, args } when input is invalid.
 */
(function (root) {
  'use strict';

  // ---- messages -------------------------------------------------------------------------------

  /** A translatable message: a key plus string arguments. Arguments starting with "@" are keys too. */
  function msg(key) {
    return { key: key, args: Array.prototype.slice.call(arguments, 1).map(String) };
  }

  function LabError(m) {
    var e = new Error(m.key);
    e.name = 'LabError';
    e.msg = m;
    Object.setPrototypeOf(e, LabError.prototype);
    return e;
  }
  LabError.prototype = Object.create(Error.prototype);
  LabError.prototype.constructor = LabError;

  function fail(key) { return LabError(msg.apply(null, arguments)); }

  // ---- gauges ---------------------------------------------------------------------------------

  /** Usual thousandths-of-an-inch shorthand: .0095 → "9.5", .010 → "10". */
  function shorthand(gaugeIn) {
    var th = Math.round(gaugeIn * 10000) / 10;
    return th === Math.round(th) ? String(Math.round(th)) : th.toFixed(1);
  }
  function gaugeRange(first, last) { return shorthand(first) + '–' + shorthand(last); }
  /** Decimal-inch notation without the leading zero: .048, .0095. */
  function decimal(gaugeIn) {
    var s = gaugeIn.toFixed(4).replace(/0+$/, '').replace(/[.]$/, '');
    return s.indexOf('0.') === 0 ? s.slice(1) : s;
  }

  // ---- tension --------------------------------------------------------------------------------

  var SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var LBF_N = 4.448221615;

  function plain(v) { return String(Number(v)); }

  function range(value, min, max, label) {
    if (typeof value !== 'number' || !isFinite(value) || value < min || value > max)
      throw fail('error.range', label, plain(min), plain(max));
  }

  /** Equal-temperament frequency of a note such as "E2", "F#3" or "Bb4". */
  function frequency(note, concertA) {
    var m = /^([A-G])([#b]?)([0-8])$/.exec(note == null ? '' : String(note));
    if (!m) throw fail('error.note', note);
    var semitone = SEMITONES[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    var midi = (parseInt(m[3], 10) + 1) * 12 + semitone;
    range(concertA, 400, 480, '@field.concertA');
    return concertA * Math.pow(2, (midi - 69) / 12);
  }

  /**
   * T = μ(2Lf)² in lbf. Priority: measured linear density (g/m), then a manufacturer reference tension
   * (scaled with the square of length and frequency), then an approximate steel estimate.
   */
  function calculate(gauge, wound, scaleIn, note, concertA, referenceLbf, referenceScale, referenceNote, linearDensity) {
    range(gauge, 0.005, 0.200, '@field.gauge');
    range(scaleIn, 15, 40, '@field.scale');
    var f = frequency(note, concertA);
    if (linearDensity != null) {
      range(linearDensity, 0.001, 100, '@field.mass');
      return linearDensity / 1000 * Math.pow(2 * scaleIn * 0.0254 * f, 2) / LBF_N;
    }
    if (referenceLbf != null && referenceScale != null && referenceNote != null) {
      return referenceLbf * Math.pow(scaleIn / referenceScale, 2) * Math.pow(f / frequency(referenceNote, 440), 2);
    }
    // Approximation only: solid steel for plain strings; 80 % effective area for wound strings.
    // Core/wrap ratio, alloy and coating are unknown; never described as manufacturer precision.
    var d = gauge * 0.0254;
    var mu = 7850 * Math.PI * d * d / 4 * (wound ? 0.80 : 1);
    return mu * Math.pow(2 * scaleIn * 0.0254 * f, 2) / LBF_N;
  }

  // ---- catalog --------------------------------------------------------------------------------

  var MULTIPACK = /^(.+)-(\d+)D$/;

  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  function familyLabel(set) {
    return set.family.split('-electric-guitar-strings').join('').split('-guitar-strings').join('').split('-').join(' ');
  }
  function setGaugeLabel(set) { return gaugeRange(set.strings[0].gaugeIn, set.strings[set.strings.length - 1].gaugeIn); }
  function setLabel(set) { return set.brand + ' · ' + familyLabel(set) + ' · ' + set.sku + ' · ' + setGaugeLabel(set); }
  function playable(set) { return set.order !== 'manufacturer_inventory'; }

  function sameGauges(a, b) {
    if (a.stringCount !== b.stringCount) return false;
    for (var i = 0; i < a.stringCount; i++)
      if (Math.abs(a.strings[i].gaugeIn - b.strings[i].gaugeIn) > 1e-9) return false;
    return true;
  }

  /** Read-only catalog of manufacturer sets and tunings. Multipacks (e.g. EXL110-3D) identical to a single set are dropped. */
  function Catalog(data) {
    var colors = {};
    (data.packColors || []).forEach(function (c) {
      if (!c.setId || !/^#[0-9a-fA-F]{6}$/.test(c.hex || '') || !c.source) throw new Error('Invalid pack colour: ' + c.setId);
      colors[c.setId] = c;
    });
    var ids = {};
    data.sets.forEach(function (s) {
      if (!s.id || ids[s.id] || s.stringCount !== s.strings.length ||
          s.strings.some(function (w) { return !isFinite(w.gaugeIn) || w.gaugeIn < 0.005 || w.gaugeIn > 0.200; }))
        throw new Error('Invalid catalog set: ' + s.id);
      ids[s.id] = true;
    });
    var unique = data.sets.filter(function (s) {
      var m = MULTIPACK.exec(s.sku || '');
      return !(m && data.sets.some(function (o) {
        return o !== s && o.brand === s.brand && o.sku === m[1] && sameGauges(o, s);
      }));
    });
    this.droppedMultipacks = data.sets.length - unique.length;
    this.allSets = unique;
    this.tuningList = data.tunings.slice();
    this.packColors = colors;
    this.byId = {};
    var self = this;
    unique.forEach(function (s) { self.byId[s.id] = s; });
  }
  Catalog.prototype.size = function () { return this.allSets.length; };
  Catalog.prototype.brands = function () {
    var seen = {};
    return this.allSets.map(function (s) { return s.brand; })
      .filter(function (b) { return seen[b] ? false : (seen[b] = true); }).sort(cmp);
  };
  Catalog.prototype.sets = function (brand, count) {
    return this.allSets.filter(function (s) { return s.brand === brand && s.stringCount === count && playable(s); })
      .sort(function (a, b) { return cmp(a.family, b.family) || a.strings[0].gaugeIn - b.strings[0].gaugeIn; });
  };
  Catalog.prototype.allPlayable = function (count) {
    return this.allSets.filter(function (s) { return s.stringCount === count && playable(s); })
      .sort(function (a, b) { return cmp(a.brand, b.brand) || cmp(a.family, b.family) || a.strings[0].gaugeIn - b.strings[0].gaugeIn; });
  };
  Catalog.prototype.find = function (id) {
    var s = id != null && Object.prototype.hasOwnProperty.call(this.byId, id) ? this.byId[id] : null;
    if (!s) throw fail('error.unknownSet');
    return s;
  };
  Catalog.prototype.has = function (id) { return id != null && Object.prototype.hasOwnProperty.call(this.byId, id); };
  Catalog.prototype.tunings = function (count) {
    return this.tuningList.filter(function (t) { return t.notes.length === count; });
  };
  /** Verified retail pack colour, or null (the UI must then show no marker, never a guess). */
  Catalog.prototype.packColor = function (setId) {
    return setId != null && Object.prototype.hasOwnProperty.call(this.packColors, setId) ? this.packColors[setId] : null;
  };

  // ---- one string -----------------------------------------------------------------------------

  function StringSpec(number) {
    this.number = number;
    this.gauge = 0.010; this.scale = 25.5; this.wound = false; this.note = 'E4'; this.mass = null;
    // Provenance and manufacturer reference (valid only while gauge and construction stay unchanged).
    this.sourceId = null; this.sourceNumber = null; this.sourceLabel = null; this.sourceUrl = null; this.referenceNote = null;
    this.refGauge = 0; this.refWound = false; this.referenceLbf = null; this.referenceScale = null;
    this.tension = null; this.error = null;
  }
  StringSpec.prototype.hasReference = function () {
    return this.referenceLbf != null && this.referenceScale != null && this.referenceNote != null &&
      Math.abs(this.gauge - this.refGauge) < 1e-9 && this.wound === this.refWound;
  };
  StringSpec.prototype.isEstimate = function () { return this.mass == null && !this.hasReference(); };
  /** Message key of the method: measured mass, manufacturer reference or physical estimate. */
  StringSpec.prototype.method = function () {
    return this.mass != null ? 'method.mass' : this.hasReference() ? 'method.reference' : 'method.estimate';
  };
  /** A catalog set, a custom string, or a catalog string the player modified. */
  StringSpec.prototype.source = function () {
    if (this.sourceLabel == null) return msg('source.custom');
    return Math.abs(this.gauge - this.refGauge) > 1e-9 || this.wound !== this.refWound
      ? msg('source.modified') : msg('source.set', this.sourceLabel);
  };

  // ---- workbench ------------------------------------------------------------------------------

  var ORDINARY_MIN = 0.007, ORDINARY_MAX = 0.080;
  /** Guitars covered: 6, 7 and 8 strings, always starting from a verified manufacturer set. */
  var COUNTS = [6, 7, 8];
  var LB_TO_KGF = 0.45359237;
  var MAX_SAVED = 6;
  var DEFAULT_SET = 'ernieball-P02223'; // Ernie Ball Super Slinky 9–42
  var FORMAT = 'tensora-setup-v3';

  /** The whole use case: configuration, operations and results. Saved setups are managed by the caller. */
  function Workbench(catalog) {
    if (!catalog) throw new Error('catalog required');
    this.catalog = catalog;
    this.brand = 'Ernie Ball'; this.setId = DEFAULT_SET; this.tuningId = '6-standard-0';
    this.count = 6; this.scale = 25.5; this.concertA = 440; this.extreme = false;
    // Multiscale (fanned frets): scale lengths spread linearly from the treble to the bass string.
    this.multiscale = false; this.trebleScale = 25.5; this.bassScale = 27;
    this.rows = []; this.label = null;
    this.loadSet();
  }

  var W = Workbench.prototype;

  /** Rebuilds the rows for the current count, loading the first matching set when there is one. */
  W.changeCount = function () {
    if (COUNTS.indexOf(this.count) < 0) { this.count = 6; throw fail('error.count'); }
    var tunings = this.getTunings();
    this.tuningId = tunings.length ? tunings[0].id : null;
    // Not every brand makes every count (D'Addario has no 8-string set): move to one that does.
    var brands = this.getBrands();
    if (!this.getSets().length && brands.length) this.brand = brands[0];
    var choices = this.getSets();
    if (choices.length) { this.setId = choices[0].id; this.loadSet(); return; }
    var next = [];
    for (var i = 0; i < this.count; i++) {
      var r = new StringSpec(i + 1);
      r.gauge = Math.min(0.010 + i * 0.008, 0.120); r.wound = i > 2; r.scale = this.scale;
      next.push(r);
    }
    this.rows = next; this.label = msg('label.custom'); this.setId = null;
    this.spread();
    this.applyTuning();
  };

  W.changeBrand = function () {
    if (this.catalog.brands().indexOf(this.brand) < 0) throw fail('error.brand');
    var choices = this.getSets();
    if (choices.length) { this.setId = choices[0].id; this.loadSet(); }
  };

  W.loadSet = function () {
    var s = this.catalog.find(this.setId);
    if (s.stringCount !== this.count || s.brand !== this.brand || !playable(s)) throw fail('error.incompatibleSet');
    var next = [];
    for (var i = 0; i < this.count; i++) { var r = new StringSpec(i + 1); copyWire(r, s, i); next.push(r); }
    this.rows = next; this.label = msg('label.set', familyLabel(s), s.sku);
    this.spread();
    this.applyTuning();
  };

  /** Replaces one string with the same position of another set of the same string count. */
  W.applySource = function (number, sourceSetId) {
    var row = this.row(number);
    var s = this.catalog.find(sourceSetId);
    if (s.stringCount !== this.count || !playable(s)) throw fail('error.incompatibleSet');
    copyWire(row, s, number - 1); this.label = msg('label.customMix');
    this.recalculate();
  };

  /** Strings 1..split from the treble set, the rest from the bass set. */
  W.mix = function (trebleSetId, bassSetId, split) {
    var top = this.catalog.find(trebleSetId), bottom = this.catalog.find(bassSetId);
    if (top.stringCount !== this.count || bottom.stringCount !== this.count || !playable(top) || !playable(bottom) ||
        !(split >= 1 && split < this.count)) throw fail('error.mix');
    for (var i = 0; i < this.count; i++) copyWire(this.rows[i], i < split ? top : bottom, i);
    this.label = msg('label.mix', top.sku, bottom.sku);
    this.recalculate();
  };

  /**
   * Extended-range builder: strings 1–6 come from a 6-string set and every extra string (7, 8…) is a single
   * string taken from any set, e.g. a D'Addario 08–38 plus the .048 of an 11–48 set as the 7th string.
   * extras: [{ setId, number }] where number is the position of that string in its set (1 = thinnest).
   */
  W.extendFromSix = function (baseSetId, extras) {
    if (!Workbench.extendable(this.count) || !Array.isArray(extras) || extras.length !== this.count - 6) throw fail('error.extend');
    var base = this.catalog.find(baseSetId);
    if (base.stringCount !== 6 || !playable(base)) throw fail('error.extend');
    var next = [], parts = [], i;
    for (i = 0; i < 6; i++) { var r = new StringSpec(i + 1); copyWire(r, base, i); next.push(r); }
    for (var k = 0; k < extras.length; k++) {
      var x = extras[k];
      if (!x) throw fail('error.extend');
      var s = this.catalog.find(x.setId);
      if (!playable(s) || !(x.number >= 1 && x.number <= s.stringCount) || x.number !== Math.floor(x.number)) throw fail('error.extend');
      var e = new StringSpec(7 + k); copyWire(e, s, x.number - 1); next.push(e);
      parts.push(s.sku + ' ' + decimal(s.strings[x.number - 1].gaugeIn));
    }
    this.rows = next; this.label = msg('label.extended', base.sku, parts.join(' + '));
    this.spread();
    this.applyTuning();
  };

  /** Verified 6, 7 and 8-string sets that can lend single strings to an extended-range build. */
  W.getSingleSources = function () {
    var out = [];
    for (var c = 6; c <= 8; c++) out = out.concat(this.catalog.allPlayable(c));
    return out;
  };

  /** The 08–48 recipe in Eb standard: first three strings of an 08 set, last three of an 11 set (a user recipe, not an official set). */
  W.example = function () {
    this.count = 6; this.brand = 'Ernie Ball'; this.tuningId = '6-standard-1'; this.setId = 'ernieball-P02225';
    this.loadSet();
    this.mix('ernieball-P02225', 'ernieball-P02220', 3);
    this.applyTuning();
    this.label = msg('label.recipe');
  };

  W.applyTuning = function () {
    var list = this.getTunings();
    if (!list.length) { this.recalculate(); return; }
    var id = this.tuningId;
    var t = list.filter(function (x) { return x.id === id; })[0] || list[0];
    this.tuningId = t.id;
    for (var i = 0; i < this.rows.length; i++) this.rows[i].note = t.notes[i];
    this.recalculate();
  };

  W.applyScale = function () {
    range(this.scale, 15, 40, '@field.scale');
    this.multiscale = false;
    this.spread();
    this.recalculate();
  };

  /**
   * Multiscale: spreads scale lengths linearly from the treble to the bass string, the way fanned frets do.
   * The layout is kept when another set, tuning, string count or extended build is loaded.
   */
  W.applyFan = function (trebleScale, bassScale) {
    range(trebleScale, 15, 40, '@field.trebleScale'); range(bassScale, 15, 40, '@field.bassScale');
    this.trebleScale = trebleScale; this.bassScale = bassScale; this.multiscale = true;
    this.spread();
    this.recalculate();
  };

  /** Switches between one scale length and the current fanned layout. */
  W.applyScaleMode = function () {
    if (this.multiscale) this.applyFan(this.trebleScale, this.bassScale); else this.applyScale();
  };

  /** Scale length of every row for the current mode (single or fanned). */
  W.spread = function () {
    var n = this.rows.length;
    for (var i = 0; i < n; i++)
      this.rows[i].scale = this.multiscale
        ? Math.round((this.trebleScale + (this.bassScale - this.trebleScale) * i / Math.max(1, n - 1)) * 100) / 100 : this.scale;
  };

  W.recalculate = function () {
    var self = this;
    this.rows.forEach(function (r) {
      try {
        if (!self.extreme && (r.gauge < ORDINARY_MIN || r.gauge > ORDINARY_MAX)) throw fail('error.extreme');
        var ref = r.hasReference();
        r.tension = calculate(r.gauge, r.wound, r.scale, r.note, self.concertA,
          ref ? r.referenceLbf : null, ref ? r.referenceScale : null, r.referenceNote, r.mass);
        r.error = null;
      } catch (e) {
        if (!(e instanceof LabError)) throw e;
        r.tension = null; r.error = e.msg;
      }
    });
  };

  W.row = function (number) {
    if (!(number >= 1 && number <= this.rows.length)) throw fail('error.string');
    return this.rows[number - 1];
  };

  function copyWire(row, set, index) {
    var w = set.strings[index];
    row.gauge = w.gaugeIn;
    row.wound = w.construction === 'wound' || (w.construction == null && w.gaugeIn >= 0.020);
    row.sourceId = set.id; row.sourceNumber = index + 1;
    row.sourceLabel = set.brand + ' · ' + set.sku; row.sourceUrl = set.tensionSourceUrl || set.sourceUrl || null;
    row.refGauge = row.gauge; row.refWound = row.wound;
    row.referenceLbf = w.referenceTensionLbf == null ? null : w.referenceTensionLbf;
    row.referenceScale = set.referenceScaleIn == null ? null : set.referenceScaleIn;
    row.referenceNote = w.note == null ? null : w.note;
    row.mass = null;
  }

  // ---- results --------------------------------------------------------------------------------

  W.isValid = function () { return this.rows.length > 0 && this.rows.every(function (r) { return r.tension != null; }); };
  W.totalLbf = function () { return this.rows.reduce(function (a, r) { return a + r.tension; }, 0); };
  /** Total tension in lbf, or null when any string is invalid (partial totals are never reported). */
  W.total = function () { return this.isValid() ? this.totalLbf() : null; };
  W.average = function () { return this.isValid() ? this.totalLbf() / this.rows.length : null; };
  W.estimates = function () { return this.rows.filter(function (r) { return r.isEstimate(); }).length; };
  W.range = function () {
    return this.rows.length ? gaugeRange(this.rows[0].gauge, this.rows[this.rows.length - 1].gauge) : '';
  };

  /** An immutable copy for the comparison table; `setup` holds everything needed to load it back. */
  W.savedCopy = function (name) {
    this.recalculate();
    if (!this.isValid()) throw fail('error.fixBeforeCompare');
    var n = name == null ? '' : String(name).trim();
    if (!n) throw fail('error.saveName');
    if (n.length > 40) n = n.slice(0, 40);
    return {
      name: n,
      gaugesIn: this.rows.map(function (r) { return r.gauge; }),
      tensionsLbf: this.rows.map(function (r) { return r.tension; }),
      totalLbf: this.totalLbf(),
      setup: this.snapshot()
    };
  };

  /** A portable snapshot of the visible configuration, ready to serialize as JSON. */
  W.snapshot = function () {
    var label = this.label;
    return {
      format: FORMAT,
      nameKey: label ? label.key : null,
      nameArgs: label ? label.args.slice() : [],
      brand: this.brand,
      setId: this.setId,
      tuningId: this.tuningId,
      concertA: this.concertA,
      globalScaleIn: this.scale,
      multiscale: this.multiscale,
      trebleScaleIn: this.multiscale ? this.trebleScale : null,
      bassScaleIn: this.multiscale ? this.bassScale : null,
      extremeGauges: this.extreme,
      order: 'treble_to_bass',
      totalTensionLbf: this.total(),
      strings: this.rows.map(function (r) {
        var src = r.source();
        return {
          number: r.number, note: r.note, gaugeIn: r.gauge, wound: r.wound, scaleIn: r.scale,
          linearDensityGPerM: r.mass,
          source: src.key === 'source.set' ? r.sourceLabel : null,
          sourceType: src.key.slice('source.'.length),
          sourceId: r.sourceId,
          sourceNumber: r.sourceNumber == null ? null : r.sourceNumber,
          sourceUrl: r.sourceUrl,
          tensionLbf: r.tension,
          method: r.method().slice('method.'.length)
        };
      })
    };
  };

  /**
   * Loads a snapshot (an exported file or a saved setup) back into the editor. Manufacturer references are
   * restored only when the string still matches the catalog wire it came from. Throws error.importInvalid.
   */
  W.restore = function (data) {
    var bad = function () { return fail('error.importInvalid'); };
    if (!data || typeof data !== 'object' || data.format !== FORMAT || !Array.isArray(data.strings)) throw bad();
    var count = data.strings.length;
    if (COUNTS.indexOf(count) < 0) throw bad();
    var num = function (v) { return typeof v === 'number' && isFinite(v); };
    var cat = this.catalog;
    var rows = data.strings.map(function (s, i) {
      if (!s || !num(s.gaugeIn) || s.gaugeIn < 0.005 || s.gaugeIn > 0.200 || !num(s.scaleIn) || s.scaleIn < 15 || s.scaleIn > 40 ||
          typeof s.note !== 'string' || !/^[A-G][#b]?[0-8]$/.test(s.note) ||
          (s.linearDensityGPerM != null && (!num(s.linearDensityGPerM) || s.linearDensityGPerM < 0.001 || s.linearDensityGPerM > 100)))
        throw bad();
      var r = new StringSpec(i + 1);
      var set = null;
      if (s.sourceId != null && cat.has(s.sourceId)) set = cat.find(s.sourceId);
      else if (typeof s.source === 'string') {
        set = cat.allSets.filter(function (o) { return o.brand + ' · ' + o.sku === s.source; })[0] || null;
      }
      if (set && s.sourceType !== 'custom') {
        // Extended-range builds take single strings from sets of another size: sourceNumber says which one.
        var at = typeof s.sourceNumber === 'number' && s.sourceNumber >= 1 && s.sourceNumber <= set.stringCount &&
          s.sourceNumber === Math.floor(s.sourceNumber) ? s.sourceNumber - 1 : (set.stringCount === count ? i : -1);
        if (at >= 0) copyWire(r, set, at);
      }
      r.gauge = s.gaugeIn; r.wound = !!s.wound; r.scale = s.scaleIn; r.note = s.note;
      r.mass = s.linearDensityGPerM == null ? null : s.linearDensityGPerM;
      return r;
    });
    if (data.concertA != null && (!num(data.concertA) || data.concertA < 400 || data.concertA > 480)) throw bad();
    this.count = count;
    this.rows = rows;
    this.concertA = data.concertA == null ? 440 : data.concertA;
    this.scale = num(data.globalScaleIn) && data.globalScaleIn >= 15 && data.globalScaleIn <= 40 ? data.globalScaleIn : rows[0].scale;
    var okScale = function (v) { return num(v) && v >= 15 && v <= 40; };
    this.multiscale = data.multiscale === true && okScale(data.trebleScaleIn) && okScale(data.bassScaleIn);
    if (this.multiscale) { this.trebleScale = data.trebleScaleIn; this.bassScale = data.bassScaleIn; }
    this.extreme = !!data.extremeGauges;
    if (cat.brands().indexOf(data.brand) >= 0) this.brand = data.brand;
    this.setId = cat.has(data.setId) && cat.find(data.setId).stringCount === count && cat.find(data.setId).brand === this.brand ? data.setId : null;
    var tunings = this.getTunings();
    var tid = data.tuningId;
    this.tuningId = tunings.some(function (t) { return t.id === tid; }) ? tid : (tunings.length ? tunings[0].id : null);
    var key = typeof data.nameKey === 'string' && /^label\.[A-Za-z]+$/.test(data.nameKey) ? data.nameKey : 'label.custom';
    var args = Array.isArray(data.nameArgs) ? data.nameArgs.map(String) : [];
    this.label = { key: key, args: args };
    this.recalculate();
  };

  // ---- lookups --------------------------------------------------------------------------------

  /** Brands that make a set for the current string count. */
  W.getBrands = function () {
    var cat = this.catalog, count = this.count;
    return cat.brands().filter(function (b) { return cat.sets(b, count).length > 0; });
  };
  W.getSets = function () { return this.catalog.sets(this.brand, this.count); };
  W.getAllSets = function () { return this.catalog.allPlayable(this.count); };
  W.getTunings = function () { return this.catalog.tunings(this.count); };
  /** The catalog tuning whose notes match exactly (treble to bass), or null for a hand-edited tuning. */
  W.tuningFor = function (notes) {
    var key = (notes || []).join(' ');
    return this.catalog.tunings((notes || []).length).filter(function (t) { return t.notes.join(' ') === key; })[0] || null;
  };

  Workbench.convert = function (lbf, unit) { return unit === 'kgf' ? lbf * LB_TO_KGF : lbf; };
  Workbench.notes = function () {
    var n = [], keys = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    for (var oct = 0; oct <= 7; oct++) keys.forEach(function (k) { n.push(k + oct); });
    return n;
  };
  /** String counts that can be built from a 6-string set plus single strings. */
  Workbench.extendable = function (count) { return count === 7 || count === 8; };
  /** Usual multiscale layouts (treble, bass) for 6, 7 and 8-string guitars. */
  Workbench.FAN_PRESETS = [[25.5, 26.5], [25.5, 27], [25.5, 27.5], [26.5, 28]];
  Workbench.COUNTS = COUNTS;
  Workbench.MAX_SAVED = MAX_SAVED;
  Workbench.DEFAULT_SET = DEFAULT_SET;
  Workbench.ORDINARY_MIN = ORDINARY_MIN;
  Workbench.ORDINARY_MAX = ORDINARY_MAX;
  Workbench.LB_TO_KGF = LB_TO_KGF;
  Workbench.FORMAT = FORMAT;

  var api = {
    msg: msg, LabError: LabError, shorthand: shorthand, gaugeRange: gaugeRange, decimal: decimal,
    frequency: frequency, calculate: calculate, range: range,
    Catalog: Catalog, StringSpec: StringSpec, Workbench: Workbench,
    setLabel: setLabel, familyLabel: familyLabel, setGaugeLabel: setGaugeLabel, playable: playable
  };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.TensoraCore = api;
}(typeof self !== 'undefined' ? self : this));
