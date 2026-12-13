# Kosovo Census 2024 (KAS, first final results, 19 Dec 2024) and Census 2011, usually resident population by municipality.
# Transcribed from citypopulation.de (which compiles KAS figures). For Leposaviq, Zubin Potok, Zveçan and
# North Mitrovica the figures are KAS estimates (both censuses were largely boycotted there).
import json, os
C = {  # id: (census2011, census2024)
 'M01': (40019, 27775), 'M02': (33997, 28896), 'M03': (58531, 48079), 'M04': (108610, 109255),
 'M05': (34827, 63949), 'M06': (94556, 78699), 'M07': (90178, 82980), 'M08': (10675, 18486),
 'M09': (9403, 8533), 'M10': (39289, 33008), 'M11': (6084, 3943), 'M12': (36085, 22868),
 'M13': (33409, 27716), 'M14': (38496, 30503), 'M15': (2556, 3041), 'M16': (13773, 9485),
 'M17': (57605, 55044), 'M18': (54613, 43888), 'M19': (5507, 5607), 'M20': (71909, 64742),
 'M21': (12326, 7920), 'M22': (6729, 4493), 'M23': (21549, 22815), 'M24': (1787, 3240),
 'M25': (96450, 82745), 'M26': (88499, 70975), 'M27': (198897, 227466), 'M28': (177781, 147246),
 'M29': (56208, 41799), 'M30': (3866, 2481), 'M31': (27324, 24308), 'M32': (6949, 10771),
 'M33': (50858, 40664), 'M34': (59722, 45749), 'M35': (46987, 35566), 'M36': (69870, 61528),
 'M37': (6616, 3385), 'M38': (7481, 2867),
}
EST = {'M16', 'M21', 'M37', 'M38'}
if __name__ == '__main__':
    assert sum(v[1] for v in C.values()) == 1602515, sum(v[1] for v in C.values())
    assert sum(v[0] for v in C.values()) == 1780021, sum(v[0] for v in C.values())
    print('ok')
