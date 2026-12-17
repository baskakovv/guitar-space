#!/usr/bin/env python3
"""Сборка песен этапа «Обучение» из краткой записи в app/content/songs/<id>.json.

Запись: нота буквой и октавой (как звучит) + длительность: e — восьмая, без буквы — четверть, q. — с точкой, h — половинная,
h. — половинная с точкой, w — целая, t — шестнадцатая; R — пауза; [G3 B3 E4] — удар сразу по нескольким струнам. «|» — черта такта.
Уровни: зелёный — главные ноты (шаг grid долей), жёлтый — мелодия, красный — она же быстрее (или своя запись red).

Мелодии: народные, классика (авторы умерли больше 70 лет назад) и свои (own). Сверка народных: «Берёзка» — разбор по Кодаю
(mi re do ti la; ti do re do ti la), «Как под горкой» и «Во саду ли» — детсадовская методичка с цветными нотами.
"""
import json
import os
import re
import sys

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'app', 'content', 'songs')
SF = {'D3': '4-0', 'E3': '4-2', 'F3': '4-3', 'G3': '3-0', 'A3': '3-2', 'Bb3': '3-3', 'B3': '2-0', 'C4': '2-1', 'D4': '2-3', 'D#4': '2-4',
      'E4': '1-0', 'F4': '1-1', 'F#4': '1-2', 'G4': '1-3', 'A4': '1-5'}
DUR = {'': 1, 'e': 0.5, 't': 0.25, 'e.': 0.75, '.': 1.5, 'h': 2, 'h.': 3, 'w': 4}
NOTE = r'[A-G][#b]?\d'
CHORD_SF = {'Em': '[G3 B3 E4]', 'C': '[G3 C4 E4]', 'G7': '[G3 B3 F4]', 'Am': '[A3 C4 E4]', 'G': '[G3 B3 G4]'}


def parse_bar(text):
    out = []
    for tok in re.findall(r'\[[^\]]+\]\S*|\S+', text):
        m = re.fullmatch(r'(R|\[[^\]]+\]|%s)(e\.|h\.|e|t|h|w|\.)?' % NOTE, tok)
        if not m:
            sys.exit('не понимаю «%s»' % tok)
        d = DUR[m.group(2) or '']
        what = m.group(1)
        if what == 'R':
            out.append({'rest': True, 'd': d})
        elif what[0] == '[':
            out.append({'sf': [SF[n] for n in what[1:-1].split()], 'd': d})
        else:
            out.append({'sf': SF[what], 'd': d})
    return out


def parse(text):
    return [parse_bar(b) for b in text.split('|') if b.strip()]


def simplify(bar, grid):
    """Главные ноты: то, что звучит в начале каждого шага сетки, тянется до следующего."""
    total = sum(n['d'] for n in bar)
    if total % grid:
        return bar
    out, at = [], 0
    starts = []
    for n in bar:
        starts.append((at, n))
        at += n['d']
    t = 0
    while t < total:
        on = [n for s, n in starts if abs(s - t) < 1e-9]
        if not on:  # в этом месте тянется прошлая нота
            out[-1]['d'] += grid
        elif on[0].get('rest'):
            if out and out[-1].get('rest'):
                out[-1]['d'] += grid
            else:
                out.append({'rest': True, 'd': grid})
        else:
            out.append({'sf': on[0]['sf'], 'd': grid})
        t += grid
    return out


