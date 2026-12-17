"""Чтение SoundFont 2/3 (stdlib): пресеты, зоны и сырые записи. Записи в sf3 сжаты Ogg Vorbis, их раскрывает ffmpeg (см. build_band.py)."""
import struct

G = dict(start=0, end=1, loop_start=2, loop_end=3, start_coarse=4, filter_fc=8, pan=17, attack=34, hold=35, decay=36, sustain=37, release=38,
         instrument=41, key=43, vel=44, loop_start_coarse=45, attenuation=48, loop_end_coarse=50, coarse=51, fine=52, sample=53, modes=54, scale=56, root=58)
NAMES = {v: k for k, v in G.items()}
SIGNED = {0, 1, 2, 3, 4, 8, 17, 34, 35, 36, 38, 45, 48, 50, 51, 52}


def chunks(buf, at, end):
    while at + 8 <= end:
        cid, size = buf[at:at + 4], struct.unpack_from('<I', buf, at + 4)[0]
        if at + 8 + size > end:
            raise ValueError('SoundFont: кусок выходит за край файла')
        yield cid, at + 8, size
        at += 8 + size + (size & 1)


class SoundFont:
    def __init__(self, path):
        with open(path, 'rb') as f:
            self.buf = f.read()
        if self.buf[:4] != b'RIFF' or self.buf[8:12] != b'sfbk':
            raise ValueError('Это не SoundFont')
        raw = {}
        for cid, at, size in chunks(self.buf, 12, len(self.buf)):
            if cid == b'LIST':
                for sub, a, n in chunks(self.buf, at + 4, at + size):
                    raw[sub] = (a, n)
        self.smpl = raw[b'smpl'][0]
        rows = lambda cid, fmt: list(struct.iter_unpack(fmt, self.buf[raw[cid][0]:raw[cid][0] + raw[cid][1]]))
        self.phdr, self.pbag, self.pgen = rows(b'phdr', '<20sHHHIII'), rows(b'pbag', '<HH'), rows(b'pgen', '<H2s')
        self.inst, self.ibag, self.igen = rows(b'inst', '<20sH'), rows(b'ibag', '<HH'), rows(b'igen', '<H2s')
        self.shdr = rows(b'shdr', '<20sIIIIIBbHH')

    def _zones(self, bags, gens, first, last, link):
        base, out = {}, []
        for b in range(first, last):
            z = {}
            for op, amt in gens[bags[b][0]:bags[b + 1][0]]:
                if op in (43, 44):
                    z[NAMES[op]] = (amt[0], amt[1])
                elif op in NAMES:
                    z[NAMES[op]] = struct.unpack('<h' if op in SIGNED else '<H', amt)[0]
            if link in z:
                out.append({**base, **z})
            elif b == first:
                base = z
        return out

    def presets(self):
        return {(p[2], p[1]): (p[0].split(b'\0')[0].decode('latin1'), i) for i, p in enumerate(self.phdr[:-1])}

    def zones(self, bank, program, key, vel):
        """Зоны записей, которые звучат у этой ноты: общие настройки пресета прибавлены к настройкам инструмента."""
        i = self.presets()[(bank, program)][1]
        hit = lambda z: z.get('key', (0, 127))[0] <= key <= z.get('key', (0, 127))[1] and z.get('vel', (0, 127))[0] <= vel <= z.get('vel', (0, 127))[1]
        out = []
        for pz in filter(hit, self._zones(self.pbag, self.pgen, self.phdr[i][3], self.phdr[i + 1][3], 'instrument')):
            n = pz['instrument']
            for iz in filter(hit, self._zones(self.ibag, self.igen, self.inst[n][1], self.inst[n + 1][1], 'sample')):
                z = dict(iz)
                for k in ('attenuation', 'coarse', 'fine'):
                    z[k] = iz.get(k, 0) + pz.get(k, 0)
                name, start, end, ls, le, rate, root, corr, link, typ = self.shdr[iz['sample']]
                z.update(name=name.split(b'\0')[0].decode('latin1'), rate=rate, root=iz.get('root', root), corr=corr, type=typ, loop=(ls, le), span=(start, end))
                out.append(z)
        return out

    def data(self, zone):
        """Байты записи: sf3 — готовый файл Ogg, sf2 — 16-битные отсчёты."""
        a, b = zone['span']
        return ('ogg', self.buf[self.smpl + a:self.smpl + b]) if zone['type'] & 0x10 else ('pcm', self.buf[self.smpl + a * 2:self.smpl + b * 2])
