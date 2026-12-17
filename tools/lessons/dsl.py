"""Короткая запись уроков: каждая функция — один шаг. Номера реплик ставит build_lessons.py."""
BLOCK = {'r': 'ritual', 'w': 'warmup', 'n': 'new', 'g': 'game', 's': 'song', 'f': 'final'}
FINGERS = {'1': 'im', '2': 'im', '3': 'p'}


def line(text, tts=None, **extra):
    o = {'id': None, 'text': text}
    if tts:
        o['tts'] = tts
    o.update(extra)
    return o


def step(kind, block, dad=None, **fields):
    o = {'type': kind, 'block': BLOCK[block]}
    o.update({k: v for k, v in fields.items() if v is not None})
    if dad:
        o['dad'] = dad
    return o


def story(block, *frames, bg=None):
    return step('story', block, bg=f'assets/bg/{bg}.webp' if bg else None, frames=[line(t, who=w, pose=p) for w, p, t in frames])


def say(block, text, pose='explain', show=None, dad=None, tts=None):
    s = {'type': 'say', 'block': BLOCK[block], **line(text, tts), 'pose': pose}
    if show:
        s['show'] = show
    if dad:
        s['dad'] = dad
    return s


def check():
    return step('checkStrings', 'r')


def train(pattern, meter=4):
    return {'kind': 'train', 'pattern': pattern, 'meter': meter}


def staff(*notes):
    return {'kind': 'staff', 'notes': list(notes)}


def frets(*marks):
    """('1-1', 1) — нота и палец левой руки; '1-0' — открытая струна."""
    return {'kind': 'fretboard', 'labels': 'notes', 'marks': [{'sf': m} if isinstance(m, str) else {'sf': m[0], 'finger': m[1]} for m in marks]}


def tab(song, level, a, b):
    return {'kind': 'tab', 'song': song, 'level': level, 'bars': [a, b], 'labels': 'notes'}


def pulse(block, text, beats=12, tempo=72, action='clap', dad=None):
    return step('pulse', block, dad, prompt=line(text), beats=beats, tempo=tempo, action=action)


def rhythm(block, text, pattern, ways, meter=4, tempo=70, string=1, rounds=None, dad=None):
    ways = ways.split()
    return step('rhythm', block, dad, prompt=line(text), pattern=pattern, meter=meter, tempo=tempo, ways=ways, string=string if 'string' in ways else None, rounds=rounds)


def echo(block, text, *patterns, string=1, tempo=72, dad=None):
    return step('echo', block, dad, prompt=line(text), patterns=list(patterns), input='string' if string else 'clap', string=string or None, tempo=tempo)


def melt(block, text, targets, rounds=8, label='note', dad=None):
    return step('melt', block, dad, prompt=line(text), targets=targets.split(), rounds=rounds, label=label)


def meteors(block, text, targets, rounds=9, fall=12, label='note', dad=None):
    return step('meteors', block, dad, prompt=line(text), targets=targets.split(), rounds=rounds, fallSec=fall, label=label)


def ear(block, text, game, what, rounds=5, dad=None):
    key = 'chords' if game == 'major-minor' else 'strings'
    return step('ear', block, dad, prompt=line(text), game=game, rounds=rounds, **{key: what})


def sing(block, text, notes, rated=False, dad=None):
    return step('sing', block, dad, prompt=line(text), notes=notes.split(), rated=rated)


def quiz(block, text, items, ask='name', dad=None):
    return {'type': 'quiz', 'block': BLOCK[block], **line(text), 'kind': 'note', 'ask': ask, 'items': items.split(), **({'dad': dad} if dad else {})}


def mistake(block, text, right, wrong, explain, show=None, dad=None):
    return step('mistake', block, dad, prompt=line(text), show=show, options=[{'label': right, 'correct': True}, {'label': wrong, 'correct': False}], explain=line(explain))


def song(block, text, sid, level, bars=None, wait=False, tempo=None, guests=None, concert=False, strum=False, repeats=1, dad=None):
    return step('song', block, dad, prompt=line(text), song=sid, level=level, repeats=repeats, bars=list(bars) if bars else None, tempo=tempo,
                practice='wait' if wait else None, perform=True if concert else None, concert=True if concert else None,
                ladder=[round(tempo * .85 / 5) * 5, tempo] if concert else None,  # концерт сразу живой, а не на нижней ступени
                guests=guests.split() if guests else None, finger='p' if strum else FINGERS)


def chord(block, text, chords, parts, changes=None, dad=None):
    return step('chord', block, dad, prompt=line(text), chords=chords.split(), parts=parts.split(), changes=changes)


def checklist(block, text, *items):
    return step('checklist', block, prompt=line(text), items=[{'icon': i, 'label': l} for i, l in items])


def record(block, text, title, seconds=60, dad=None):
    return step('record', block, dad, prompt=line(text), title=title, seconds=seconds)


def lesson(lid, title, kind, dad, *steps, notes=None):
    return {'id': lid, 'title': title, 'kind': kind, 'dad': dad, 'notes': notes, 'steps': list(steps) + [{'type': 'finish', 'block': 'final'}]}
