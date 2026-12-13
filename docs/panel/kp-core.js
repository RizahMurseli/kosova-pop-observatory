// Core: state, formatting, calcs, tabs, controls, shared chart helpers.
(function () {
  const KP = (window.KP = window.KP || {});
  KP.state = {
    year: 2025, metric: 'dendesia', gridKey: 'Global2 2025',
    cmpA: 'M27', cmpB: 'M28', cmpC: 'M04', cmpMetric: 'popullsia', rankYear: 2025,
    ageUnit: 'XK', ageA: 2015, ageB: 2030, scenUnit: 'XK',
    classKey: 'degurba_2025', q: '', sortKey: 'pop_2025', sortDir: -1, secUnit: 'XK'
  };
  const NUMKEYS = { year: 1, rankYear: 1, ageA: 1, ageB: 1 };

  // ---- palette from the dashboard's series colours ----
  const C = (dash.colors && dash.colors.length ? dash.colors : ['#2a6fdb', '#1f9e89', '#e07a1f', '#c2417a', '#7a5af5', '#8c6d1f']);
  KP.col = (i) => C[i % C.length];
  KP.SCOL = { Global2: 'var(--color-fg)', SSP1: KP.col(1), SSP2: KP.col(2), SSP3: KP.col(3), SSP4: KP.col(4), SSP5: KP.col(5) };
  document.querySelectorAll('.kp').forEach((root) => {
    for (let i = 0; i < 6; i++) root.style.setProperty('--kp-c' + i, KP.col(i));
  });

  // ---- number formats (Albanian: 1.234.567 and 12,3) ----
  const loc = d3.formatLocale({ decimal: ',', thousands: '.', grouping: [3], currency: ['', ' €'], minus: '−' });
  KP.fInt = loc.format(',.0f');
  KP.f1 = loc.format(',.1f');
  KP.f2 = loc.format(',.2f');
  KP.fPct = (v) => (v > 0 ? '+' : '') + loc.format(',.1f')(v) + '%';
  KP.fShort = (v) => {
    const a = Math.abs(v);
    if (a >= 1e6) return loc.format(',.2f')(v / 1e6) + ' mln';
    if (a >= 1e4) return loc.format(',.1f')(v / 1e3) + ' mijë';
    return loc.format(',.0f')(v);
  };
  KP.fmt = (kind, v) => {
    if (v === null || v === undefined || v === '' || Number.isNaN(+v)) return '—';
    v = +v;
    return kind === 'int' ? KP.fInt(v) : kind === 'f1' ? KP.f1(v) : kind === 'f2' ? KP.f2(v)
      : kind === 'pct' ? KP.fPct(v) : kind === 'short' ? KP.fShort(v) : KP.f1(v);
  };

  KP.METRICS = {
    popullsia: { l: 'Popullsia', f: 'int', ax: 'short' },
    dendesia: { l: 'Dendësia (banorë/km²)', f: 'f1', log: true },
    ndryshimi_nga_2015_pct: { l: 'Ndryshimi nga 2015 (%)', f: 'pct', div: true },
    ndryshimi_vjetor_pct: { l: 'Ndryshimi vjetor (%)', f: 'pct', div: true },
    mosha_mesatare: { l: 'Mosha mesatare (vjeç)', f: 'f1' },
    p0_14_pct: { l: '0–14 vjeç (%)', f: 'f1' },
    p15_64_pct: { l: '15–64 vjeç (%)', f: 'f1' },
    p65_pct: { l: '65+ vjeç (%)', f: 'f1' },
    p80_pct: { l: '80+ vjeç (%)', f: 'f2' },
    varesia_totale: { l: 'Raporti i varësisë', f: 'f1' },
    varesia_rinore: { l: 'Varësia rinore', f: 'f1' },
    varesia_pleqerise: { l: 'Varësia e pleqërisë', f: 'f1' },
    indeksi_plakjes: { l: 'Indeksi i plakjes', f: 'f1' },
    raporti_gjinor: { l: 'Meshkuj për 100 femra', f: 'f1' },
    raporti_femije_gra: { l: 'Fëmijë 0–4 për 1.000 gra 15–49', f: 'int' },
    m2_banuar_per_banor: { l: 'Sipërfaqe e banuar për banor (m²)', f: 'int' }
  };
  KP.COUNTS = {
    popullsia: 'Popullsia', n0_4: 'Fëmijë 0–4 (parashkollor)', n5_14: 'Fëmijë 5–14 (shkollor)', n15_19: 'Të rinj 15–19 (shkolla e mesme)',
    n15_24: 'Të rinj 15–24', n15_64: 'Mosha e punës 15–64', gra_15_49: 'Gra 15–49', n65: 'Të moshuar 65+', n80: 'Të moshuar 80+'
  };

  // ---- calcs (live, visible in Sources) ----
  dash.calc('nat_range', {
    inputs: ['scenarios'],
    title: 'Diapazoni i skenarëve 2100 (Kosova)',
    description: 'Vlera më e ulët dhe më e lartë e popullsisë kombëtare në 2100 ndër SSP1–5.',
    fn: (scenarios) => {
      const r = scenarios.filter((d) => d.id === 'XK' && +d.viti === 2100 && d.skenari !== 'Global2');
      if (!r.length) return [];
      const lo = r.reduce((a, b) => (+b.popullsia < +a.popullsia ? b : a));
      const hi = r.reduce((a, b) => (+b.popullsia > +a.popullsia ? b : a));
      return [{ min_2100: +lo.popullsia, min_skenari: lo.skenari, max_2100: +hi.popullsia, max_skenari: hi.skenari }];
    }
  });
  dash.calc('class_dist', {
    inputs: ['classes'],
    title: 'Shpërndarja e komunave sipas klasifikimeve',
    description: 'Për çdo klasifikim dhe klasë: numri i komunave dhe popullsia 2025.',
    fn: (classes) => {
      const keys = ['degurba_2025', 'klasa_madhesise', 'klasa_dendesise', 'klasa_rritjes', 'faza_plakjes_OKB', 'tipi_sundbarg', 'sdg1131_klasa', 'rajoni'];
      const tot = classes.reduce((s, d) => s + +d.pop_2025, 0);
      const out = [];
      keys.forEach((k) => {
        const g = new Map();
        classes.forEach((d) => {
          const c = g.get(d[k]) || { klasifikimi: k, klasa: d[k], komuna_nr: 0, popullsia_2025: 0, komunat: [] };
          c.komuna_nr += 1; c.popullsia_2025 += +d.pop_2025; c.komunat.push(d.komuna);
          g.set(d[k], c);
        });
        g.forEach((c) => { c.pjesa_pct = Math.round((c.popullsia_2025 / tot) * 1000) / 10; c.komunat = c.komunat.join(', '); out.push(c); });
      });
      return out;
    }
  });
  dash.calc('changes', {
    inputs: ['indicators'],
    title: 'Ndryshimi 2025 → 2030 i grupeve të popullsisë',
    description: 'Për çdo njësi dhe grup: vlera 2025, vlera 2030 dhe ndryshimi në përqindje (WorldPop Global2).',
    fn: (indicators) => {
      const fields = ['popullsia', 'n0_4', 'n5_14', 'n15_19', 'n15_24', 'n15_64', 'gra_15_49', 'n65', 'n80'];
      const by = new Map();
      indicators.forEach((d) => { if (+d.viti === 2025 || +d.viti === 2030) by.set(d.id + '|' + d.viti, d); });
      const out = [];
      by.forEach((d, k) => {
        if (+d.viti !== 2025) return;
        const e = by.get(d.id + '|2030');
        if (!e) return;
        fields.forEach((f) => out.push({ id: d.id, emri: d.emri, grupi: f, v2025: +d[f], v2030: +e[f], ndryshimi_pct: Math.round(((+e[f] / +d[f]) - 1) * 1000) / 10 }));
      });
      return out;
    }
  });

  // ---- helpers ----
  KP.rows = (id) => { const s = dash.data(id); return s.status === 'ok' ? s.data : null; };
  KP.status = (id) => dash.data(id).status;
  KP.where = (str) => {
    const out = [];
    (str || '').split('&').forEach((p) => { if (!p) return; const i = p.indexOf('='); out.push([decodeURIComponent(p.slice(0, i)), decodeURIComponent(p.slice(i + 1))]); });
    return out;
  };
  KP.find = (rows, conds) => rows.find((r) => conds.every(([k, v]) => String(r[k]) === v));
  KP.unitName = (id) => {
    const r = KP.rows('indicators');
    const f = r && r.find((d) => d.id === id);
    return f ? f.emri : id;
  };
  KP.redraw = (names) => (names || '').split(/\s+/).forEach((n) => n && dash.draw(n));
  KP.dash = (el, msg) => { el.replaceChildren(); el.textContent = msg || '—'; };
  KP.fail = (el, ids) => {
    const bad = ids.find((i) => KP.status(i) === 'error');
    if (bad) { el.replaceChildren(); const p = document.createElement('p'); p.className = 'kp-err'; p.textContent = 'Të dhënat nuk u ngarkuan për këtë pjesë.'; el.appendChild(p); return true; }
    return false;
  };
  KP.unskel = (el) => el.classList.remove('dash-skeleton');

  // tooltip inside a drawing element
  KP.tip = (el) => {
    let t = el.querySelector(':scope > .kp-tip');
    if (!t) { t = document.createElement('div'); t.className = 'kp-tip'; el.appendChild(t); }
    return {
      show(ev, lines) {
        t.replaceChildren();
        lines.forEach((ln, i) => {
          const d = document.createElement('div');
          if (ln.color) { const s = document.createElement('span'); s.className = 'kp-tsw'; s.style.background = ln.color; d.appendChild(s); }
          if (i === 0 && !ln.color) { const b = document.createElement('b'); b.textContent = ln.text; d.appendChild(b); }
          else d.appendChild(document.createTextNode(ln.text));
          t.appendChild(d);
        });
        const r = el.getBoundingClientRect();
        let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
        t.style.opacity = 1;
        const tw = t.offsetWidth, th = t.offsetHeight;
        if (x + tw > r.width) x = Math.max(0, ev.clientX - r.left - tw - 14);
        if (y + th > r.height) y = Math.max(0, ev.clientY - r.top - th - 10);
        t.style.left = x + 'px'; t.style.top = y + 'px';
      },
      hide() { t.style.opacity = 0; }
    };
  };

  // measure the widest label for margins
  KP.textW = (svg, texts) => {
    const t = svg.append('text').attr('visibility', 'hidden');
    let w = 0;
    texts.forEach((s) => { t.text(s); w = Math.max(w, t.node().getComputedTextLength()); });
    t.remove();
    return w;
  };

  // Generic multi-series line chart. series: [{name, color, dash, values:[{x,y}], width}]
  KP.lineChart = (el, series, o) => {
    o = o || {};
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), H = o.height || Math.max(260, Math.min(380, W * 0.5));
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', o.label || 'Grafik');
    const all = series.flatMap((s) => s.values).filter((v) => v.y !== null && !Number.isNaN(v.y));
    if (!all.length) { KP.dash(el, 'Nuk ka të dhëna.'); return; }
    const yf = o.yFmt || KP.fShort;
    let yd = d3.extent(all, (d) => d.y);
    if (o.zero && yd[0] > 0) yd[0] = 0;
    const pad = (yd[1] - yd[0]) * 0.08 || Math.abs(yd[1]) * 0.1 || 1;
    yd = [o.zero && yd[0] === 0 ? 0 : yd[0] - pad, yd[1] + pad];
    const y = d3.scaleLinear().domain(yd).nice(5);
    const lw = KP.textW(svg, y.ticks(5).map(yf));
    const m = { t: 10, r: 14, b: 26, l: lw + 12 };
    y.range([H - m.b, m.t]);
    const xd = d3.extent(all, (d) => d.x);
    const x = d3.scaleLinear().domain(xd).range([m.l, W - m.r]);
    svg.append('g').attr('class', 'kp-grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(''));
    svg.append('g').attr('class', 'kp-axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(yf).tickSizeOuter(0));
    const nx = Math.max(2, Math.min(o.xTicks || 10, Math.floor((W - m.l - m.r) / 52)));
    svg.append('g').attr('class', 'kp-axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(nx).tickFormat(d3.format('d')).tickSizeOuter(0));
    if (o.ref !== undefined && y.domain()[0] < o.ref && y.domain()[1] > o.ref) {
      svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(o.ref)).attr('y2', y(o.ref)).style('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '4 3');
    }
    if (o.vline) {
      svg.append('line').attr('x1', x(o.vline)).attr('x2', x(o.vline)).attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '3 3');
    }
    const line = d3.line().defined((d) => d.y !== null && !Number.isNaN(d.y)).x((d) => x(d.x)).y((d) => y(d.y));
    series.forEach((s) => {
      svg.append('path').datum(s.values).attr('fill', 'none').style('stroke', s.color).attr('stroke-width', s.width || 2)
        .attr('stroke-dasharray', s.dash || null).attr('d', line);
      if (s.dots) svg.append('g').selectAll('circle').data(s.values).join('circle').attr('cx', (d) => x(d.x)).attr('cy', (d) => y(d.y)).attr('r', 2.5).style('fill', s.color);
    });
    (o.points || []).forEach((p) => {
      svg.append('circle').attr('cx', x(p.x)).attr('cy', y(p.y)).attr('r', 5).style('fill', 'var(--color-panel)').style('stroke', p.color || 'var(--color-fg)').attr('stroke-width', 2);
    });
    // hover
    const tip = KP.tip(el);
    const xs = Array.from(new Set(all.map((d) => d.x))).sort((a, b) => a - b);
    const rule = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-axis)').attr('opacity', 0);
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const [px] = d3.pointer(ev);
        const xv = xs[d3.minIndex(xs, (v) => Math.abs(x(v) - px))];
        rule.attr('x1', x(xv)).attr('x2', x(xv)).attr('opacity', 1);
        const lines = [{ text: String(xv) }];
        series.forEach((s) => { const v = s.values.find((d) => d.x === xv); if (v && v.y !== null) lines.push({ color: s.color, text: `${s.name}: ${(o.tipFmt || yf)(v.y)}` }); });
        (o.points || []).forEach((p) => { if (p.x === xv) lines.push({ color: p.color || 'var(--color-fg)', text: `${p.name}: ${(o.tipFmt || yf)(p.y)}` }); });
        tip.show(ev, lines);
      })
      .on('pointerleave', () => { rule.attr('opacity', 0); tip.hide(); });
    if (o.legend !== false) {
      const lg = document.createElement('div'); lg.className = 'kp-legend';
      series.concat((o.points || []).map((p) => ({ name: p.name, color: p.color || 'var(--color-fg)', point: true }))).forEach((s) => {
        const it = document.createElement('span'); const sw = document.createElement('span');
        sw.className = s.point ? 'kp-lbox' : 'kp-lsw'; sw.style.background = s.point ? 'transparent' : s.color;
        if (s.point) sw.style.border = `2px solid ${s.color}`; else if (s.dash) sw.style.opacity = 0.7;
        it.appendChild(sw); it.appendChild(document.createTextNode(s.name)); lg.appendChild(it);
      });
      el.appendChild(lg);
    }
    KP.unskel(el);
  };

  // ---- generic single-value drawing: reads its own mark ----
  dash.draw('val', (el) => {
    const id = el.getAttribute('data-source'), f = el.getAttribute('data-field');
    const s = dash.data(id);
    if (s.status !== 'ok') { if (s.status !== 'loading') KP.unskel(el); el.textContent = '—'; return; }
    const rows = Array.isArray(s.data) ? s.data : [];
    let row = null;
    if (el.hasAttribute('data-row')) row = rows[+el.getAttribute('data-row')];
    else row = KP.find(rows, KP.where(el.getAttribute('data-where')));
    el.textContent = row ? KP.fmt(el.getAttribute('data-fmt'), row[f]) : '—';
    KP.unskel(el);
  });

  dash.draw('yearlabel', (el) => { el.textContent = String(KP.state.year); });

  // ---- unit selects (choices from data) ----
  dash.draw('unitsel', (sel) => {
    const rows = KP.rows('indicators');
    const key = sel.getAttribute('data-key');
    if (!rows) { sel.replaceChildren(new Option('…', '')); return; }
    const seen = new Map();
    rows.forEach((d) => { if (!seen.has(d.id)) seen.set(d.id, d); });
    const nat = [...seen.values()].filter((d) => d.nivel === 'vend');
    const reg = [...seen.values()].filter((d) => d.nivel === 'rajon').sort((a, b) => a.emri.localeCompare(b.emri, 'sq'));
    const mun = [...seen.values()].filter((d) => d.nivel === 'komunë').sort((a, b) => a.emri.localeCompare(b.emri, 'sq'));
    const grp = (label, arr, pre) => { const g = document.createElement('optgroup'); g.label = label; arr.forEach((d) => g.appendChild(new Option((pre || '') + d.emri, d.id))); return g; };
    sel.replaceChildren(...nat.map((d) => new Option(d.emri + ' (gjithsej)', d.id)), grp('Rajonet', reg, 'Rajoni '), grp('Komunat', mun));
    sel.value = KP.state[key];
    sel.onchange = () => { KP.state[key] = sel.value; KP.redraw(sel.getAttribute('data-redraw')); };
  });

  // ---- static controls: listen only ----
  document.querySelectorAll('.kp-ctl').forEach((c) => {
    const ev = c.type === 'range' || c.type === 'search' ? 'input' : 'change';
    c.addEventListener(ev, () => {
      const k = c.getAttribute('data-key');
      KP.state[k] = NUMKEYS[k] ? +c.value : c.value;
      KP.redraw(c.getAttribute('data-redraw'));
    });
  });

  // ---- tabs ----
  const tabs = Array.from(document.querySelectorAll('.kp-tab'));
  const secs = () => Array.from(document.querySelectorAll('.kp-sec'));
  KP.openTab = (id, link) => {
    if (!secs().some((s) => s.id === id)) return;
    secs().forEach((s) => { s.hidden = s.id !== id; });
    tabs.forEach((tab) => {
      const selected = tab.dataset.tab === id;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    if (link !== false) dash.setLink(id);
  };
  tabs.forEach((tab, index) => {
    const id = tab.dataset.tab;
    tab.id = `tab-${id}`;
    tab.setAttribute('aria-controls', id);
    document.getElementById(id).setAttribute('aria-labelledby', tab.id);
    tab.addEventListener('click', () => KP.openTab(id));
    tab.addEventListener('keydown', (event) => {
      const positions = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 };
      if (!Object.hasOwn(positions, event.key)) return;
      event.preventDefault();
      const next = tabs[(positions[event.key] + tabs.length) % tabs.length];
      KP.openTab(next.dataset.tab);
      next.focus();
    });
  });

  function openFromHash() {
    const target = document.getElementById(location.hash.slice(1));
    const section = target?.closest('.kp-sec');
    if (section || !location.hash) KP.openTab(section?.id || 'ballina', false);
  }

  openFromHash();
  window.addEventListener('hashchange', openFromHash);
  document.querySelector('.kp-editorial').addEventListener('click', (event) => {
    const anchor = event.target.closest('a[href^="#"]');
    if (!anchor || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const id = anchor.hash.slice(1);
    KP.openTab(id);
    document.getElementById(`tab-${id}`).focus();
    document.getElementById('skedat').scrollIntoView({ block: 'start' });
  });

  // ---- print: every tab on its own page ----
  let before = null;
  window.addEventListener('beforeprint', () => { if (!before) before = secs().map((s) => s.hidden); secs().forEach((s) => { s.hidden = false; }); });
  window.addEventListener('afterprint', () => { if (before) secs().forEach((s, i) => { s.hidden = before[i]; }); before = null; });
})();
