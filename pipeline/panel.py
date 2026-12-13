# Builds the analytic datasets for the Kosovo population panel from the Kosova Pop Observatory
# data release (stats.json, 1 km grids, municipality GeoJSON) plus KAS census 2011/2024 figures.
# Usage: python pipeline/panel.py site_data site_data/panel
import json, math, os, sys
import numpy as np
from scipy import ndimage
from shapely.geometry import shape, Point
from shapely import prepared
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from census2024 import C as CENSUS, EST as CENSUS_EST

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
S = json.load(open(os.path.join(SRC, 'stats.json')))
CODE = open(__file__).read()
CENSUS_CODE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'census2024.py')).read()
RELEASE = S.get('release_tag')

def meta(extra=()):
    m = [{'label': 'pipeline/panel.py', 'value': CODE, 'type': 'code', 'lang': 'python'},
         {'label': 'Input', 'value': f'Kosova Pop Observatory release {RELEASE}: stats.json, grid/*.json, municipalities.geojson'}]
    m += [{'label': a, 'value': b} for a, b in extra]
    return m

def dump(name, rows, extra=()):
    json.dump({'rows': rows, 'meta': meta(extra)}, open(os.path.join(OUT, name), 'w'), ensure_ascii=False, separators=(',', ':'))

def r(x, n=2):
    return None if x is None or (isinstance(x, float) and not math.isfinite(x)) else round(float(x), n)

MUN = S['units']['municipalities']; REG = S['units']['regions']
NAME = {u['id']: u['name_sq'] for u in MUN + REG}; NAME['XK'] = 'Kosova'
AREA = {u['id']: u['area_km2'] for u in MUN + REG}; AREA['XK'] = sum(u['area_km2'] for u in MUN)
REGOF = {u['id']: u['region'] for u in MUN}

def units():
    for u in MUN: yield 'komunë', u['id']
    for u in REG: yield 'rajon', u['id']
    yield 'vend', 'XK'

def series(key, level, uid):
    s = S['series'][key]
    if level == 'vend': return s['national']
    return s['municipalities' if level == 'komunë' else 'regions'][uid]

def age(level, uid, y):
    a = S['age']
    d = a['national'] if level == 'vend' else a['municipalities' if level == 'komunë' else 'regions'][uid]
    return np.array(d[str(y)]['m'], float), np.array(d[str(y)]['f'], float)

LOW = [0, 1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90]
UP = LOW[1:] + [100]

def median_age(t):
    half = t.sum() / 2; c = 0
    for i, v in enumerate(t):
        if c + v >= half and v > 0:
            return LOW[i] + (half - c) / v * (UP[i] - LOW[i])
        c += v
    return None

SUND = {'progresive': (40, 50, 10), 'stacionare': (26.5, 50.5, 23), 'regresive': (20, 50, 30)}
def sundbarg(t):
    tot = t.sum(); a = t[0:4].sum() / tot * 100; b = t[4:11].sum() / tot * 100; c = t[11:].sum() / tot * 100
    return min(SUND, key=lambda k: sum((x - y) ** 2 for x, y in zip((a, b, c), SUND[k])))

def un_ageing(p65):
    return 'e re (<7%)' if p65 < 7 else 'në plakje (7–14%)' if p65 < 14 else 'e plakur (14–21%)' if p65 < 21 else 'super e plakur (≥21%)'

# ---------- 1. Indicators per unit and year (Global2, 2015–2030) ----------
G2Y = S['series']['g2']['years']; SETY = S['settlement']['years']
def settle(level, uid):
    st = S['settlement']
    if level == 'komunë': return st['municipalities'][uid]
    ids = [u['id'] for u in MUN if level == 'vend' or u['region'] == uid]
    return [sum(st['municipalities'][i][k] for i in ids) for k in range(len(SETY))]

