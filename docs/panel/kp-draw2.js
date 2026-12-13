// Drawings: age, classifications, sectors, quality.
(function () {
  const KP = window.KP;
  const GL = ['0', '1–4', '5–9', '10–14', '15–19', '20–24', '25–29', '30–34', '35–39', '40–44', '45–49', '50–54', '55–59', '60–64', '65–69', '70–74', '75–79', '80–84', '85–89', '90+'];

  // ---------- pyramid ----------
  dash.draw('pyr', (el) => {
    if (KP.fail(el, ['pyramids'])) return;
    const rows = KP.rows('pyramids');
    if (!rows) { KP.dash(el); return; }
    const st = KP.state;
    const A = rows.find((d) => d.id === st.ageUnit && +d.viti === st.ageA), B = rows.find((d) => d.id === st.ageUnit && +d.viti === st.ageB);
    if (!A || !B) { KP.dash(el); return; }
    const arr = (v) => (typeof v === 'string' ? JSON.parse(v) : v).map(Number);
    const sh = (r) => { const m = arr(r.meshkuj), f = arr(r.femra); const T = d3.sum(m) + d3.sum(f); return { m: m.map((v) => (v / T) * 100), f: f.map((v) => (v / T) * 100), mm: m, ff: f }; };
    const a = sh(A), b = sh(B);
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), H = 460, mid = W / 2, gap = 34, m = { t: 8, b: 26 };
    const mx = d3.max([...a.m, ...a.f, ...b.m, ...b.f]) * 1.05;
    const x = d3.scaleLinear().domain([0, mx]).range([0, mid - gap - 6]);
    const y = d3.scaleBand().domain(d3.range(20)).range([H - m.b, m.t]).padding(0.12);
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img')
      .attr('aria-label', `Piramida e moshës, ${KP.unitName(st.ageUnit)}, ${st.ageB} krahasuar me ${st.ageA}`);
    const tip = KP.tip(el);
    const g = svg.append('g');
    d3.range(20).forEach((i) => {
      const yy = y(i), hh = y.bandwidth();
      g.append('rect').attr('x', mid - gap - x(b.m[i])).attr('y', yy).attr('width', x(b.m[i])).attr('height', hh).style('fill', KP.col(0)).attr('opacity', 0.85);
      g.append('rect').attr('x', mid + gap).attr('y', yy).attr('width', x(b.f[i])).attr('height', hh).style('fill', KP.col(3)).attr('opacity', 0.85);
      g.append('rect').attr('x', mid - gap - x(a.m[i])).attr('y', yy).attr('width', x(a.m[i])).attr('height', hh).attr('fill', 'none').style('stroke', 'var(--color-fg)').attr('stroke-width', 1.2);
      g.append('rect').attr('x', mid + gap).attr('y', yy).attr('width', x(a.f[i])).attr('height', hh).attr('fill', 'none').style('stroke', 'var(--color-fg)').attr('stroke-width', 1.2);
      g.append('text').attr('x', mid).attr('y', yy + hh / 2).attr('dy', '0.35em').attr('text-anchor', 'middle').text(GL[i]);
      g.append('rect').attr('x', 0).attr('y', yy).attr('width', W).attr('height', hh).attr('fill', 'transparent')
        .on('pointermove', (ev) => tip.show(ev, [{ text: `Mosha ${GL[i]}` },
          { color: KP.col(0), text: `Meshkuj ${st.ageB}: ${KP.fInt(b.mm[i])} (${KP.f2(b.m[i])}%)` },
          { color: KP.col(3), text: `Femra ${st.ageB}: ${KP.fInt(b.ff[i])} (${KP.f2(b.f[i])}%)` },
          { text: `${st.ageA}: M ${KP.fInt(a.mm[i])} · F ${KP.fInt(a.ff[i])}` }]))
        .on('pointerleave', () => tip.hide());
    });
    const ax = d3.axisBottom(d3.scaleLinear().domain([mx, 0]).range([0, mid - gap - 6])).ticks(3).tickFormat((v) => KP.f1(v) + '%').tickSizeOuter(0);
    const ax2 = d3.axisBottom(d3.scaleLinear().domain([0, mx]).range([0, mid - gap - 6])).ticks(3).tickFormat((v) => KP.f1(v) + '%').tickSizeOuter(0);
    svg.append('g').attr('class', 'kp-axis').attr('transform', `translate(6,${H - m.b})`).call(ax);
    svg.append('g').attr('class', 'kp-axis').attr('transform', `translate(${mid + gap},${H - m.b})`).call(ax2);
    const lg = document.createElement('div'); lg.className = 'kp-legend';
    [[KP.col(0), `Meshkuj ${st.ageB}`], [KP.col(3), `Femra ${st.ageB}`], ['outline', `Kontur: ${st.ageA}`]].forEach(([c, t]) => {
      const it = document.createElement('span'); const sw = document.createElement('span'); sw.className = 'kp-lbox';
      if (c === 'outline') sw.style.border = '1.5px solid var(--color-fg)'; else sw.style.background = c;
      it.append(sw, document.createTextNode(t)); lg.appendChild(it);
    });
    el.appendChild(lg);
    KP.unskel(el);
  });

  // ---------- functional age groups ----------
  dash.draw('agecards', (el) => {
    if (KP.fail(el, ['indicators'])) return;
    const rows = KP.rows('indicators');
    if (!rows) { KP.dash(el); return; }
    const st = KP.state;
    const A = rows.find((d) => d.id === st.ageUnit && +d.viti === st.ageA), B = rows.find((d) => d.id === st.ageUnit && +d.viti === st.ageB);
    if (!A || !B) { KP.dash(el); return; }
    el.replaceChildren();
    ['n0_4', 'n5_14', 'n15_19', 'n15_24', 'n15_64', 'gra_15_49', 'n65', 'n80'].forEach((f) => {
      const c = document.createElement('div'); c.className = 'kp-agec';
      const l = document.createElement('span'); l.textContent = KP.COUNTS[f];
      const v = document.createElement('b'); v.setAttribute('data-source', 'indicators'); v.setAttribute('data-field', f);
      v.setAttribute('data-where', `id=${st.ageUnit}&viti=${st.ageB}`); v.textContent = KP.fInt(B[f]);
      const ch = (+B[f] / +A[f] - 1) * 100;
      const e = document.createElement('em'); e.textContent = `${KP.fPct(ch)} nga ${st.ageA}`; e.style.color = 'var(--color-fg-muted)';
      c.append(l, v, e); el.appendChild(c);
    });
    const r = document.createElement('div'); r.className = 'kp-agec';
    const l = document.createElement('span'); l.textContent = 'Mosha mesatare (vjeç)';
    const v = document.createElement('b'); v.setAttribute('data-source', 'indicators'); v.setAttribute('data-field', 'mosha_mesatare'); v.setAttribute('data-where', `id=${st.ageUnit}&viti=${st.ageB}`); v.textContent = KP.f1(B.mosha_mesatare);
    const e = document.createElement('em'); e.textContent = `${st.ageA}: ${KP.f1(A.mosha_mesatare)} · ${B.faza_plakjes_OKB}`; e.style.color = 'var(--color-fg-muted)';
    r.append(l, v, e); el.appendChild(r);
  });

  dash.draw('agelines', (el) => {
    if (KP.fail(el, ['indicators'])) return;
    const rows = KP.rows('indicators');
    if (!rows) { KP.dash(el); return; }
    const sel = rows.filter((d) => d.id === KP.state.ageUnit).sort((a, b) => a.viti - b.viti);
    const F = [['varesia_rinore', 'Varësia rinore'], ['varesia_pleqerise', 'Varësia e pleqërisë'], ['indeksi_plakjes', 'Indeksi i plakjes'], ['varesia_totale', 'Varësia totale']];
    const series = F.map(([f, n], i) => ({ name: n, color: KP.col(i), dash: f === 'varesia_totale' ? '5 3' : null, values: sel.map((d) => ({ x: +d.viti, y: +d[f] })) }));
    KP.lineChart(el, series, { label: `Varësia dhe plakja, ${KP.unitName(KP.state.ageUnit)}`, yFmt: (v) => KP.f1(v), ref: 100 });
  });

  // ---------- classification distribution ----------
  const CORDER = {
    degurba_2025: ['Qytet', 'Qytet i vogël / periferi', 'Zonë rurale'],
    klasa_madhesise: ['≥ 100 mijë', '50–100 mijë', '20–50 mijë', '10–20 mijë', '5–10 mijë', '< 5 mijë'],
    klasa_dendesise: ['≥ 1 500 /km²', '300–1 500 /km²', '100–300 /km²', '50–100 /km²', '< 50 /km²'],
    klasa_rritjes: ['Rritje e fortë (> 1%/vit)', 'Rritje (0.25 … 1%)', 'Stabile (±0.25%)', 'Rënie (−1 … −0.25%)', 'Rënie e fortë (≤ −1%/vit)'],
    faza_plakjes_OKB: ['e re (<7%)', 'në plakje (7–14%)', 'e plakur (14–21%)', 'super e plakur (≥21%)'],
    tipi_sundbarg: ['progresive', 'stacionare', 'regresive']
  };
  dash.draw('classdist', (el) => {
    if (KP.fail(el, ['classes'])) return;
    const s = dash.data('class_dist');
    if (s.status !== 'ok' || !s.data) { KP.dash(el); return; }
    const k = KP.state.classKey, ord = CORDER[k];
    const data = s.data.filter((d) => d.klasifikimi === k).sort((a, b) => (ord ? ord.indexOf(a.klasa) - ord.indexOf(b.klasa) : b.popullsia_2025 - a.popullsia_2025));
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), rh = 46, H = data.length * rh + 30;
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', 'Shpërndarja e komunave dhe e popullsisë sipas klasës');
    const lw = Math.min(W * 0.42, KP.textW(svg, data.map((d) => d.klasa)) + 12);
    const x = d3.scaleLinear().domain([0, 100]).range([lw, W - 8]);
    const tip = KP.tip(el);
    const tot = d3.sum(data, (d) => d.komuna_nr);
    data.forEach((d, i) => {
      const y0 = 6 + i * rh;
      svg.append('text').attr('x', lw - 8).attr('y', y0 + 15).attr('text-anchor', 'end').text(d.klasa).style('fill', 'var(--color-fg)');
      svg.append('text').attr('x', lw - 8).attr('y', y0 + 31).attr('text-anchor', 'end').text(`${d.komuna_nr} komuna`);
      svg.append('rect').attr('x', x(0)).attr('y', y0 + 4).attr('width', x(d.pjesa_pct) - x(0)).attr('height', 14).attr('rx', 2).style('fill', KP.col(0));
      svg.append('rect').attr('x', x(0)).attr('y', y0 + 22).attr('width', x((d.komuna_nr / tot) * 100) - x(0)).attr('height', 10).attr('rx', 2).style('fill', 'var(--cds-chart-muted)');
      svg.append('text').attr('x', x(d.pjesa_pct) + 5).attr('y', y0 + 15).text(`${KP.f1(d.pjesa_pct)}% e popullsisë · ${KP.fShort(d.popullsia_2025)}`);
      svg.append('rect').attr('x', 0).attr('y', y0).attr('width', W).attr('height', rh - 4).attr('fill', 'transparent')
        .on('pointermove', (ev) => tip.show(ev, [{ text: d.klasa }, { text: `${d.komuna_nr} komuna · ${KP.fInt(d.popullsia_2025)} banorë (${KP.f1(d.pjesa_pct)}%)` }, { text: d.komunat }]))
        .on('pointerleave', () => tip.hide());
    });
    const lg = document.createElement('div'); lg.className = 'kp-legend';
    [[KP.col(0), 'Pjesa e popullsisë 2025'], ['var(--cds-chart-muted)', 'Pjesa e komunave']].forEach(([c, t]) => { const it = document.createElement('span'); const sw = document.createElement('span'); sw.className = 'kp-lbox'; sw.style.background = c; it.append(sw, document.createTextNode(t)); lg.appendChild(it); });
    el.appendChild(lg);
    KP.unskel(el);
  });

  // ---------- full classification table ----------
  const CCOLS = [
    ['komuna', 'Komuna', 's', 'kp-l'], ['rajoni', 'Rajoni', 's', 'kp-l'], ['pop_2025', 'Pop. 2025', 'int'], ['dendesia_2025', 'Banorë/km²', 'f1'],
    ['degurba_2025', 'DEGURBA', 's', 'kp-l'], ['pct_qender_urbane', '% qendër urbane', 'f1'], ['pct_rurale', '% rurale', 'f1'],
    ['klasa_madhesise', 'Madhësia', 's', 'kp-l'], ['rritja_vjetore_2015_25_pct', 'Rritja %/vit', 'f2'], ['klasa_rritjes', 'Dinamika', 's', 'kp-l'],
    ['p65_pct_2025', '65+ %', 'f1'], ['mosha_mesatare_2025', 'Mosha med.', 'f1'], ['faza_plakjes_OKB', 'Faza OKB', 's', 'kp-l'], ['tipi_sundbarg', 'Sundbärg', 's', 'kp-l'],
    ['sdg1131_raporti', 'SDG 11.3.1', 'f2'], ['sdg1131_klasa', 'Lloji i përdorimit të tokës', 's', 'kp-l'], ['m2_per_banor_2025', 'm²/banor', 'int'],
    ['censusi_2024', 'Censusi 2024', 'int'], ['diferenca_me_censusin_pct', 'WP vs census %', 'pct'], ['ssp2_2050', 'SSP2 2050', 'int'], ['ssp2_ndryshimi_2025_2100_pct', 'SSP2 2025→2100 %', 'pct']
  ];
  dash.draw('classtable', (el) => {
    if (KP.fail(el, ['classes'])) return;
    const rows = KP.rows('classes');
    if (!rows) { KP.dash(el); return; }
    const st = KP.state, q = (st.q || '').trim().toLowerCase();
    const data = rows.filter((r) => !q || CCOLS.some(([f, , k]) => k === 's' && String(r[f]).toLowerCase().includes(q)))
      .slice().sort((a, b) => {
        const va = a[st.sortKey], vb = b[st.sortKey];
        const c = typeof va === 'number' || !Number.isNaN(+va) && va !== '' && va !== null ? (+va - +vb) : String(va).localeCompare(String(vb), 'sq');
        return c * st.sortDir;
      });
    el.replaceChildren();
    const t = document.createElement('table'); t.className = 'kp-tbl';
    t.setAttribute('data-source', 'classes'); t.setAttribute('data-row-key', 'id');
    const hd = t.createTHead().insertRow();
    CCOLS.forEach(([f, l, , c]) => {
      const th = document.createElement('th'); th.textContent = l + (st.sortKey === f ? (st.sortDir > 0 ? ' ↑' : ' ↓') : '');
      th.setAttribute('data-field', f); th.className = 'kp-sort' + (c ? ' ' + c : ''); th.setAttribute('aria-sort', st.sortKey === f ? (st.sortDir > 0 ? 'ascending' : 'descending') : 'none');
      th.onclick = () => { if (st.sortKey === f) st.sortDir *= -1; else { st.sortKey = f; st.sortDir = -1; } dash.draw('classtable'); };
      hd.appendChild(th);
    });
    const tb = t.createTBody();
    data.forEach((r) => {
      const tr = tb.insertRow(); tr.setAttribute('data-key', r.id);
      CCOLS.forEach(([f, , k, c]) => {
        const td = tr.insertCell(); if (c) td.className = c;
        if (k === 's' && f !== 'komuna' && f !== 'rajoni') { const s = document.createElement('span'); s.className = 'kp-tag'; s.textContent = r[f]; td.appendChild(s); }
        else td.textContent = k === 's' ? r[f] : KP.fmt(k, r[f]);
      });
    });
    el.appendChild(t);
    if (!data.length) { const p = document.createElement('p'); p.className = 'kp-note'; p.textContent = 'Asnjë komunë nuk përputhet me kërkimin.'; el.appendChild(p); }
  });

  // ---------- sector cards ----------
  dash.draw('sec', (el) => {
    const s = dash.data('changes');
    if (s.status === 'error' || KP.status('indicators') === 'error') { KP.fail(el, ['indicators']); return; }
    if (s.status !== 'ok' || !s.data) { KP.dash(el); return; }
    const u = KP.state.secUnit;
    el.replaceChildren();
    el.getAttribute('data-fields').split(' ').forEach((f) => {
      const r = s.data.find((d) => d.id === u && d.grupi === f); if (!r) return;
      const row = document.createElement('div'); row.className = 'kp-secrow';
      const l = document.createElement('span'); l.textContent = KP.COUNTS[f] + ' · 2025';
      const v = document.createElement('b'); v.setAttribute('data-source', 'changes'); v.setAttribute('data-field', 'v2025'); v.setAttribute('data-where', `id=${u}&grupi=${f}`); v.textContent = KP.fInt(r.v2025);
      const e = document.createElement('em'); e.setAttribute('data-source', 'changes'); e.setAttribute('data-field', 'ndryshimi_pct'); e.setAttribute('data-where', `id=${u}&grupi=${f}`);
      e.textContent = KP.fPct(r.ndryshimi_pct) + ' →2030'; e.style.color = 'var(--color-fg-muted)';
      const left = document.createElement('div'); left.style.display = 'flex'; left.style.flexDirection = 'column'; left.append(l, v);
      row.append(left, e); el.appendChild(row);
    });
  });

  // ---------- quality ----------
  dash.draw('qtable', (el) => {
    if (KP.fail(el, ['quality'])) return;
    const rows = KP.rows('quality');
    if (!rows) { KP.dash(el); return; }
    el.replaceChildren();
    const t = document.createElement('table'); t.className = 'kp-tbl';
    t.setAttribute('data-source', 'quality'); t.setAttribute('data-row-key', 'kontrolli');
    const hd = t.createTHead().insertRow();
    [['kontrolli', 'Kontrolli', 'kp-l'], ['vlera_a', 'Vlera A'], ['vlera_b', 'Vlera B'], ['diferenca_pct', 'Diferenca']].forEach(([f, l, c]) => { const th = document.createElement('th'); th.textContent = l; th.setAttribute('data-field', f); if (c) th.className = c; hd.appendChild(th); });
    const tb = t.createTBody();
    rows.forEach((r) => {
      const tr = tb.insertRow();
      const c0 = tr.insertCell(); c0.className = 'kp-l'; c0.style.whiteSpace = 'normal'; c0.textContent = r.kontrolli;
      tr.insertCell().textContent = r.vlera_a === null ? '—' : (Number.isInteger(+r.vlera_a) ? KP.fInt(r.vlera_a) : KP.f2(r.vlera_a));
      tr.insertCell().textContent = r.vlera_b === null ? '—' : KP.fInt(r.vlera_b);
      const d = tr.insertCell(); d.textContent = r.diferenca_pct === null ? '—' : KP.fPct(r.diferenca_pct);
      if (r.diferenca_pct !== null && Math.abs(+r.diferenca_pct) >= 5) d.style.color = 'var(--color-warn)';
    });
    el.appendChild(t);
  });

  dash.draw('divbar', (el) => {
    if (KP.fail(el, ['classes'])) return;
    const rows = KP.rows('classes');
    if (!rows) { KP.dash(el); return; }
    const f = el.getAttribute('data-field');
    const data = rows.filter((d) => d[f] !== null).map((d) => ({ n: d.komuna, v: +d[f], est: d.censusi_vleresim_ASK === true || d.censusi_vleresim_ASK === 'true' })).sort((a, b) => b.v - a.v);
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), bh = 16, H = data.length * bh + 30;
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', el.getAttribute('aria-label'));
    const lw = KP.textW(svg, data.map((d) => d.n + (d.est ? ' *' : ''))) + 10;
    const vw = KP.textW(svg, data.map((d) => KP.fPct(d.v))) + 8;
    const ext = d3.max(data, (d) => Math.abs(d.v)) || 1;
    const x = d3.scaleLinear().domain([-ext, ext]).range([lw + vw, W - vw]).nice();
    const y = d3.scaleBand().domain(data.map((d) => d.n)).range([4, H - 26]).padding(0.15);
    svg.append('g').attr('class', 'kp-axis').attr('transform', `translate(0,${H - 24})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - lw - 2 * vw) / 70))).tickFormat((v) => KP.f1(v) + '%').tickSizeOuter(0));
    svg.append('line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', 0).attr('y2', H - 24).style('stroke', 'var(--cds-chart-axis)');
    const tip = KP.tip(el);
    const g = svg.append('g').selectAll('g').data(data).join('g').attr('transform', (d) => `translate(0,${y(d.n)})`);
    g.append('rect').attr('x', (d) => x(Math.min(0, d.v))).attr('width', (d) => Math.max(1, Math.abs(x(d.v) - x(0)))).attr('height', y.bandwidth()).attr('rx', 2)
      .style('fill', (d) => (Math.abs(d.v) >= 20 ? 'var(--cds-chart-status-critical)' : d.v >= 0 ? KP.col(0) : KP.col(2)))
      .on('pointermove', (ev, d) => tip.show(ev, [{ text: d.n }, { text: `Diferenca: ${KP.fPct(d.v)}` }, { text: d.est ? 'Censusi këtu është vlerësim i ASK' : '' }]))
      .on('pointerleave', () => tip.hide());
    g.append('text').attr('x', lw - 6).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((d) => d.n + (d.est ? ' *' : ''));
    g.append('text').attr('x', (d) => (d.v >= 0 ? x(d.v) + 4 : x(d.v) - 4)).attr('text-anchor', (d) => (d.v >= 0 ? 'start' : 'end')).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').text((d) => KP.fPct(d.v));
    KP.unskel(el);
  });
})();
