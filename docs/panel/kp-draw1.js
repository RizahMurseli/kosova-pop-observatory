// Drawings: maps, scenarios, comparison.
(function () {
  const KP = window.KP;

  const mapGeometry = new WeakMap();

  function forD3(geo) {
    if (mapGeometry.has(geo)) return mapGeometry.get(geo);
    // D3 expects clockwise exteriors for polygons smaller than a hemisphere.
    const polygon = (rings) => rings.map((ring, index) => {
      const area = d3.geoArea({ type: 'Polygon', coordinates: [ring] });
      return (area > 2 * Math.PI) === (index === 0) ? [...ring].reverse() : ring;
    });
    const normalized = { ...geo, features: geo.features.map((feature) => {
      const { type, coordinates } = feature.geometry;
      return { ...feature, geometry: { type, coordinates: type === 'Polygon'
        ? polygon(coordinates) : coordinates.map(polygon) } };
    }) };
    mapGeometry.set(geo, normalized);
    return normalized;
  }

  function mapDetail(el, hint) {
    const detail = document.createElement('p');
    detail.className = 'kp-map-detail';
    detail.setAttribute('aria-live', 'polite');
    detail.textContent = hint;
    el.appendChild(detail);
    return (lines) => { detail.textContent = lines.map((line) => line.text).filter(Boolean).join(' · '); };
  }

  function municipalityLabels(svg, features, path, width, height) {
    const regionalCenters = new Set(['Prishtinë', 'Prizren', 'Pejë', 'Gjakovë',
      'Gjilan', 'Ferizaj', 'Mitrovicë e Jugut']);
    const labels = features.map((feature) => ({
      name: feature.properties.emri,
      point: path.centroid(feature),
      area: path.area(feature),
      regional: regionalCenters.has(feature.properties.emri)
    })).sort((a, b) => Number(b.regional) - Number(a.regional) || b.area - a.area);
    const layer = svg.append('g').attr('class', 'kp-map-labels').attr('aria-hidden', 'true');
    const placed = [];
    for (const label of labels) {
      const [x, y] = label.point;
      const text = layer.append('text').attr('x', x).attr('y', y).text(label.name);
      const box = text.node().getBBox();
      const left = box.x - 3, right = box.x + box.width + 3;
      const top = box.y - 2, bottom = box.y + box.height + 2;
      const overlaps = placed.some((p) => left < p.right && right > p.left && top < p.bottom && bottom > p.top);
      if (overlaps || left < 0 || right > width || top < 0 || bottom > height) {
        text.remove();
      } else {
        placed.push({ left, right, top, bottom });
      }
    }
  }

  // ---------- choropleth ----------
  dash.draw('map', (el) => {
    if (KP.fail(el, ['indicators', 'geo'])) return;
    const rows = KP.rows('indicators'), rawGeo = KP.rows('geo') || dash.data('geo').data;
    if (!rows || !rawGeo?.features) { KP.dash(el); return; }
    const geo = forD3(rawGeo);
    const metric = KP.state.metric;
    const year = KP.state.year;
    const M = KP.METRICS[metric];
    const vals = new Map(rows.filter((d) => d.nivel === 'komunë' && +d.viti === year).map((d) => [d.id, d]));
    const nat = rows.find((d) => d.id === 'XK' && +d.viti === year);
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), H = Math.round(Math.min(620, W * 1.0));
    const proj = d3.geoMercator().fitExtent([[8, 8], [W - 8, H - 8]], geo);
    const path = d3.geoPath(proj);
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'group')
      .attr('aria-label', `${M.l} sipas komunës, ${year}`);
    const vs = [...vals.values()].map((d) => d[metric]).filter(Number.isFinite);
    let color, lo = d3.min(vs), hi = d3.max(vs), ramp;
    if (M.div) {
      const m = Math.max(Math.abs(lo), Math.abs(hi)) || 1;
      color = d3.scaleDiverging([-m, 0, m], (t) => d3.interpolateRdBu(t));
      ramp = d3.range(0, 1.01, 0.1).map((t) => d3.interpolateRdBu(t)); lo = -m; hi = m;
    } else if (M.log && lo > 0) {
      color = d3.scaleSequentialLog([lo, hi], (t) => d3.interpolateBlues(0.22 + t * 0.78));
      ramp = d3.range(0, 1.01, 0.1).map((t) => d3.interpolateBlues(0.22 + t * 0.78));
    } else {
      color = d3.scaleSequential([lo, hi], (t) => d3.interpolateBlues(0.22 + t * 0.78));
      ramp = d3.range(0, 1.01, 0.1).map((t) => d3.interpolateBlues(0.22 + t * 0.78));
    }
    const tip = KP.tip(el);
    function describe(f) {
      const r = vals.get(f.properties.id);
      return [{ text: f.properties.emri }, { text: r?.rajoni ? `Rajoni ${r.rajoni}` : '' },
        { text: `${M.l}: ${KP.fmt(M.f, r?.[metric])}` },
        { text: `Kosova: ${KP.fmt(M.f, nat?.[metric])}` },
        { text: `Popullsia: ${KP.fmt('int', r?.popullsia)}` }];
    }
    svg.append('g').selectAll('path').data(geo.features).join('path').attr('d', path)
      .attr('fill', (f) => {
        const value = vals.get(f.properties.id)?.[metric];
        return Number.isFinite(value) ? color(value) : 'var(--cds-chart-muted)';
      })
      .attr('tabindex', 0).attr('role', 'button').attr('aria-label', (f) => f.properties.emri)
      .style('stroke', 'var(--color-panel)').attr('stroke-width', 0.8)
      .on('pointermove', function (ev, f) {
        if (ev.pointerType === 'touch') return;
        d3.select(this).style('stroke', 'var(--color-fg)').attr('stroke-width', 1.6).raise();
        tip.show(ev, describe(f));
      })
      .on('pointerleave', function () { d3.select(this).style('stroke', 'var(--color-panel)').attr('stroke-width', 0.8); tip.hide(); })
      .on('click', (ev, f) => showDetail(describe(f)))
      .on('keydown', (ev, f) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          showDetail(describe(f));
        }
      });
    municipalityLabels(svg, geo.features, path, W, H);
    const lg = document.createElement('div'); lg.className = 'kp-ramp';
    const a = document.createElement('span'); a.textContent = KP.fmt(M.f, lo);
    const i = document.createElement('i'); i.style.background = `linear-gradient(90deg,${ramp.join(',')})`;
    const b = document.createElement('span'); b.textContent = KP.fmt(M.f, hi);
    const n = document.createElement('span'); n.textContent = `${M.l} · ${year}${M.log ? ' · shkallë logaritmike' : ''}`;
    lg.append(a, i, b, n); el.appendChild(lg);
    const showDetail = mapDetail(el, 'Zgjidhni një komunë për të parë vlerën.');
    KP.unskel(el);
  });

  // ---------- DEGURBA grid ----------
  const DCOL = { g: '#e31a1c', f: '#7a2c00', e: '#b8860b', d: '#f2d00f', c: '#2f6b2f', b: '#a6cf5a', a: '#dceeb6' };
  const DORDER = [['g', 30], ['f', 23], ['e', 22], ['d', 21], ['c', 13], ['b', 12], ['a', 11]];
  dash.draw('grid', (el) => {
    if (KP.fail(el, ['grid', 'geo'])) return;
    const gs = dash.data('grid'), gg = dash.data('geo');
    if (gs.status !== 'ok' || gg.status !== 'ok') { KP.dash(el); return; }
    const g = gs.data, geo = forD3(gg.data), code = g.years[KP.state.gridKey];
    if (!code) { KP.dash(el); return; }
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), H = Math.round(Math.min(620, W * 1.0));
    const proj = d3.geoMercator().fitExtent([[8, 8], [W - 8, H - 8]], geo);
    const dpr = window.devicePixelRatio || 1;
    const cv = document.createElement('canvas'); cv.width = W * dpr; cv.height = H * dpr; cv.style.width = '100%'; cv.style.height = H + 'px';
    cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', `Klasat DEGURBA, ${KP.state.gridKey}`);
    el.appendChild(cv);
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const xs = d3.range(g.w + 1).map((j) => proj([g.west + j * g.dx, g.north])[0]);
    const ys = d3.range(g.h + 1).map((i) => proj([g.west, g.north - i * g.dy])[1]);
    for (let i = 0; i < g.h; i++) for (let j = 0; j < g.w; j++) {
      const c = code[i * g.w + j];
      if (c === '.') continue;
      ctx.fillStyle = DCOL[c];
      ctx.fillRect(xs[j], ys[i], xs[j + 1] - xs[j] + 0.4, ys[i + 1] - ys[i] + 0.4);
    }
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).style('position', 'absolute').style('left', 0).style('top', 0).attr('aria-hidden', 'true');
    const path = d3.geoPath(proj);
    const tip = KP.tip(el);
    function describe(ev, f) {
      const ll = proj.invert(d3.pointer(ev, svg.node()));
      const j = Math.floor((ll[0] - g.west) / g.dx), i = Math.floor((g.north - ll[1]) / g.dy);
      const c = i >= 0 && i < g.h && j >= 0 && j < g.w ? code[i * g.w + j] : '.';
      const name = DORDER.find(([letter]) => letter === c)?.[1];
      return [{ text: f.properties.emri }, { text: name ? `Qeliza: ${g.classes[name]}` : 'Qeliza pa klasifikim' }];
    }
    svg.append('g').selectAll('path').data(geo.features).join('path').attr('d', path).attr('fill', 'transparent')
      .style('stroke', 'rgba(60,60,60,.55)').attr('stroke-width', 0.6)
      .on('pointermove', (ev, f) => {
        if (ev.pointerType !== 'touch') tip.show(ev, describe(ev, f));
      })
      .on('pointerleave', () => tip.hide())
      .on('click', (ev, f) => showDetail(describe(ev, f)));
    municipalityLabels(svg, geo.features, path, W, H);
    const showDetail = mapDetail(el, 'Zgjidhni një qelizë për të parë klasën DEGURBA.');
    KP.unskel(el);
  });

  dash.draw('gridshare', (el) => {
    if (KP.fail(el, ['degurba'])) return;
    const rows = KP.rows('degurba');
    if (!rows) { KP.dash(el); return; }
    const [sk, yr] = KP.state.gridKey.split(' ');
    el.replaceChildren();
    const t = document.createElement('table'); t.className = 'kp-tbl';
    t.setAttribute('data-source', 'degurba'); t.setAttribute('data-row-key', 'skenari,viti,kodi');
    const hd = t.createTHead().insertRow();
    [['klasa', 'Klasa', 'kp-l'], ['popullsia', 'Banorë'], ['pjesa_pct', '%']].forEach(([f, l, c]) => { const th = document.createElement('th'); th.textContent = l; th.setAttribute('data-field', f); if (c) th.className = c; hd.appendChild(th); });
    const tb = t.createTBody();
    DORDER.forEach(([ch, kod]) => {
      const r = rows.find((d) => d.skenari === sk && String(d.viti) === yr && +d.kodi === kod);
      if (!r) return;
      const tr = tb.insertRow(); tr.setAttribute('data-key', `${encodeURIComponent(sk)},${yr},${kod}`);
      const c0 = tr.insertCell(); c0.className = 'kp-l';
      const sw = document.createElement('span'); sw.className = 'kp-lbox'; sw.style.display = 'inline-block'; sw.style.width = '11px'; sw.style.height = '11px'; sw.style.borderRadius = '2px'; sw.style.marginRight = '6px'; sw.style.verticalAlign = '-1px'; sw.style.background = DCOL[ch];
      c0.append(sw, document.createTextNode(r.klasa));
      tr.insertCell().textContent = KP.fInt(r.popullsia);
      tr.insertCell().textContent = KP.f1(r.pjesa_pct);
    });
    el.appendChild(t);
    const p = document.createElement('p'); p.className = 'kp-note'; p.style.marginTop = '10px';
    p.textContent = `${sk} ${yr} · niveli 1: qytete = qendra urbane; qytete të vogla dhe periferi = kodet 21–23; zona rurale = kodet 11–13.`;
    el.appendChild(p);
  });

  // ---------- scenarios ----------
  const SKS = ['Global2', 'SSP1', 'SSP2', 'SSP3', 'SSP4', 'SSP5'];
  dash.draw('scenline', (el) => {
    if (KP.fail(el, ['scenarios'])) return;
    const rows = KP.rows('scenarios');
    if (!rows) { KP.dash(el); return; }
    const unit = el.getAttribute('data-unit') === 'state' ? KP.state.scenUnit : el.getAttribute('data-unit');
    const sel = rows.filter((d) => d.id === unit);
    const series = SKS.map((s) => ({
      name: s === 'Global2' ? 'Global2 (vlerësim)' : s, color: KP.SCOL[s], width: s === 'Global2' ? 2.6 : 1.8,
      values: sel.filter((d) => d.skenari === s).map((d) => ({ x: +d.viti, y: +d.popullsia })).sort((a, b) => a.x - b.x)
    }));
    const pts = [];
    if (unit === 'XK') {
      const q = KP.rows('quality');
      if (q && q[0]) pts.push({ name: 'Censusi 2024 (ASK)', x: 2024, y: +q[0].vlera_b, color: 'var(--color-fg)' });
    } else {
      const c = KP.rows('classes'); const r = c && c.find((d) => d.id === unit);
      if (r) pts.push({ name: 'Censusi 2024 (ASK)', x: 2024, y: +r.censusi_2024, color: 'var(--color-fg)' });
    }
    KP.lineChart(el, series, { label: `Popullsia e ${KP.unitName(unit)} sipas skenarëve`, points: pts, vline: 2030, tipFmt: KP.fInt });
  });

  dash.draw('scentable', (el) => {
    if (KP.fail(el, ['scenarios'])) return;
    const rows = KP.rows('scenarios');
    if (!rows) { KP.dash(el); return; }
    const unit = KP.state.scenUnit, Y = [2030, 2040, 2050, 2060, 2070, 2080, 2090, 2100];
    el.replaceChildren();
    const t = document.createElement('table'); t.className = 'kp-tbl'; t.style.marginTop = '14px';
    const hd = t.createTHead().insertRow();
    ['Skenari', ...Y.map(String)].forEach((l, i) => { const th = document.createElement('th'); th.textContent = l; if (!i) th.className = 'kp-l'; hd.appendChild(th); });
    const tb = t.createTBody();
    ['SSP1', 'SSP2', 'SSP3', 'SSP4', 'SSP5'].forEach((s) => {
      const tr = tb.insertRow(); const c0 = tr.insertCell(); c0.className = 'kp-l';
      const sw = document.createElement('span'); sw.className = 'kp-dot'; sw.style.background = KP.SCOL[s]; c0.append(sw, document.createTextNode(s));
      Y.forEach((y) => {
        const td = tr.insertCell(); const sp = document.createElement('span');
        sp.setAttribute('data-source', 'scenarios'); sp.setAttribute('data-field', 'popullsia');
        sp.setAttribute('data-where', `id=${unit}&skenari=${s}&viti=${y}`);
        const r = rows.find((d) => d.id === unit && d.skenari === s && +d.viti === y);
        sp.textContent = r ? KP.fInt(r.popullsia) : '—'; td.appendChild(sp);
      });
    });
    el.appendChild(t);
  });

  dash.draw('scenmetric', (el) => {
    const src = el.getAttribute('data-src'), f = el.getAttribute('data-field');
    if (KP.fail(el, [src])) return;
    const rows = KP.rows(src);
    if (!rows) { KP.dash(el); return; }
    const flt = KP.where(el.getAttribute('data-filter'));
    const sel = rows.filter((d) => flt.every(([k, v]) => String(d[k]) === v));
    const series = SKS.map((s) => ({
      name: s === 'Global2' ? 'Global2' : s, color: KP.SCOL[s], width: s === 'Global2' ? 2.6 : 1.8,
      values: sel.filter((d) => d.skenari === s).map((d) => ({ x: +d.viti, y: +d[f] })).sort((a, b) => a.x - b.x)
    }));
    KP.lineChart(el, series, { yFmt: (v) => KP.f1(v) + '%', label: el.getAttribute('aria-label'), vline: 2030, height: 280 });
  });

  // ---------- comparison ----------
  const cmpUnits = () => [KP.state.cmpA, KP.state.cmpB, KP.state.cmpC];
  dash.draw('cmpline', (el) => {
    if (KP.fail(el, ['indicators'])) return;
    const rows = KP.rows('indicators');
    if (!rows) { KP.dash(el); return; }
    const M = KP.METRICS[KP.state.cmpMetric];
    const series = cmpUnits().map((u, i) => ({
      name: KP.unitName(u), color: KP.col(i), dots: true,
      values: rows.filter((d) => d.id === u).map((d) => ({ x: +d.viti, y: d[KP.state.cmpMetric] === null ? null : +d[KP.state.cmpMetric] })).sort((a, b) => a.x - b.x)
    }));
    KP.lineChart(el, series, { label: `${M.l}: krahasim`, yFmt: M.f === 'int' ? KP.fShort : (v) => KP.fmt(M.f, v), tipFmt: (v) => KP.fmt(M.f, v), ref: M.div ? 0 : undefined });
  });

  const PROFILE = [['popullsia', 'int'], ['dendesia', 'f1'], ['ndryshimi_nga_2015_pct', 'pct'], ['mosha_mesatare', 'f1'], ['p0_14_pct', 'f1'], ['p15_64_pct', 'f1'], ['p65_pct', 'f1'],
    ['varesia_totale', 'f1'], ['varesia_pleqerise', 'f1'], ['indeksi_plakjes', 'f1'], ['raporti_gjinor', 'f1'], ['m2_banuar_per_banor', 'int'], ['tipi_sundbarg', 's'], ['faza_plakjes_OKB', 's']];
  const PLAB = { tipi_sundbarg: 'Tipi Sundbärg', faza_plakjes_OKB: 'Faza e plakjes (OKB)', p15_64_pct: '15–64 vjeç (%)' };
  dash.draw('cmptable', (el) => {
    if (KP.fail(el, ['indicators'])) return;
    const rows = KP.rows('indicators');
    if (!rows) { KP.dash(el); return; }
    const y = KP.state.rankYear, us = cmpUnits().concat(['XK']).filter((u, i, a) => a.indexOf(u) === i);
    el.replaceChildren();
    const t = document.createElement('table'); t.className = 'kp-tbl';
    t.setAttribute('data-source', 'indicators'); t.setAttribute('data-row-key', 'id,viti');
    const hd = t.createTHead().insertRow();
    const th0 = document.createElement('th'); th0.textContent = 'Njësia'; th0.className = 'kp-l'; th0.setAttribute('data-field', 'emri'); hd.appendChild(th0);
    PROFILE.forEach(([f]) => { const th = document.createElement('th'); th.textContent = PLAB[f] || (KP.METRICS[f] || {}).l || f; th.setAttribute('data-field', f); hd.appendChild(th); });
    const tb = t.createTBody();
    us.forEach((u, i) => {
      const r = rows.find((d) => d.id === u && +d.viti === y); if (!r) return;
      const tr = tb.insertRow(); tr.setAttribute('data-key', `${u},${y}`);
      const c0 = tr.insertCell(); c0.className = 'kp-l';
      if (u !== 'XK') { const sw = document.createElement('span'); sw.className = 'kp-dot'; sw.style.background = KP.col(cmpUnits().indexOf(u)); c0.appendChild(sw); }
      c0.appendChild(document.createTextNode(r.emri));
      PROFILE.forEach(([f, k]) => { const td = tr.insertCell(); td.textContent = k === 's' ? r[f] : KP.fmt(k, r[f]); });
    });
    el.appendChild(t);
  });

  dash.draw('rank', (el) => {
    if (KP.fail(el, ['indicators'])) return;
    const rows = KP.rows('indicators');
    if (!rows) { KP.dash(el); return; }
    const st = KP.state, f = st.cmpMetric, M = KP.METRICS[f];
    const data = rows.filter((d) => d.nivel === 'komunë' && +d.viti === st.rankYear && d[f] !== null).map((d) => ({ id: d.id, n: d.emri, v: +d[f] })).sort((a, b) => b.v - a.v);
    const nat = rows.find((d) => d.id === 'XK' && +d.viti === st.rankYear);
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), bh = 17, H = data.length * bh + 34;
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', `Renditja: ${M.l}, ${st.rankYear}`);
    const lw = KP.textW(svg, data.map((d) => d.n)) + 10;
    const vw = KP.textW(svg, data.map((d) => KP.fmt(M.f, d.v))) + 8;
    const lo = Math.min(0, d3.min(data, (d) => d.v)), hi = Math.max(0, d3.max(data, (d) => d.v));
    const x = d3.scaleLinear().domain([lo, hi]).range([lw, W - vw]).nice();
    const y = d3.scaleBand().domain(data.map((d) => d.id)).range([4, H - 26]).padding(0.18);
    svg.append('g').attr('class', 'kp-axis').attr('transform', `translate(0,${H - 24})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - lw - vw) / 80))).tickFormat((v) => KP.fmt(M.f === 'int' ? 'short' : M.f === 'pct' ? 'f1' : M.f, v)).tickSizeOuter(0));
    const sel = cmpUnits();
    const tip = KP.tip(el);
    const g = svg.append('g').selectAll('g').data(data).join('g').attr('transform', (d) => `translate(0,${y(d.id)})`);
    g.append('rect').attr('x', (d) => x(Math.min(0, d.v))).attr('width', (d) => Math.max(1, Math.abs(x(d.v) - x(0)))).attr('height', y.bandwidth()).attr('rx', 2)
      .style('fill', (d) => (sel.includes(d.id) ? KP.col(sel.indexOf(d.id)) : 'var(--cds-chart-muted)'))
      .on('pointermove', (ev, d) => tip.show(ev, [{ text: d.n }, { text: `${M.l}: ${KP.fmt(M.f, d.v)}` }, { text: `Vendi: ${data.indexOf(d) + 1} nga ${data.length}` }]))
      .on('pointerleave', () => tip.hide());
    g.append('text').attr('x', lw - 6).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((d) => d.n)
      .style('fill', (d) => (sel.includes(d.id) ? 'var(--color-fg)' : null));
    g.append('text').attr('x', (d) => x(Math.max(0, d.v)) + 4).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').text((d) => KP.fmt(M.f, d.v));
    if (nat && nat[f] !== null) {
      svg.append('line').attr('x1', x(+nat[f])).attr('x2', x(+nat[f])).attr('y1', 0).attr('y2', H - 24).style('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '4 3');
    }
    KP.unskel(el);
  });
})();