ind = []
for level, uid in units():
    pop = series('g2', level, uid); bu = settle(level, uid)
    for k, y in enumerate(G2Y):
        m, f = age(level, uid, y); t = m + f; T = t.sum()
        y0, wa, old = t[0:4].sum(), t[4:14].sum(), t[14:].sum()
        row = {
            'nivel': level, 'id': uid, 'emri': NAME[uid], 'rajoni': NAME.get(REGOF.get(uid, ''), '') if level == 'komunë' else '',
            'viti': y, 'popullsia': int(pop[k]), 'siperfaqja_km2': r(AREA[uid]),
            'dendesia': r(pop[k] / AREA[uid], 1),
            'ndryshimi_vjetor_pct': r((pop[k] / pop[k - 1] - 1) * 100) if k else None,
            'ndryshimi_nga_2015_pct': r((pop[k] / pop[0] - 1) * 100),
            'p0_14_pct': r(y0 / T * 100), 'p15_64_pct': r(wa / T * 100), 'p65_pct': r(old / T * 100),
            'p80_pct': r(t[17:].sum() / T * 100),
            'n0_4': int(t[0:2].sum()), 'n5_14': int(t[2:4].sum()), 'n15_19': int(t[4]), 'n15_24': int(t[4:6].sum()),
            'n15_64': int(wa), 'n65': int(old), 'n80': int(t[17:].sum()), 'gra_15_49': int(f[4:11].sum()),
            'varesia_totale': r((y0 + old) / wa * 100, 1), 'varesia_rinore': r(y0 / wa * 100, 1),
            'varesia_pleqerise': r(old / wa * 100, 1), 'indeksi_plakjes': r(old / y0 * 100, 1),
            'mosha_mesatare': r(median_age(t), 1), 'raporti_gjinor': r(m.sum() / f.sum() * 100, 1),
            'raporti_femije_gra': r(t[0:2].sum() / f[4:11].sum() * 1000, 0),
            'zona_banuar_km2': r(bu[k]), 'm2_banuar_per_banor': r(bu[k] * 1e6 / pop[k], 0),
            'tipi_sundbarg': sundbarg(t), 'faza_plakjes_OKB': un_ageing(old / T * 100),
        }
        ind.append(row)
dump('indicators.json', ind, [('Shënim', 'Strukturat e moshës vijnë nga WorldPop Global2 Age/Sex (20 grupmosha × M/F); totalet e moshës mund të ndryshojnë pak nga totali i popullsisë.')])

# ---------- 2. Scenarios (G2 2015–2030 + SSP1–5 2030–2100) ----------
sc = []
for level, uid in units():
    for key in ['g2', 'ssp1', 'ssp2', 'ssp3', 'ssp4', 'ssp5']:
        ys = S['series'][key]['years']; v = series(key, level, uid)
        for y, p in zip(ys, v):
            sc.append({'nivel': level, 'id': uid, 'emri': NAME[uid], 'skenari': key.upper() if key != 'g2' else 'Global2', 'viti': y, 'popullsia': int(p)})
dump('scenarios.json', sc)

# ---------- 3. Age pyramids ----------
pyr = []
for level, uid in units():
    for y in S['age']['years']:
        m, f = age(level, uid, y)
        pyr.append({'nivel': level, 'id': uid, 'emri': NAME[uid], 'viti': y, 'meshkuj': [int(x) for x in m], 'femra': [int(x) for x in f]})
dump('pyramids.json', pyr, [('Grupmoshat', '0, 1–4, 5–9, …, 85–89, 90+')])

# ---------- 4. 1 km grid: DEGURBA and concentration ----------
geo = json.load(open(os.path.join(SRC, 'municipalities.geojson')))
polys = [(f['properties']['id'], prepared.prep(shape(f['geometry']))) for f in geo['features']]

def load_grid(key, y):
    g = json.load(open(os.path.join(SRC, 'grid', f'{key}_{y}.json')))
    a = np.array(g['values'], float).reshape(g['h'], g['w']); return g, a

g0, _ = load_grid('g2', 2025)
H, W = g0['h'], g0['w']; R = 6371.0088
lat_top = g0['north'] - np.arange(H) * g0['dy']
cell_area = (R ** 2 * math.radians(g0['dx']) * (np.sin(np.radians(lat_top)) - np.sin(np.radians(lat_top - g0['dy']))))[:, None] * np.ones((1, W))

owner = np.full((H, W), '', dtype=object)
for i in range(H):
    for j in range(W):
        p = Point(g0['west'] + (j + .5) * g0['dx'], g0['north'] - (i + .5) * g0['dy'])
        for mid, pp in polys:
            if pp.contains(p): owner[i, j] = mid; break

N4 = ndimage.generate_binary_structure(2, 1); N8 = ndimage.generate_binary_structure(2, 2)

