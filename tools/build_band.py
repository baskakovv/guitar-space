#!/usr/bin/env python3
"""Записи музыкантов оркестра: из MuseScore_General.sf3 (лицензия MIT) вырезает только нужные ноты в app/audio/band.
Запуск: python3 tools/build_band.py путь/к/MuseScore_General.sf3 путь/к/MuseScore_General_License.md
Нужны numpy и ffmpeg. Сам набор (38 МБ) в репозиторий не кладём: https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/"""
import json, os, subprocess, sys
import numpy as np
from sf3 import SoundFont

SR = 44100
OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'audio', 'band'))
VEL = 90
# инструмент: пресет, ноты (родная высота записи, где она есть), секунды, вибрато, громкость (СКЗ первых 0,4 с)
PITCHED = {
    'bass': ((0, 32), [28, 32, 36, 41, 46, 50], 2.2, 0, 0.16),
    'violin': ((0, 40), [59, 62, 65, 68, 71, 74, 77, 80, 83, 86, 89, 92], 3.4, 11, 0.12),
    'keys': ((0, 0), [48, 52, 57, 60, 64, 67, 72, 76, 80, 85, 89], 2.4, 0, 0.12),
}
DRUMS = {'kick': (36, 0.45), 'snare': (38, 0.4), 'rim': (37, 0.3), 'hat': (42, 0.25), 'open': (46, 0.9), 'crash': (49, 1.8), 'tamb': (54, 0.35), 'shaker': (82, 0.25), 'block': (76, 0.25), 'triangle': (81, 1.2)}


def decode(sf, z):
    kind, data = sf.data(z)
    if kind == 'pcm':
        return np.frombuffer(data, '<i2').astype(np.float64) / 32768
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'ogg', '-i', 'pipe:0', '-f', 'f32le', '-ac', '1', '-ar', str(z['rate']), 'pipe:1'], input=data, stdout=subprocess.PIPE, check=True).stdout
    return np.frombuffer(raw, '<f4').astype(np.float64)


def cubic(x, pos):
    i = np.clip(pos.astype(int), 1, len(x) - 3)
    t = pos - i
    a, b, c, d = x[i - 1], x[i], x[i + 1], x[i + 2]
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))


def envelope(z, n):
    """Громкость во времени, как её задал автор набора: атака, полка, спад до уровня удержания."""
    sec = lambda k: 2 ** (z.get(k, -12000) / 1200)
    t = np.arange(n) / SR
    a, hold, dec, sus = sec('attack'), sec('hold'), sec('decay'), min(1000, max(0, z.get('sustain', 0)))
    cb = np.minimum(sus, np.maximum(0, t - a - hold) / dec * 1000)
    return np.minimum(1, t / max(a, 1e-4)) * 10 ** (-cb / 200)


def detune(y, key, at, to):
    """На сколько центов звук выше ноты key на отрезке at…to секунд: по скорости фазы основного тона."""
    f0 = 440 * 2 ** ((key - 69) / 12)
    z = y * np.exp(-2j * np.pi * f0 * np.arange(len(y)) / SR)
    w = int(SR * max(0.03, 3 / f0))
    ph = np.unwrap(np.angle(np.convolve(z, np.hanning(w) / w, 'same')[int(at * SR):int(to * SR)]))
    df = np.polyfit(np.arange(len(ph)) / SR, ph, 1)[0] / (2 * np.pi)
    return 1200 * np.log2((f0 + df) / f0)


def render(sf, bank, program, key, seconds, vibrato=0, tuned=True, shift=0):
    z = sf.zones(bank, program, key, VEL)[0]
    x = decode(sf, z)
    n = int(SR * seconds)
    semis = (key - z['root'] + z['coarse'] + (z['fine'] + z['corr'] + shift) / 100) if tuned else 0
    t = np.arange(n) / SR
    cents = vibrato * np.clip((t - 0.35) / 0.5, 0, 1) * np.sin(2 * np.pi * 5.3 * t)
    pos = np.cumsum(np.full(n, z['rate'] / SR) * 2 ** ((semis * 100 + cents) / 1200))
    pos -= pos[0]
    ls, le = (z['loop'][i] + z.get(a, 0) + 32768 * z.get(b, 0) for i, a, b in ((0, 'loop_start', 'loop_start_coarse'), (1, 'loop_end', 'loop_end_coarse')))
    if z.get('modes', 0) & 1 and le - ls > 8 and le <= len(x) - 3:
        pos = np.where(pos > le, ls + np.mod(pos - ls, le - ls), pos)
    live = pos < len(x) - 3
    return cubic(x, np.minimum(pos, len(x) - 3)) * live * envelope(z, n)


def tuned_note(sf, bank, prog, key, sec, vib):
    """Нота, настроенная точно по тянущейся части: живая запись и короткая петля сами по себе чуть врут."""
    at, to = (0.5, sec - 0.2) if vib else (0.15, 0.9)
    off = 0
    for _ in range(3):
        off += detune(render(sf, bank, prog, key, sec, shift=-off), key, at, to)
    return render(sf, bank, prog, key, sec, vib, shift=-off)


def finish(y, level, fade=0.12):
    f = int(SR * fade)
    y = y.copy()
    y[-f:] *= np.linspace(1, 0, f)
    rms = np.sqrt(np.mean(y[:int(SR * 0.4)] ** 2)) or 1
    y *= level / rms
    peak = np.abs(y).max()
    return y * min(1, 0.92 / peak)


def save(name, y, kbps):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', 'pipe:0', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', os.path.join(OUT, name)], input=y.astype('<f4').tobytes(), check=True)
    return name


def main(sf_path, license_path):
    sf = SoundFont(sf_path)
    os.makedirs(OUT, exist_ok=True)
    band = {'v': 1}
    for inst, ((bank, prog), keys, sec, vib, level) in PITCHED.items():
        band[inst] = {'sustain': inst == 'violin', 'notes': [{'midi': k, 'file': save(f'{inst}-{k}.mp3', finish(tuned_note(sf, bank, prog, k, sec, vib), level), 64)} for k in keys]}
    band['drums'] = {}
    for hit, (key, sec) in DRUMS.items():
        y = render(sf, 128, 0, key, sec, tuned=False)
        band['drums'][hit] = save(f'drum-{hit}.mp3', finish(y, 0.14 if hit not in ('crash', 'open', 'triangle') else 0.08, 0.08), 80)
    with open(os.path.join(OUT, 'band.json'), 'w', encoding='utf-8') as f:
        json.dump(band, f, ensure_ascii=False, indent=1)
    with open(license_path, encoding='utf-8') as f:
        text = f.read()
    with open(os.path.join(OUT, 'LICENSE.md'), 'w', encoding='utf-8') as f:
        f.write('Записи музыкантов вырезаны из набора MuseScore_General.sf3 (версия 0.2) инструментом tools/build_band.py: оставлены отдельные ноты, выровнена громкость.\nНиже — лицензия и авторы исходного набора без изменений.\n\n---\n\n' + text)


if __name__ == '__main__':
    main(*sys.argv[1:3])
