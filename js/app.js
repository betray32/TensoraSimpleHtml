/*
 * Tensora page controller: binds the static index.html to the core Workbench.
 * Presentation state only (language, unit, advanced mode, mixer inputs, saved setups); all physics and
 * catalog rules live in core.js. Saved setups and preferences are kept in localStorage when the browser
 * allows it; every storage access is wrapped so the page still works without it.
 */
(function () {
  'use strict';

  var Core = window.TensoraCore, I18N = window.TENSORA_I18N;
  var Workbench = Core.Workbench, msg = Core.msg;
  var LANGS = ['en', 'es', 'pt'];
  var SCALES = [24, 24.75, 25, 25.5, 26.5, 27];
  var KEY_SAVED = 'tensora.saved.v1', KEY_LANG = 'tensora.lang', KEY_UNIT = 'tensora.unit';
  var PACK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/></svg>';

  var catalog = new Core.Catalog(window.TENSORA_DATA);
  var bench = new Workbench(catalog);
  var state = {
    lang: 'en', unit: 'lb', advanced: false,
    trebleId: 'ernieball-P02225', bassId: 'ernieball-P02220', split: 3,
    baseBrand: null, baseId: null, extras: [],
    saved: [], messages: [], inputErrors: {}, storageWarned: false
  };

  // ---- storage --------------------------------------------------------------------------------

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function persistSaved() {
    if (!storageSet(KEY_SAVED, JSON.stringify(state.saved)) && !state.storageWarned) {
      state.storageWarned = true;
      state.messages.push({ type: 'error', m: msg('error.storage') });
    }
  }
  function isNumArray(a) { return Array.isArray(a) && a.length > 0 && a.every(function (x) { return typeof x === 'number' && isFinite(x); }); }
  function loadSaved() {
    var raw = storageGet(KEY_SAVED);
    if (!raw) return [];
    try {
      var list = JSON.parse(raw);
      if (!Array.isArray(list)) return [];
      return list.filter(function (s) {
        return s && typeof s.name === 'string' && s.name.trim() && isNumArray(s.gaugesIn) && isNumArray(s.tensionsLbf) &&
          s.gaugesIn.length === s.tensionsLbf.length && typeof s.totalLbf === 'number' && s.setup && typeof s.setup === 'object';
      }).slice(0, Workbench.MAX_SAVED).map(function (s) {
        return { name: s.name.slice(0, 40), gaugesIn: s.gaugesIn, tensionsLbf: s.tensionsLbf, totalLbf: s.totalLbf, setup: s.setup };
      });
    } catch (e) { return []; }
  }

  // ---- translation ----------------------------------------------------------------------------

  function text(key) {
    var d = I18N[state.lang] || I18N.en;
    return Object.prototype.hasOwnProperty.call(d, key) ? d[key] : (I18N.en[key] != null ? I18N.en[key] : key);
  }
  /** Resolves a core message in the current language; "@key" arguments are translated first. */
  function t(m) {
    if (!m) return '';
    var args = (m.args || []).map(function (a) { return a.charAt(0) === '@' ? text(a.slice(1)) : a; });
    return text(m.key).replace(/\{(\d+)\}/g, function (all, i) { return args[i] != null ? args[i] : all; });
  }
  function tuningName(tn) {
    return tn.name.replace('double courses', text('tuning.doubleCourses'))
      .replace('standard', text('tuning.standard')).replace('extended', text('tuning.extended'));
  }
  function tuningLabel(tn) {
    return tuningName(tn) + ' · ' + tn.notes.slice().reverse().join(' ');
  }
  function messageText(entry) {
    if (entry.v) return text(entry.v.prefixKey) + (entry.v.n ? ' ' + entry.v.n : '') + ': ' + text(entry.v.vKey);
    return t(entry.m);
  }

  // ---- formatting -----------------------------------------------------------------------------

  function format(lbf) { return Workbench.convert(lbf, state.unit).toFixed(1); }
  function signed(lbf) { var s = Workbench.convert(lbf, state.unit).toFixed(1); return s.charAt(0) === '-' ? s : '+' + s; }
  function deltaTone(d) { return !d || d === '+0.0' || d === '-0.0' ? 'same' : d.charAt(0) === '+' ? 'up' : 'down'; }
  function scaleLabel(inches) { return String(inches) + '”'; }
  function isValid() { return Object.keys(state.inputErrors).length === 0 && bench.isValid(); }

  // ---- DOM helpers ----------------------------------------------------------------------------

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'className') e.className = attrs[k];
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  /** Rebuilds the options only when the list changed, so an open dropdown is not reset needlessly. */
  function fillSelect(sel, items, value) {
    var key = JSON.stringify(items);
    if (sel._key !== key) {
      sel.textContent = '';
      items.forEach(function (it) { sel.appendChild(el('option', { value: String(it[0]), text: it[1] })); });
      sel._key = key;
    }
    sel.value = value == null ? '' : String(value);
  }
  function packMarker(node, setId) {
    var c = catalog.packColor(setId);
    node.hidden = !c;
    if (c) {
      var title = t(msg('pack.title', '@' + c.colorKey));
      node.style.color = c.hex; node.title = title; node.setAttribute('aria-label', title);
    }
    return !!c;
  }
  function smallPack(setId) {
    var c = catalog.packColor(setId);
    if (!c) return null;
    var title = t(msg('pack.title', '@' + c.colorKey));
    var s = el('span', { className: 'pack small-pack', role: 'img', title: title, 'aria-label': title });
    s.style.color = c.hex; s.innerHTML = PACK_SVG;
    return s;
  }

  // ---- actions --------------------------------------------------------------------------------

  /** Runs one user action like a request: clears transient messages, reports core errors, re-renders. */
  function act(fn) {
    state.messages = [];
    try { fn(); } catch (e) {
      if (e instanceof Core.LabError) state.messages.push({ type: 'error', m: e.msg });
      else { state.messages.push({ type: 'error', m: { key: String(e && e.message || e), args: [] } }); if (window.console) console.error(e); }
    }
    render();
  }
  function clearRowErrors() {
    Object.keys(state.inputErrors).forEach(function (k) { if (k !== 'concertA') delete state.inputErrors[k]; });
  }
  /** Parses a numeric field; records a validation error (keeping the typed text) when it is invalid. */
  function readNumber(id, raw, min, max, v, optional) {
    var s = String(raw).trim();
    if (s === '' && optional) { delete state.inputErrors[id]; return { ok: true, value: null }; }
    var err = null;
    if (s === '') err = 'v.required';
    else if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) err = 'v.number';
    var n = Number(s);
    if (!err && (n < min || n > max)) err = v.vKey;
    if (err) { state.inputErrors[id] = { prefixKey: v.prefixKey, n: v.n, vKey: err }; return { ok: false }; }
    delete state.inputErrors[id];
    return { ok: true, value: n };
  }
  function resetMixerForCount() {
    state.split = Math.min(3, bench.count - 1);
    var all = bench.getAllSets();
    if (all.length) { state.trebleId = all[0].id; state.bassId = all[all.length - 1].id; }
    state.baseBrand = null; state.baseId = null; state.extras = [];
  }

  // ---- extended range: 6-string set + single strings ------------------------------------------

  function findSet(id) { return id != null && catalog.has(id) ? catalog.find(id) : null; }
  function wireLabel(set, number) {
    var w = set.strings[number - 1];
    var wound = w.construction === 'wound' || (w.construction == null && w.gaugeIn >= 0.020);
    return t(msg('ext.wire', number, Core.decimal(w.gaugeIn), wound ? '@ext.wound' : '@ext.plain'));
  }
  /** Keeps one entry per extra string; by default each comes from a set of the current brand that has that string. */
  function baseBrands() { return catalog.brands().filter(function (b) { return catalog.sets(b, 6).length > 0; }); }
  function sourceBrands() {
    var seen = {};
    bench.getSingleSources().forEach(function (s) { seen[s.brand] = true; });
    return Object.keys(seen).sort();
  }
  function sourcesOf(brand) { return bench.getSingleSources().filter(function (s) { return s.brand === brand; }); }
  function ensureExtend() {
    var brands = baseBrands();
    if (brands.indexOf(state.baseBrand) < 0) state.baseBrand = brands.indexOf(bench.brand) >= 0 ? bench.brand : (brands[0] || null);
    var own = state.baseBrand ? catalog.sets(state.baseBrand, 6) : [];
    if (!own.some(function (s) { return s.id === state.baseId; })) {
      state.baseId = own.some(function (s) { return s.id === Workbench.DEFAULT_SET; }) ? Workbench.DEFAULT_SET : own.length ? own[0].id : null;
    }
    var want = Workbench.extendable(bench.count) ? bench.count - 6 : 0, sources = bench.getSingleSources();
    state.extras = state.extras.slice(0, want);
    while (state.extras.length < want) {
      var number = 7 + state.extras.length;
      var pick = sources.filter(function (s) { return s.brand === bench.brand && s.stringCount === number; })[0] ||
        sources.filter(function (s) { return s.stringCount >= number; })[0] || sources[sources.length - 1];
      state.extras.push({ brand: pick ? pick.brand : null, setId: pick ? pick.id : null, pick: pick ? Math.min(number, pick.stringCount) : 1 });
    }
  }
  /** A new brand for an extra string picks that brand's first set that has the string, on its thickest string. */
  function extraBrandChanged(x, number) {
    var own = sourcesOf(x.brand);
    var s = own.filter(function (o) { return o.stringCount >= number; })[0] || own[0] || null;
    x.setId = s ? s.id : null; x.pick = s ? s.stringCount : 1;
  }
  function renderExtend() {
    var show = Workbench.extendable(bench.count);
    $('extendBox').hidden = !show;
    if (!show) return;
    ensureExtend();
    fillSelect($('extBaseBrand'), baseBrands().map(function (b) { return [b, b]; }), state.baseBrand);
    fillSelect($('extBase'), (state.baseBrand ? catalog.sets(state.baseBrand, 6) : []).map(function (s) { return [s.id, Core.setLabel(s)]; }), state.baseId);
    $('extBase').classList.toggle('with-pack', packMarker($('extBasePack'), state.baseId));
    var brandItems = sourceBrands().map(function (b) { return [b, b]; });
    var box = $('extRows');
    box.textContent = '';
    state.extras.forEach(function (x, k) {
      var number = 7 + k, set = findSet(x.setId);
      var brand = el('select', { 'data-k': String(k), 'data-role': 'brand', 'aria-label': text('setup.brand') + ' ' + number });
      fillSelect(brand, brandItems, x.brand);
      var from = el('select', { 'data-k': String(k), 'data-role': 'set', 'aria-label': text('ext.from') + ' ' + number });
      fillSelect(from, sourcesOf(x.brand).map(function (s) { return [s.id, Core.setLabel(s)]; }), x.setId);
      var mark = el('span', { 'class': 'pack in-select', role: 'img' });
      mark.innerHTML = PACK_SVG;
      from.classList.toggle('with-pack', packMarker(mark, x.setId));
      var which = el('select', { 'data-k': String(k), 'data-role': 'pick', 'aria-label': text('ext.which') + ' ' + number });
      var picks = [];
      if (set) for (var n = 1; n <= set.stringCount; n++) picks.push([n, wireLabel(set, n)]);
      fillSelect(which, picks, x.pick);
      box.appendChild(el('div', { 'class': 'extend-row' }, [
        el('span', { 'class': 'string-number', text: String(number) }),
        el('div', { 'class': 'field' }, [el('label', { text: text('setup.brand') }), brand]),
        el('div', { 'class': 'field' }, [el('label', { text: text('ext.from') }), el('div', { 'class': 'select-wrap' }, [from, mark])]),
        el('div', { 'class': 'field extend-pick' }, [el('label', { text: text('ext.which') }), which])
      ]));
    });
  }
  function saveCurrent() {
    var input = $('saveName');
    var name = input.value.trim() ? input.value : t(bench.label);
    if (Object.keys(state.inputErrors).length) throw Core.LabError(msg('error.fixBeforeCompare'));
    bench.recalculate();
    if (!bench.isValid()) throw Core.LabError(msg('error.fixBeforeCompare'));
    if (state.saved.length >= Workbench.MAX_SAVED) throw Core.LabError(msg('error.maxSaved', Workbench.MAX_SAVED));
    state.saved.push(bench.savedCopy(name));
    input.value = '';
    persistSaved();
  }
  function exportJson() {
    bench.recalculate();
    if (!isValid()) throw Core.LabError(msg('error.fixBeforeExport'));
    var data = bench.snapshot();
    data.name = t(bench.label);
    data.displayUnit = state.unit;
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = el('a', { href: url, download: 'tensora-setup.json' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function importText(raw) {
    var data;
    try { data = JSON.parse(raw); } catch (e) { throw Core.LabError(msg('error.importInvalid')); }
    bench.restore(data);
    state.inputErrors = {};
    if (data.displayUnit === 'kgf' || data.displayUnit === 'lb') { state.unit = data.displayUnit; storageSet(KEY_UNIT, state.unit); }
    var name = typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 60) : t(bench.label);
    state.messages.push({ type: 'info', m: msg('info.imported', name) });
  }
  function loadSavedSetup(index) {
    var s = state.saved[index];
    if (!s) return;
    bench.restore(s.setup);
    state.inputErrors = {};
    state.messages.push({ type: 'info', m: msg('info.loaded', s.name) });
  }

  // ---- rendering ------------------------------------------------------------------------------

  var rowsKey = null;

  function applyStaticText() {
    document.documentElement.lang = state.lang;
    document.title = text('app.title');
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (n) { n.textContent = text(n.getAttribute('data-i18n')); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-attr]'), function (n) {
      n.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
        var p = pair.split(':'); n.setAttribute(p[0], text(p[1]));
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.lang'), function (a) {
      var on = a.getAttribute('data-lang') === state.lang;
      a.classList.toggle('active', on);
      a.setAttribute('aria-current', on ? 'true' : 'false');
    });
  }

  function buildRows() {
    var tbody = $('rows');
    tbody.textContent = '';
    var notes = Workbench.notes();
    var allSets = bench.getAllSets();
    bench.rows.forEach(function (r) {
      var n = r.number;
      var note = el('select', { 'aria-label': text('strings.note') + ' ' + n, 'data-field': 'note', 'data-row': n });
      notes.forEach(function (x) { note.appendChild(el('option', { value: x, text: x })); });
      var gauge = el('input', { type: 'number', step: '0.0005', min: '0.005', max: '0.200', id: 'g-' + n, 'aria-label': text('strings.gauge') + ' ' + n, 'data-field': 'gauge', 'data-row': n });
      var scale = el('input', { type: 'number', step: '0.01', min: '15', max: '40', id: 's-' + n, 'aria-label': text('strings.scale') + ' ' + n, 'data-field': 'scale', 'data-row': n });
      var wound = el('input', { type: 'checkbox', 'aria-label': text('strings.wound') + ' ' + n, 'data-field': 'wound', 'data-row': n });
      var reading = el('div', { className: 'tension-reading' }, [el('strong'), el('div', { className: 'meter' }, [el('span')])]);
      tbody.appendChild(el('tr', { 'data-main': n }, [
        el('td', null, [el('span', { className: 'string-number', text: String(n) })]),
        el('td', null, [note]), el('td', null, [gauge]), el('td', null, [scale]), el('td', null, [wound]),
        el('td', { className: 'tension-cell' }, [reading])
      ]));
      tbody.appendChild(el('tr', { className: 'source-row', 'data-source': n }, [el('td'), el('td', { colspan: '4' }), el('td')]));
      if (state.advanced) {
        var from = el('select', { 'aria-label': text('strings.fromSet') + ' ' + n, 'data-field': 'source', 'data-row': n });
        from.appendChild(el('option', { value: '', text: text('strings.pickSet') }));
        allSets.forEach(function (s) { from.appendChild(el('option', { value: s.id, text: Core.setLabel(s) })); });
        var mass = el('input', { type: 'number', step: '0.001', id: 'm-' + n, placeholder: text('strings.massPlaceholder'), 'aria-label': text('strings.mass') + ' ' + n, 'data-field': 'mass', 'data-row': n });
        tbody.appendChild(el('tr', { className: 'advanced-row', 'data-adv': n }, [
          el('td'),
          el('td', { colspan: '3' }, [el('label', { text: text('strings.fromSet') }), from]),
          el('td', { colspan: '2' }, [el('label', { text: text('strings.mass') }), mass])
        ]));
      }
    });
  }

  function setInput(input, value) {
    if (state.inputErrors[input.id]) { input.classList.add('invalid'); return; }
    input.classList.remove('invalid');
    var v = value == null ? '' : String(value);
    if (input.value !== v) input.value = v;
  }

  function renderRows() {
    var key = [state.lang, state.advanced, bench.count, bench.getAllSets().map(function (s) { return s.id; }).join(',')].join('|');
    if (key !== rowsKey) { buildRows(); rowsKey = key; }
    var tbody = $('rows');
    bench.rows.forEach(function (r) {
      var n = r.number;
      var main = tbody.querySelector('[data-main="' + n + '"]');
      var q = function (f) { return main.querySelector('[data-field="' + f + '"]'); };
      q('note').value = r.note;
      setInput(q('gauge'), r.gauge);
      setInput(q('scale'), r.scale);
      q('wound').checked = r.wound;
      var tone = r.tension == null ? 'invalid' : r.tension > 30 ? 'high' : r.tension < 10 ? 'low' : 'normal';
      var reading = main.querySelector('.tension-reading');
      reading.className = 'tension-reading ' + tone;
      reading.querySelector('strong').textContent = r.tension == null ? '—' : format(r.tension);
      reading.querySelector('.meter span').style.width = (r.tension == null ? 0 : Math.min(100, r.tension / 35 * 100)).toFixed(1) + '%';

      var src = tbody.querySelector('[data-source="' + n + '"]');
      var info = src.children[1], link = src.children[2];
      info.textContent = '';
      var pack = smallPack(r.sourceId);
      if (pack) info.appendChild(pack);
      info.appendChild(el('span', { className: 'source-name', text: t(r.source()) }));
      info.appendChild(el('span', { className: 'source-method', text: text(r.method()) }));
      if (r.error) info.appendChild(el('span', { className: 'row-error', text: t(r.error) }));
      link.textContent = '';
      if (r.sourceUrl && /^https?:\/\//.test(r.sourceUrl))
        link.appendChild(el('a', { href: r.sourceUrl, target: '_blank', rel: 'noopener noreferrer', text: text('strings.sheet') }));

      var adv = tbody.querySelector('[data-adv="' + n + '"]');
      if (adv) {
        var from = adv.querySelector('[data-field="source"]');
        from.value = r.sourceId || '';
        if (from.selectedIndex < 0) from.value = '';
        setInput(adv.querySelector('[data-field="mass"]'), r.mass);
      }
    });
  }

  /** Tuning name of a set of notes (treble to bass), or "custom tuning" when it matches no catalog tuning. */
  function tuningOf(notes) {
    if (!notes) return '—';
    var tn = bench.tuningFor(notes);
    return tn ? tuningName(tn) : text('compare.customTuning');
  }
  /** One scale length, or the range of a multiscale build. */
  function scaleOf(scales) {
    if (!scales || !scales.length) return '—';
    var min = Math.min.apply(null, scales), max = Math.max.apply(null, scales);
    return min === max ? scaleLabel(min) : String(min) + '–' + scaleLabel(max);
  }
  function savedStrings(s) { return s.setup && Array.isArray(s.setup.strings) ? s.setup.strings : null; }
  function savedNotes(s) { var a = savedStrings(s); return a ? a.map(function (x) { return x.note; }) : null; }
  function savedScales(s) { var a = savedStrings(s); return a ? a.map(function (x) { return x.scaleIn; }) : null; }
  function renderCompare() {
    var panel = $('comparePanel');
    panel.hidden = state.saved.length === 0;
    if (panel.hidden) return;
    var table = $('compareTable');
    table.textContent = '';
    var valid = isValid();
    var rows = bench.rows;
    var head = el('tr', null, [el('th', { text: '#' }), el('th', { className: 'now-col' }, [
      el('span', { className: 'cmp-name', text: text('compare.current') }), el('span', { className: 'cmp-sub', text: bench.range() }),
      el('span', { className: 'cmp-sub cmp-tuning', text: tuningOf(rows.map(function (r) { return r.note; })) }),
      el('span', { className: 'cmp-sub', text: scaleOf(rows.map(function (r) { return r.scale; })) })])]);
    state.saved.forEach(function (s, i) {
      head.appendChild(el('th', null, [
        el('span', { className: 'cmp-name', title: s.name, text: s.name }),
        el('span', { className: 'cmp-sub', text: Core.gaugeRange(s.gaugesIn[0], s.gaugesIn[s.gaugesIn.length - 1]) }),
        el('span', { className: 'cmp-sub cmp-tuning', text: tuningOf(savedNotes(s)) }),
        el('span', { className: 'cmp-sub', text: scaleOf(savedScales(s)) }),
        el('span', { className: 'cmp-actions' }, [
          el('button', { type: 'button', className: 'link-button cmp-load', 'data-load': i, text: text('compare.load') }),
          el('button', { type: 'button', className: 'link-button cmp-remove', 'data-remove': i, text: text('compare.remove') })])
      ]));
    });
    table.appendChild(el('thead', null, [head]));
    var n = rows.length;
    state.saved.forEach(function (s) { n = Math.max(n, s.gaugesIn.length); });
    var body = el('tbody');
    for (var k = 1; k <= n; k++) {
      var cur = rows[k - 1];
      var tr = el('tr', null, [
        el('td', null, [el('span', { className: 'string-number', text: String(k) })]),
        el('td', { className: 'now-col' }, [
          el('strong', { text: valid && cur ? format(cur.tension) : '—' }),
          el('small', { text: cur ? Core.shorthand(cur.gauge) + ' · ' + cur.note : '' })])
      ]);
      state.saved.forEach(function (s) {
        var has = k <= s.gaugesIn.length, notes = savedNotes(s);
        var d = valid && has && cur ? signed(cur.tension - s.tensionsLbf[k - 1]) : '';
        tr.appendChild(el('td', null, [
          el('strong', { text: has ? format(s.tensionsLbf[k - 1]) : '—' }),
          el('small', { text: has ? Core.shorthand(s.gaugesIn[k - 1]) + (notes && notes[k - 1] ? ' · ' + notes[k - 1] : '') : '' }),
          el('span', { className: 'delta ' + deltaTone(d), text: d })]));
      });
      body.appendChild(tr);
    }
    table.appendChild(body);
    var foot = el('tr', null, [el('td', { text: 'Σ' }), el('td', { className: 'now-col' }, [el('strong', { text: valid ? format(bench.total()) : '—' })])]);
    state.saved.forEach(function (s) {
      var d = valid ? signed(bench.total() - s.totalLbf) : '—';
      foot.appendChild(el('td', null, [el('strong', { text: format(s.totalLbf) }), el('span', { className: 'delta ' + deltaTone(d), text: d })]));
    });
    table.appendChild(el('tfoot', null, [foot]));
  }

  function renderMessages() {
    var box = $('messages');
    var list = state.messages.slice();
    Object.keys(state.inputErrors).forEach(function (id) { list.push({ type: 'error', v: state.inputErrors[id] }); });
    box.textContent = '';
    list.forEach(function (m) { box.appendChild(el('li', { text: messageText(m) })); });
    box.hidden = list.length === 0;
    box.classList.toggle('info', list.length > 0 && list.every(function (m) { return m.type === 'info'; }));
  }

  function render() {
    applyStaticText();
    var valid = isValid();

    // Setup
    fillSelect($('count'), Workbench.COUNTS.map(function (c) { return [c, String(c)]; }), bench.count);
    fillSelect($('brand'), bench.getBrands().map(function (b) { return [b, b]; }), bench.brand);
    var sets = bench.getSets();
    var setSel = $('set');
    fillSelect(setSel, sets.map(function (s) { return [s.id, Core.setLabel(s)]; }), bench.setId);
    if (bench.setId == null) setSel.selectedIndex = -1;
    setSel.disabled = sets.length === 0;
    $('noSet').hidden = sets.length > 0;
    setSel.classList.toggle('with-pack', packMarker($('setPack'), bench.setId));
    var tunings = bench.getTunings();
    fillSelect($('tuning'), tunings.map(function (tn) { return [tn.id, tuningLabel(tn)]; }), bench.tuningId);
    $('tuning').disabled = tunings.length === 0;
    // One dropdown for both modes: "s:25.5" is one scale length, "m:25.5-27" a fanned (multiscale) layout.
    var scales = SCALES.slice();
    if (scales.indexOf(bench.scale) < 0) { scales.push(bench.scale); scales.sort(function (a, b) { return a - b; }); }
    var fans = Workbench.FAN_PRESETS.map(function (f) { return f[0] + '-' + f[1]; });
    var fanNow = bench.trebleScale + '-' + bench.bassScale;
    if (fans.indexOf(fanNow) < 0) fans.push(fanNow);
    var choices = scales.map(function (s) { return ['s:' + s, scaleLabel(s)]; }).concat(fans.map(function (k) {
      var p = k.split('-');
      return ['m:' + k, t(msg('scale.multi', p[0] + '–' + scaleLabel(Number(p[1]))))];
    }));
    fillSelect($('scale'), choices, bench.multiscale ? 'm:' + fanNow : 's:' + bench.scale);
    if (document.activeElement !== $('fanTreble') && document.activeElement !== $('fanBass')) {
      $('fanTreble').value = String(bench.trebleScale); $('fanBass').value = String(bench.bassScale);
    }
    setInput($('concertA'), bench.concertA);

    // Strings
    $('range').textContent = bench.range();
    renderRows();
    $('extreme').checked = bench.extreme;
    $('advanced').checked = state.advanced;

    // Mixer
    var all = bench.getAllSets();
    var ids = all.map(function (s) { return s.id; });
    if (all.length) {
      if (ids.indexOf(state.trebleId) < 0) state.trebleId = ids[0];
      if (ids.indexOf(state.bassId) < 0) state.bassId = ids[ids.length - 1];
    }
    var items = all.map(function (s) { return [s.id, Core.setLabel(s)]; });
    fillSelect($('treble'), items, state.trebleId);
    fillSelect($('bass'), items, state.bassId);
    $('treble').disabled = $('bass').disabled = $('mixApply').disabled = all.length === 0;
    packMarker($('treblePack'), all.length ? state.trebleId : null);
    packMarker($('bassPack'), all.length ? state.bassId : null);
    var splits = [];
    for (var i = 1; i < bench.count; i++) splits.push([i, String(i)]);
    if (state.split >= bench.count) state.split = bench.count - 1;
    fillSelect($('split'), splits, state.split);

    renderExtend();

    // Summary
    Array.prototype.forEach.call(document.querySelectorAll('.unit-label'), function (n) { n.textContent = state.unit; });
    Array.prototype.forEach.call(document.querySelectorAll('input[name=unit]'), function (n) { n.checked = n.value === state.unit; });
    $('total').textContent = valid ? format(bench.total()) : '—';
    $('average').textContent = valid ? format(bench.average()) : '—';
    $('label').textContent = t(bench.label);
    $('refHz').textContent = String(bench.concertA);
    $('estimated').textContent = t(msg('summary.estimated', bench.estimates(), bench.count));
    $('export').disabled = !valid;
    var canSave = state.saved.length < Workbench.MAX_SAVED;
    $('saveName').disabled = !canSave;
    $('remember').disabled = !valid || !canSave;
    $('catalogSize').textContent = String(catalog.size());

    renderCompare();
    renderMessages();
  }

  // ---- events ---------------------------------------------------------------------------------

  function on(id, type, fn) { $(id).addEventListener(type, fn); }

  function bind() {
    Array.prototype.forEach.call(document.querySelectorAll('.lang'), function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var lang = a.getAttribute('data-lang');
        if (LANGS.indexOf(lang) < 0) return;
        state.lang = lang; storageSet(KEY_LANG, lang);
        render();
      });
    });
    on('count', 'change', function (e) {
      act(function () { clearRowErrors(); bench.count = parseInt(e.target.value, 10); bench.changeCount(); resetMixerForCount(); });
    });
    on('brand', 'change', function (e) { act(function () { clearRowErrors(); bench.brand = e.target.value; bench.changeBrand(); }); });
    on('set', 'change', function (e) { act(function () { clearRowErrors(); bench.setId = e.target.value; bench.loadSet(); }); });
    on('tuning', 'change', function (e) { act(function () { bench.tuningId = e.target.value; bench.applyTuning(); }); });
    on('scale', 'change', function (e) {
      var v = e.target.value;
      act(function () {
        clearRowErrors();
        if (v.indexOf('m:') === 0) { var p = v.slice(2).split('-'); bench.applyFan(Number(p[0]), Number(p[1])); }
        else { bench.scale = Number(v.slice(2)); bench.applyScale(); }
      });
    });
    on('concertA', 'change', function (e) {
      act(function () {
        var r = readNumber('concertA', e.target.value, 400, 480, { prefixKey: 'field.concertA', vKey: 'v.concertA' });
        if (r.ok) bench.concertA = r.value;
        bench.recalculate();
      });
    });
    on('extreme', 'change', function (e) { act(function () { bench.extreme = e.target.checked; bench.recalculate(); }); });
    on('advanced', 'change', function (e) { act(function () { state.advanced = e.target.checked; }); });

    $('rows').addEventListener('change', function (e) {
      var target = e.target, field = target.getAttribute('data-field');
      var n = parseInt(target.getAttribute('data-row'), 10);
      if (!field || !n) return;
      act(function () {
        var r = bench.row(n), res;
        var v = { prefixKey: 'string', n: n };
        if (field === 'note') r.note = target.value;
        else if (field === 'wound') r.wound = target.checked;
        else if (field === 'gauge') { v.vKey = 'v.gauge'; res = readNumber(target.id, target.value, 0.005, 0.200, v); if (res.ok) r.gauge = res.value; }
        else if (field === 'scale') { v.vKey = 'v.scale'; res = readNumber(target.id, target.value, 15, 40, v); if (res.ok) r.scale = res.value; }
        else if (field === 'mass') { v.vKey = 'v.mass'; res = readNumber(target.id, target.value, 0.001, 100, v, true); if (res.ok) r.mass = res.value; }
        else if (field === 'source') {
          if (target.value) { delete state.inputErrors['g-' + n]; delete state.inputErrors['m-' + n]; bench.applySource(n, target.value); return; }
        }
        bench.recalculate();
      });
    });

    on('fanApply', 'click', function () {
      act(function () {
        var a = readNumber('fanTreble', $('fanTreble').value, 15, 40, { prefixKey: 'field.fanTreble', vKey: 'v.scale' });
        var b = readNumber('fanBass', $('fanBass').value, 15, 40, { prefixKey: 'field.fanBass', vKey: 'v.scale' });
        // Multiscale inputs are validated per click only: report and drop the error right away.
        ['fanTreble', 'fanBass'].forEach(function (id) {
          if (state.inputErrors[id]) { state.messages.push({ type: 'error', v: state.inputErrors[id] }); delete state.inputErrors[id]; }
        });
        $('fanTreble').classList.toggle('invalid', !a.ok);
        $('fanBass').classList.toggle('invalid', !b.ok);
        if (a.ok && b.ok) { clearRowErrors(); bench.applyFan(a.value, b.value); }
      });
    });
    on('treble', 'change', function (e) { act(function () { state.trebleId = e.target.value; }); });
    on('bass', 'change', function (e) { act(function () { state.bassId = e.target.value; }); });
    on('split', 'change', function (e) { act(function () { state.split = parseInt(e.target.value, 10); }); });
    on('mixApply', 'click', function () { act(function () { clearRowErrors(); bench.mix(state.trebleId, state.bassId, state.split); }); });
    on('extBaseBrand', 'change', function (e) { state.baseBrand = e.target.value; state.baseId = null; render(); });
    on('extBase', 'change', function (e) { state.baseId = e.target.value; render(); });
    on('extRows', 'change', function (e) {
      var k = parseInt(e.target.getAttribute('data-k'), 10), x = state.extras[k];
      if (!x) return;
      if (e.target.getAttribute('data-role') === 'brand') { x.brand = e.target.value; extraBrandChanged(x, 7 + k); }
      else if (e.target.getAttribute('data-role') === 'set') {
        // A newly chosen source set starts on its thickest string, the usual donor for a low 7th or 8th.
        x.setId = e.target.value;
        var s = findSet(x.setId); x.pick = s ? s.stringCount : 1;
      } else x.pick = parseInt(e.target.value, 10);
      render();
    });
    on('extApply', 'click', function () {
      act(function () {
        clearRowErrors();
        bench.extendFromSix(state.baseId, state.extras.map(function (x) { return { setId: x.setId, number: x.pick }; }));
      });
    });
    on('recipe', 'click', function () {
      act(function () {
        clearRowErrors();
        bench.example();
        state.trebleId = 'ernieball-P02225'; state.bassId = 'ernieball-P02220'; state.split = 3;
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('input[name=unit]'), function (n) {
      n.addEventListener('change', function () {
        act(function () { state.unit = n.value === 'kgf' ? 'kgf' : 'lb'; storageSet(KEY_UNIT, state.unit); });
      });
    });
    on('export', 'click', function () { act(exportJson); });
    on('import', 'click', function () { $('importFile').click(); });
    on('importFile', 'change', function (e) {
      var file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      if (file.size > 1024 * 1024) { act(function () { throw Core.LabError(msg('error.importInvalid')); }); return; }
      var reader = new FileReader();
      reader.onload = function () { act(function () { importText(String(reader.result)); }); };
      reader.onerror = function () { act(function () { throw Core.LabError(msg('error.importInvalid')); }); };
      reader.readAsText(file);
    });
    on('remember', 'click', function () { act(saveCurrent); });
    on('saveName', 'keydown', function (e) { if (e.key === 'Enter' && !$('remember').disabled) { e.preventDefault(); act(saveCurrent); } });
    on('clearSaved', 'click', function () { act(function () { state.saved = []; persistSaved(); }); });
    $('compareTable').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-remove')) {
        var i = parseInt(b.getAttribute('data-remove'), 10);
        act(function () { state.saved.splice(i, 1); persistSaved(); });
      } else if (b.hasAttribute('data-load')) {
        var j = parseInt(b.getAttribute('data-load'), 10);
        act(function () { loadSavedSetup(j); });
      }
    });
  }

  // ---- start ----------------------------------------------------------------------------------

  var lang = (function(){ try { return new URLSearchParams(location.search).get('lang'); } catch (e) { return null; } })() || storageGet(KEY_LANG);
  if (LANGS.indexOf(lang) >= 0) state.lang = lang;
  if (storageGet(KEY_UNIT) === 'kgf') state.unit = 'kgf';
  state.saved = loadSaved();
  bind();
  render();
}());