def degurba(pop):
    valid = pop >= 0; p = np.where(valid, pop, 0); d = p / cell_area
    cls = np.where(valid, 11, 0)
    cls[valid & (d >= 50)] = 12
    # urban centres: >=1500/km2, 4-connected, >=50,000 inhabitants, gap-filled (cells with >=5 of 8 neighbours)
    lab, n = ndimage.label(d >= 1500, N4); sums = ndimage.sum(p, lab, range(1, n + 1))
    uc = np.isin(lab, [i + 1 for i, s in enumerate(sums) if s >= 50000])
    for _ in range(5):
        nb = ndimage.convolve(uc.astype(int), np.ones((3, 3), int), mode='constant') - uc
        add = (~uc) & (nb >= 5) & valid
        if not add.any(): break
        uc |= add
    # dense urban clusters: >=1500/km2, 4-connected, 5,000–49,999, outside centres
    lab, n = ndimage.label((d >= 1500) & ~uc, N4); sums = ndimage.sum(p, lab, range(1, n + 1))
    duc = np.isin(lab, [i + 1 for i, s in enumerate(sums) if s >= 5000])
    # urban clusters: >=300/km2, 8-connected, >=5,000
    lab, n = ndimage.label((d >= 300) | uc, N8); sums = ndimage.sum(p, lab, range(1, n + 1))
    ucl = np.isin(lab, [i + 1 for i, s in enumerate(sums) if s >= 5000]) & ~uc & ~duc
    # semi-dense: urban-cluster pieces not touching a centre or dense cluster; the rest are suburban
    core = ndimage.binary_dilation(uc | duc, N8, iterations=2)
    lab2, n2 = ndimage.label(ucl, N8); semi = np.zeros_like(ucl)
    for i in range(1, n2 + 1):
        part = lab2 == i
        if not (part & core).any() and p[part].sum() >= 5000: semi |= part
    # rural clusters: >=300/km2, 8-connected, 500–4,999
    lab, n = ndimage.label((d >= 300) & ~uc & ~duc & ~ucl, N8); sums = ndimage.sum(p, lab, range(1, n + 1))
    rc = np.isin(lab, [i + 1 for i, s in enumerate(sums) if 500 <= s < 5000])
    cls[rc] = 13; cls[ucl] = 21; cls[semi] = 22; cls[duc] = 23; cls[uc] = 30
    return cls, p

CLS = {30: 'Qendër urbane', 23: 'Grumbull urban i dendur', 22: 'Grumbull urban gjysmë i dendur', 21: 'Periurbane / suburbane',
       13: 'Fshat (grumbull rural)', 12: 'Rurale me dendësi të ulët', 11: 'Rurale me dendësi shumë të ulët'}
L1 = {30: 'Qytete', 23: 'Qytete të vogla dhe periferi', 22: 'Qytete të vogla dhe periferi', 21: 'Qytete të vogla dhe periferi',
      13: 'Zona rurale', 12: 'Zona rurale', 11: 'Zona rurale'}

def gini(x):
    x = np.sort(x); n = len(x); c = np.cumsum(x)
    return 1 - 2 * (c / c[-1]).sum() / n + 1 / n

