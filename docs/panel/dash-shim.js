// Minimal runtime for the panel on GitHub Pages.
// Provides window.dash: data(), calc(), draw(), setLink(), colors.
// Data files are read from ../data/panel/ (built by pipeline/panel.py).
(function () {
  const BASE = document.documentElement.getAttribute('data-panel-base') || '../data/panel/';
  const FILES = {
    indicators: 'indicators.json', scenarios: 'scenarios.json', pyramids: 'pyramids.json', classes: 'classes.json',
    degurba: 'degurba.json', concentration: 'concentration.json', grid: 'degurba_grid.json', quality: 'quality.json',
    geo: 'municipalities.json'
  };
  const store = {}, calcs = {}, calcCache = {}, draws = {};
  let pending = false;

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; runAll(); });
  }

  function load(id) {
    if (!FILES[id]) { store[id] = { status: 'missing', data: [], message: 'Burim i panjohur: ' + id }; return; }
    store[id] = { status: 'loading', data: [] };
    fetch(BASE + FILES[id])
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((j) => { store[id] = { status: 'ok', data: Array.isArray(j.rows) ? j.rows : j, meta: j.meta }; schedule(); })
      .catch((e) => { store[id] = { status: 'error', data: [], message: e.message }; schedule(); });
  }

  function calcData(id) {
    const c = calcs[id];
    const ins = c.inputs.map((i) => dash.data(i));
    const bad = ins.find((s) => s.status !== 'ok');
    if (bad) return { status: bad.status === 'loading' ? 'loading' : 'error', data: null };
    if (!calcCache[id]) {
      try { calcCache[id] = { status: 'ok', data: c.fn(...ins.map((s) => s.data)) }; }
      catch (e) { calcCache[id] = { status: 'error', data: null, message: e.message }; }
    }
    return calcCache[id];
  }

  function runOne(name, el) {
    if (el.closest('[hidden]')) return;
    try { draws[name](el); } catch (e) { console.error('[panel] ' + name, e); }
  }

  function runAll() {
    document.querySelectorAll('[data-draw]').forEach((el) => {
      const n = el.getAttribute('data-draw');
      if (draws[n]) runOne(n, el);
    });
  }

  window.dash = {
    colors: ['var(--kp-s0)', 'var(--kp-s1)', 'var(--kp-s2)', 'var(--kp-s3)', 'var(--kp-s4)', 'var(--kp-s5)'],
    data(id) {
      if (calcs[id]) return calcData(id);
      if (!store[id]) load(id);
      return store[id];
    },
    calc(id, opts) { calcs[id] = opts; },
    draw(name, fn) {
      if (typeof fn === 'function') { draws[name] = fn; return; }
      if (fn && typeof fn === 'object' && fn.update) { draws[name] = (el) => fn.update(el, el.__made || (el.__made = fn.mount ? fn.mount(el) : null)); return; }
      document.querySelectorAll(`[data-draw="${name}"]`).forEach((el) => draws[name] && runOne(name, el));
    },
    onData(fn) { fn(); },
    setLink(id) { try { history.replaceState(null, '', '#' + id); } catch (e) { /* ignore */ } },
    params() { return {}; }
  };

  // Redraw when a tab is shown, when the window resizes, and once all scripts have run.
  new MutationObserver(schedule).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(runAll, 150); });
  window.addEventListener('load', runAll);
  window.addEventListener('beforeprint', runAll);
})();