def song(sid, title, melody, chords, tempo, meter=4, key='C', grid=2, style=None, form=None, pickup=False, own=False,
         green=None, red=None, extra=None, by=None):
    yellow = parse(melody)
    g = parse(green) if green else [b if pickup and i == 0 else simplify(b, grid) for i, b in enumerate(yellow)]
    ch = [None if c.strip() in ('-', '') else c.strip() for c in chords.split('|')]
    if len(ch) != len(yellow):
        sys.exit('%s: тактов %d, аккордов %d' % (sid, len(yellow), len(ch)))
    s = {'id': sid, 'title': title, 'meter': [meter, 4], 'key': key, 'tempo': dict(zip(('green', 'yellow', 'red'), tempo)),
         'bars': {'green': g, 'yellow': yellow, 'red': parse(red) if red else yellow}, 'chords': ch,
         'accompaniment': {'bass': True, 'pad': []}}
    if not extra:
        s['accompaniment'].update(melody='yellow', melodyShift=12)
    if style:
        s['band'] = {'style': style}
    if form:
        s['form'] = form
    if pickup:
        s['pickup'] = True
    if own:
        s['own'] = True
    if by:
        s['by'] = by
    if extra:  # мелодию ведёт оркестр, ребёнок играет аккорды
        bars = []
        for b in extra.split('|'):
            at, row = 0, []
            for tok in b.split():
                m = re.fullmatch(r'(R|\d+)(e\.|h\.|e|t|h|w|\.)?', tok)
                d = DUR[m.group(2) or '']
                if m.group(1) != 'R':
                    row.append({'at': at, 'd': d, 'midi': int(m.group(1))})
                at += d
            bars.append(row)
        s['extra'] = [{'bars': bars}]
    return s


def strums(progress, pattern):
    """Удары по аккордам такт за тактом: pattern — длительности через пробел."""
    return ' | '.join(' '.join(CHORD_SF[c] + ('' if d == 'q' else d) for d in pattern.split()) for c in progress.split())