deg_rows, conc_rows, lau = [], [], {}
grid_out = {'w': W, 'h': H, 'west': g0['west'], 'north': g0['north'], 'dx': g0['dx'], 'dy': g0['dy'], 'classes': CLS, 'years': {}}
for key in ['g2', 'ssp1', 'ssp2', 'ssp3', 'ssp4', 'ssp5']:
    for y in S['grids'][key]:
        g, a = load_grid(key, y)
        cls, p = degurba(a)
        tot = p.sum(); scen = 'Global2' if key == 'g2' else key.upper()
        for c, nm in CLS.items():
            sel = cls == c
            deg_rows.append({'skenari': scen, 'viti': y, 'kodi': c, 'klasa': nm, 'niveli1': L1[c],
                             'popullsia': int(p[sel].sum()), 'pjesa_pct': r(p[sel].sum() / tot * 100), 'qeliza': int(sel.sum())})
        vals = p[a >= 0]; srt = np.sort(vals)[::-1]; cs = np.cumsum(srt) / tot
        conc_rows.append({'skenari': scen, 'viti': y, 'gini_hapesinor': r(gini(vals), 3),
                          'territori_per_50pct_pct': r((np.searchsorted(cs, .5) + 1) / len(vals) * 100),
                          'territori_per_90pct_pct': r((np.searchsorted(cs, .9) + 1) / len(vals) * 100),
                          'qeliza_banuara_pct': r((vals > 0).sum() / len(vals) * 100),
                          'top1pct_qeliza_pjesa_pct': r(srt[:max(1, len(vals) // 100)].sum() / tot * 100)})
        if key == 'g2' and y in (2015, 2020, 2025, 2030) or key == 'ssp2' and y in (2050, 2100):
            grid_out['years'][f'{scen} {y}'] = ''.join({0: '.', 11: 'a', 12: 'b', 13: 'c', 21: 'd', 22: 'e', 23: 'f', 30: 'g'}[int(v)] for v in cls.ravel())
        if key in ('g2', 'ssp2'):
            for mid in AREA:
                if not mid.startswith('M'): continue
                sel = owner == mid; pm = p[sel].sum()
                if pm <= 0: continue
                cm = cls[sel]; sh = lambda codes: p[sel][np.isin(cm, codes)].sum() / pm * 100
                uc_, urb_, rur_ = sh([30]), sh([30, 23, 22, 21]), sh([13, 12, 11])
                lau[(scen, y, mid)] = {'uc': uc_, 'urb': urb_, 'rur': rur_,
                                       'l1': 'Qytet' if uc_ >= 50 else ('Zonë rurale' if rur_ >= 50 else 'Qytet i vogël / periferi')}
dump('degurba.json', deg_rows, [('Metoda', 'DEGURBA (Eurostat/OKB 2020), niveli 1 dhe 2, në rrjetën 30″ të WorldPop (≈0.63 km²/qelizë); pragjet e dendësisë llogariten për km² me sipërfaqen reale të çdo qelize.')])
dump('concentration.json', conc_rows)
json.dump(grid_out, open(os.path.join(OUT, 'degurba_grid.json'), 'w'), separators=(',', ':'))

# ---------- 5. Municipal classification table ----------
def size_cls(p):
    for lim, nm in [(5000, '< 5 mijë'), (10000, '5–10 mijë'), (20000, '10–20 mijë'), (50000, '20–50 mijë'), (100000, '50–100 mijë')]:
        if p < lim: return nm
    return '≥ 100 mijë'
def dens_cls(d):
    for lim, nm in [(50, '< 50 /km²'), (100, '50–100 /km²'), (300, '100–300 /km²'), (1500, '300–1 500 /km²')]:
        if d < lim: return nm
    return '≥ 1 500 /km²'
def growth_cls(g):
    return 'Rënie e fortë (≤ −1%/vit)' if g <= -1 else 'Rënie (−1 … −0.25%)' if g < -.25 else 'Stabile (±0.25%)' if g <= .25 else 'Rritje (0.25 … 1%)' if g <= 1 else 'Rritje e fortë (> 1%/vit)'
def sdg_cls(lcr, pgr):
    if pgr < 0 and lcr > 0: return 'Zgjerim urban me popullsi në rënie'
    if pgr < 0 and lcr <= 0: return 'Tkurrje e njëkohshme'
    if lcr <= 0: return 'Rritje e popullsisë pa zgjerim'
    q = lcr / pgr
    return 'Rritje kompakte (raporti < 1)' if q < 1 else 'Zgjerim i shpejtë (raporti > 1)'

byk = {(x['id'], x['viti']): x for x in ind}
cls_rows = []
for u in MUN:
    mid = u['id']; a15, a24, a25, a30 = byk[(mid, 2015)], byk[(mid, 2024)], byk[(mid, 2025)], byk[(mid, 2030)]
    p15, p25 = a15['popullsia'], a25['popullsia']
    cagr = ((p25 / p15) ** (1 / 10) - 1) * 100
    lcr = math.log(a25['zona_banuar_km2'] / a15['zona_banuar_km2']) / 10 * 100
    pgr = math.log(p25 / p15) / 10 * 100
    sp = {k: series(k, 'komunë', mid) for k in ['ssp1', 'ssp2', 'ssp3', 'ssp4', 'ssp5']}
    yrs = S['series']['ssp2']['years']; i50 = yrs.index(2050)
    lw = lau.get(('Global2', 2025, mid), {'uc': 0, 'urb': 0, 'rur': 100, 'l1': 'n/a'})
    c11, c24 = CENSUS[mid]
    flat = sum(1 for k in sp for i in range(1, len(sp[k])) if sp[k][i] == sp[k][i - 1])
    cls_rows.append({
        'id': mid, 'komuna': u['name_sq'], 'rajoni': NAME[u['region']],
        'pop_2015': p15, 'pop_2025': p25, 'pop_2030': a30['popullsia'], 'siperfaqja_km2': u['area_km2'],
        'dendesia_2025': a25['dendesia'], 'klasa_madhesise': size_cls(p25), 'klasa_dendesise': dens_cls(a25['dendesia']),
        'degurba_2025': lw['l1'], 'pct_qender_urbane': r(lw['uc'], 1), 'pct_urbane': r(lw['urb'], 1), 'pct_rurale': r(lw['rur'], 1),
        'rritja_vjetore_2015_25_pct': r(cagr), 'klasa_rritjes': growth_cls(cagr),
        'p65_pct_2025': a25['p65_pct'], 'faza_plakjes_OKB': a25['faza_plakjes_OKB'], 'tipi_sundbarg': a25['tipi_sundbarg'],
        'mosha_mesatare_2025': a25['mosha_mesatare'], 'indeksi_plakjes_2025': a25['indeksi_plakjes'], 'varesia_totale_2025': a25['varesia_totale'],
        'sdg1131_lcr_pct': r(lcr, 3), 'sdg1131_pgr_pct': r(pgr, 3), 'sdg1131_raporti': r(lcr / pgr, 2) if abs(pgr) > 1e-9 else None,
        'sdg1131_klasa': sdg_cls(lcr, pgr), 'm2_per_banor_2015': a15['m2_banuar_per_banor'], 'm2_per_banor_2025': a25['m2_banuar_per_banor'],
        'censusi_2011': c11, 'censusi_2024': c24, 'censusi_vleresim_ASK': mid in CENSUS_EST,
        'worldpop_2024': a24['popullsia'], 'diferenca_me_censusin_pct': r((a24['popullsia'] / c24 - 1) * 100, 1),
        'ndryshimi_censusit_2011_24_pct': r((c24 / c11 - 1) * 100, 1),
        'ssp2_2030': sp['ssp2'][0], 'kercimi_G2_SSP2_2030_pct': r((sp['ssp2'][0] / a30['popullsia'] - 1) * 100, 1),
        'ssp2_2050': sp['ssp2'][i50], 'ssp2_2100': sp['ssp2'][-1],
        'min_2100': min(v[-1] for v in sp.values()), 'max_2100': max(v[-1] for v in sp.values()),
        'ssp2_ndryshimi_2025_2100_pct': r((sp['ssp2'][-1] / p25 - 1) * 100, 1),
        'vlera_te_perseritura_ssp': flat,
    })
dump('classes.json', cls_rows, [('census2024.py', CENSUS_CODE)])

# ---------- 6. Quality checks (national) ----------
nat = {k: series(k, 'vend', 'XK') for k in S['series']}
q = [
    {'kontrolli': 'Global2 2024 kundrejt Censusit 2024 (ASK)', 'vlera_a': int(nat['g2'][G2Y.index(2024)]), 'vlera_b': 1602515,
     'diferenca_pct': r((nat['g2'][G2Y.index(2024)] / 1602515 - 1) * 100, 1)},
    {'kontrolli': 'Kërcimi Global2 2030 → SSP2 2030', 'vlera_a': int(nat['g2'][-1]), 'vlera_b': int(nat['ssp2'][0]),
     'diferenca_pct': r((nat['ssp2'][0] / nat['g2'][-1] - 1) * 100, 1)},
    {'kontrolli': 'Global2 2015 kundrejt Censusit 2011', 'vlera_a': int(nat['g2'][0]), 'vlera_b': 1780021,
     'diferenca_pct': r((nat['g2'][0] / 1780021 - 1) * 100, 1)},
    {'kontrolli': 'Shuma e komunave = totali kombëtar (Global2 2025)', 'vlera_a': int(sum(series('g2', 'komunë', u['id'])[G2Y.index(2025)] for u in MUN)),
     'vlera_b': int(nat['g2'][G2Y.index(2025)]), 'diferenca_pct': 0.0},
    {'kontrolli': 'Sipërfaqja e Mitrovicës së Veriut në kufijtë geoBoundaries (km²)', 'vlera_a': AREA['M21'], 'vlera_b': None, 'diferenca_pct': None},
]
q[3]['diferenca_pct'] = r((q[3]['vlera_a'] / q[3]['vlera_b'] - 1) * 100, 2)
dump('quality.json', q, [('census2024.py', CENSUS_CODE)])

# ---------- 7. Simplified boundaries (object, not rows) ----------
from shapely.geometry import mapping
feats = []
for f in geo['features']:
    gsh = shape(f['geometry']).simplify(0.002, preserve_topology=True)
    mp = mapping(gsh)
    def rnd(c):
        return [rnd(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 4), round(c[1], 4)]
    feats.append({'type': 'Feature', 'properties': {'id': f['properties']['id'], 'emri': f['properties']['name_sq']},
                  'geometry': {'type': mp['type'], 'coordinates': rnd(mp['coordinates'])}})
json.dump({'type': 'FeatureCollection', 'features': feats}, open(os.path.join(OUT, 'municipalities.json'), 'w'), separators=(',', ':'))
print('done', len(ind), len(sc), len(pyr), len(deg_rows), len(conc_rows), len(cls_rows))