def build():
    S = []
    add = lambda *a, **k: S.append(song(*a, **k))
    # ---------- Ритмус ----------
    add('shagi', 'Шаги по Ритмусу',
        'E4 E4 B3 B3 | G3 G3 B3 B3 | E4 E4 G3 G3 | B3 B3 B3 B3 | E4 B3 G3 B3 | E4 B3 G3 B3 | E4 E4 B3 B3 | E4 E4 E4 E4',
        'Em | G | C | G | Em | G | Em | Em', (70, 80, 96), key='Em', own=True,
        green='E4 E4 E4 E4 | B3 B3 B3 B3 | E4 E4 E4 E4 | B3 B3 B3 B3 | E4 E4 E4 E4 | B3 B3 B3 B3 | B3 B3 B3 B3 | E4 E4 E4 E4')
    add('tss', 'Тсс! Пустой вагон',
        'E4 E4 E4 R | D4 D4 D4 R | C4 C4 C4 R | B3 B3 B3 R | C4 D4 E4 R | B3 C4 D4 R | A3 B3 C4 R | B3 R A3 R',
        'Am | G | F | E | Am | G | F | E Am', (66, 76, 92), key='Am', own=True, grid=1,
        green='E4 E4 E4 R | E4 E4 E4 R | G3 G3 G3 R | B3 B3 B3 R | E4 E4 E4 R | G3 G3 G3 R | E4 E4 E4 R | B3 R E4 R')
    add('luna', 'При свете луны',
        'C4 C4 C4 D4 | E4h D4h | C4 E4 D4 D4 | C4w | D4 D4 D4 D4 | A3h A3h | D4 C4 B3 A3 | G3w',
        'C | C G7 | C G7 | C | G | Dm | G | G', (66, 76, 90), form=[0, 1, 2, 3, 0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3], by='французская народная')
    add('dozhd', 'Дождик по крыше',
        'E4e E4e G4 E4e E4e G4 | D4e D4e F4 D4e D4e F4 | E4e E4e G4 E4 C4 | D4 D4 D4 R | '
        'E4e E4e G4 E4e E4e G4 | F4e F4e F4 D4e D4e D4 | E4e D4e C4 D4e C4e B3 | C4 C4 C4 R',
        'C | G7 | C | G7 | C | G7 | C G7 | C', (62, 72, 88), style='dance', own=True, grid=1)
    add('bereza', 'Во поле берёза стояла',
        'E4e E4e E4e E4e | D4 C4e C4e | B3 A3 | E4e E4e G4e E4e | D4e D4e C4e C4e | B3 A3 | B3 C4 | D4 C4e C4e | B3 A3',
        'Am | Dm Am | E Am | C | G Am | E Am | E Am | Dm Am | E Am', (56, 66, 80), meter=2, key='Am', grid=1,
        form=[0, 1, 2, 3, 4, 5, 6, 7, 8, 6, 7, 8], by='русская народная')
    add('marsh', 'Марш Тактика',
        'D4e D4e D4 B3 G3 | D4e D4e D4 B3h | E4e E4e E4 C4 G3 | D4 B3 D4 R | E4 G4 E4h | D4 B3 G3h | A3e A3e A3 C4 A3 | B3 A3 G3h',
        'G | G | C | G | C | G | D7 | G', (66, 78, 94), key='G', own=True, grid=1)
    # ---------- Нотия ----------
    add('ogonki', 'Три огонька',
        'E4 F4 G4h | G4 F4 E4h | E4 G4 F4 E4 | F4 G4 E4h | E4 E4 F4 F4 | G4 G4 G4h | G4 F4 E4 F4 | E4w',
        'C | C | C | G7 C | C F | C | C | C', (62, 74, 90), own=True,
        green='E4h G4h | G4h E4h | E4h F4h | G4h E4h | E4h F4h | G4w | G4h E4h | E4w')
    add('yagnenok', 'Ягнёнок Мэри',
        'E4 D4 C4 D4 | E4 E4 E4h | D4 D4 D4h | E4 G4 G4h | E4 D4 C4 D4 | E4 E4 E4 E4 | D4 D4 E4 D4 | C4w',
        'C | C | G7 | C | C | C | G7 | C', (66, 80, 96), by='американская народная')
    add('utro', 'Утро на Нотии',
        'C4 E4 G4h | F4 E4 D4h | E4 D4 C4 E4 | D4w | C4 E4 G4h | F4 E4 D4 F4 | E4 C4 D4h | C4w',
        'C | Dm | C | G | C | Dm | C G7 | C', (60, 70, 84), style='lullaby', own=True)
    add('saints', 'Когда святые маршируют',
        'R C4 E4 F4 | G4w | R C4 E4 F4 | G4w | R C4 E4 F4 | G4h E4h | C4h E4h | D4w | R E4 E4 D4 | C4h. C4 | E4h G4 G4 | F4h E4 F4 | G4h E4h | C4h D4h | C4w',
        '- | C | C | C | C | C | C | G7 | C | C | C | F | C | G7 | C', (84, 100, 124), by='спиричуэл', grid=1)
    add('oda', 'Ода к радости',
        'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4 D4 D4h | E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4 C4 C4h | '
        'D4 D4 E4 C4 | D4 E4e F4e E4 C4 | D4 E4e F4e E4 D4 | C4 D4 G3h',
        'C | G7 | C | C G7 | C | G7 | C | G7 C | G7 C | G7 C | G7 | D7 G', (66, 80, 100), by='Людвиг ван Бетховен',
        form=[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 4, 5, 6, 7],
        red='E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4. D4e D4h | E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4. C4e C4h | '
            'D4 D4 E4 C4 | D4 E4e F4e E4 C4 | D4 E4e F4e E4 D4 | C4 D4 G3h')
    add('largo', 'Песня далёкой звезды',
        'E4. G4e G4h | E4. D4e C4h | D4 E4 G4. E4e | D4w | E4. G4e G4h | E4. D4e C4h | D4 E4 D4. C4e | C4w',
        'C | C | G7 | G7 | C | C | G7 | C', (52, 60, 72), style='lullaby', by='Антонин Дворжак')
    # ---------- Песенная ----------
    add('zvezda', 'Маленькая звезда',
        'G3 G3 D4 D4 | E4 E4 D4h | C4 C4 B3 B3 | A3 A3 G3h | D4 D4 C4 C4 | B3 B3 A3h',
        'G | C G | C G | D7 G | G C | G D7', (66, 80, 96), key='G', form=[0, 1, 2, 3, 4, 5, 4, 5, 0, 1, 2, 3], by='французская народная')
    add('vals', 'Вальс Басика',
        'C4 E4 G4 | F4h D4 | B3 D4 F4 | E4h. | E4 C4 G3 | A3h C4 | B3 A3 B3 | C4h. | C4 E4 G4 | F4h D4 | B3 D4 F4 | E4h. | G4 F4 E4 | D4 C4 A3 | G3 B3 D4 | C4h.',
        'C | G7 | G7 | C | C | F | G7 | C | C | G7 | G7 | C | C | F | G7 | C', (84, 100, 120), meter=3, own=True, grid=3)
    add('gorka', 'Как под горкой',
        'C4e C4e D4e D4e | E4e E4e F4 | E4e E4e D4e D4e | C4e C4e C4 | C4 D4 | E4e E4e F4 | E4e E4e D4 | C4e C4e C4',
        'C | C F | C G7 | C | C G7 | C F | C G7 | C', (58, 72, 90), meter=2, grid=1, form=[0, 1, 2, 3, 4, 5, 6, 7, 4, 5, 6, 7], by='русская народная')
    add('sadu', 'Во саду ли, в огороде',
        'F4e F4e E4e E4e | D4e D4e D4e E4e | F4e F4e E4e E4e | D4 D4 | C4e C4e B3e B3e | A3e A3e A3e B3e | C4e C4e B3e B3e | A3 A3',
        'Dm Am | Dm | Dm Am | Dm | Am E | Am | Am E | Am', (54, 68, 86), meter=2, key='Am', grid=1, by='русская народная')
    add('rok', 'Космический рок',
        'E4e E4e G4 E4e E4e D4 | B3 D4 B3h | E4e E4e G4 E4e D4e B3 | A3 B3 A3h | E4e E4e G4 E4e E4e D4 | B3 D4 B3h | G3 A3 B3 D4 | E4 E4 E4h',
        'Em | G | Em | D | Em | G | G D | Em', (72, 88, 108), key='Em', style='dance', own=True, grid=1)
    add('birthday', 'С днём рождения',
        'G3e G3e | A3 G3 C4 | B3h G3e G3e | A3 G3 D4 | C4h G3e G3e | G4 E4 C4 | B3 A3 F4e F4e | E4 C4 D4 | C4h.',
        '- | C | G7 | G7 | C | C | F | C C G7 | C', (76, 92, 112), meter=3, pickup=True, grid=1, by='сёстры Хилл, 1893')
    add('korobeyniki', 'Коробейники',
        'E4 B3e C4e D4 C4e B3e | A3 A3e C4e E4 D4e C4e | B3. C4e D4 E4 | C4 A3 A3h | D4. F4e A4 G4e F4e | E4. C4e E4 D4e C4e | B3. C4e D4 E4 | C4 A3 A3h',
        'E7 | Am | E7 | Am | Dm | C | E7 | Am', (60, 76, 100), key='Am', style='dance', form=[0, 1, 2, 3, 4, 5, 6, 7, 4, 5, 6, 7], by='русская народная', grid=1,
        green='E4 B3 D4 B3 | A3h E4 C4 | B3 B3 D4 E4 | C4 A3 A3h | D4h F4 D4 | E4h E4 C4 | B3 B3 D4 E4 | C4 A3 A3h')
    # ---------- Кристаллия ----------
    add('eho', 'Эхо в пещере', strums('Em Em Em Em Em Em Em Em', 'q q q q'), 'Em | C | G | Em | Em | C | G | Em', (60, 72, 88), key='Em', own=True, style='lullaby',
        green=strums('Em Em Em Em Em Em Em Em', 'h h'), red=strums('Em Em Em Em Em Em Em Em', 'q q e e q'),
        extra='79h 76h | 79 76 72h | 74 71 74h | 76w | 83h 79h | 84 79 76h | 83 79 74h | 76w')
    add('yagnenok-ak', 'Ягнёнок: аккорды', strums('C C G7 C C C G7 C', 'h h'), 'C | C | G7 | C | C | C | G7 | C', (60, 74, 90), by='американская народная',
        green=strums('C C G7 C C C G7 C', 'w'), red=strums('C C G7 C C C G7 C', 'q q q q'),
        extra='76 74 72 74 | 76 76 76h | 74 74 74h | 76 79 79h | 76 74 72 74 | 76 76 76 76 | 74 74 76 74 | 72w')
    add('kristally', 'Песня кристаллов', strums('Em C Em C Em C Em Em', 'h h'), 'Em | C | Em | C | Em | C | Em | Em', (60, 72, 88), key='Em', own=True,
        green=strums('Em C Em C Em C Em Em', 'w'), red=strums('Em C Em C Em C Em Em', 'q q q q'), style='lullaby',
        extra='76 79 83h | 84h 79h | 83 79 76h | 72 76 79h | 76 79 83h | 84 83 79h | 79 78 76h | 76w')
    add('svet', 'Тёплый свет', strums('C Am G7 C C Am G7 C', 'h h'), 'C | Am | G7 | C | C | Am | G7 | C', (56, 68, 84), own=True,
        green=strums('C Am G7 C C Am G7 C', 'w'), red=strums('C Am G7 C C Am G7 C', 'q q q q'),
        extra='79 76 79h | 81 79 76h | 77 76 74h | 76w | 79 76 84h | 81 84 81h | 79 77 74h | 72w')
    add('king', 'В пещере горного короля',
        'A3e B3e C4e D4e E4e C4e E4 | D#4e B3e D#4 D4e Bb3e D4 | A3e B3e C4e D4e E4e C4e E4e A4e | G4e E4e C4e E4e G4h | A3 R A3 R | A3 A3 A3h',
        'Am | B Bb | Am | C | Am | Am', (56, 70, 96), key='Am', form=[0, 1, 2, 3, 0, 1, 2, 3, 4, 5], by='Эдвард Григ', grid=1)
    add('orkestr', 'Песня музыкантов',
        'G3 C4 E4 C4 | A3 C4 A3h | G3 C4 E4 C4 | D4 D4 D4h | E4 E4 D4 C4 | F4 F4 E4 D4 | E4 C4 D4 B3 | C4h C4 R | '
        'G4 G4 E4h | F4e F4e F4 D4h | D4e E4e F4 D4h | E4e E4e E4 C4h | G4 G4 E4h | F4 E4 D4 F4 | E4e D4e C4 D4 B3 | C4 E4 C4h',
        'C | F | C | G | C | Dm | C G7 | C | C | Dm | G7 | C | C | Dm | C G7 | C', (72, 88, 108), style='dance', own=True, grid=1)
    return S


def dumps(s):
    """Такт — одной строкой: так удобнее читать и сравнивать."""
    txt = json.dumps(s, ensure_ascii=False, indent=1)
    flat = lambda o: json.dumps(o, ensure_ascii=False)
    out = {k: v for k, v in s.items() if k not in ('bars', 'extra')}
    txt = json.dumps(out, ensure_ascii=False, indent=1)[:-2]
    txt += ',\n "bars": {\n' + ',\n'.join('  "%s": [\n%s\n  ]' % (lv, ',\n'.join('   ' + flat(b) for b in s['bars'][lv])) for lv in s['bars']) + '\n }'
    if 'extra' in s:
        txt += ',\n "extra": [ { "bars": [\n%s\n ] } ]' % ',\n'.join('  ' + flat(b) for b in s['extra'][0]['bars'])
    return txt + '\n}\n'


if __name__ == '__main__':
    for s in build():
        t = dumps(s)
        json.loads(t)
        with open(os.path.join(OUT, s['id'] + '.json'), 'w', encoding='utf-8') as f:
            f.write(t)
    print('песен:', len(build()))
