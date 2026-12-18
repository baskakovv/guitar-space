#!/usr/bin/env python3
"""Генерация голоса Аккордия через ElevenLabs. Инкрементально: берёт только новые/изменённые реплики."""
import argparse, hashlib, json, os, subprocess, sys, time, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(ROOT, 'app', 'content')
VOICE_DIR = os.path.join(ROOT, 'app', 'audio', 'voice')


def text_hash(s):
    return hashlib.sha1(s.encode('utf-8')).hexdigest()[:10]


def _walk(o, out):
    if isinstance(o, list):
        for x in o:
            _walk(x, out)
    elif isinstance(o, dict):
        if isinstance(o.get('id'), str) and isinstance(o.get('text'), str):
            line = {'id': o['id'], 'text': o['text']}
            if 'tts' in o:
                line['tts'] = o['tts']
            if 'who' in o:
                line['who'] = o['who']
            out.append(line)
        for v in o.values():
            _walk(v, out)


def collect_lines(content_dir):
    out = []
    ld = os.path.join(content_dir, 'lessons')
    if os.path.isdir(ld):
        for name in sorted(os.listdir(ld)):
            if name.endswith('.json') and not name.startswith('_'):
                with open(os.path.join(ld, name), encoding='utf-8') as f:
                    _walk(json.load(f), out)
    tr = os.path.join(content_dir, 'trainings.json')
    if os.path.exists(tr):  # тренировки: реплики шагов (prompt, text) с id t01-…
        with open(tr, encoding='utf-8') as f:
            _walk(json.load(f), out)
    terms = os.path.join(content_dir, 'terms.json')
    if os.path.exists(terms):  # словарик: голос читает explain (или tts), id T-<id>
        with open(terms, encoding='utf-8') as f:
            for t in json.load(f):
                line = {'id': 'T-' + t['id'], 'text': t['explain']}
                if 'tts' in t:
                    line['tts'] = t['tts']
                out.append(line)
    common = os.path.join(content_dir, 'common.json')
    if os.path.exists(common):
        with open(common, encoding='utf-8') as f:
            data = json.load(f)
        _walk(data, out)
        # длинные объяснения шагов карточки: у шага есть id и text (короткая реплика), а explain отдельное поле; id как у stepLine в JS
        for group in (data.get('howTo') or {}).values():
            for step in group if isinstance(group, list) else []:
                if isinstance(step.get('id'), str) and isinstance(step.get('explain'), str):
                    out.append({'id': step['id'] + '-explain', 'text': step['explain']})
    return out


def spoken(line):
    return line.get('tts') or line['text']


def voice_for(line, voices):
    """Голос реплики: у героя сюжета (поле who) свой, у остальных — Аккордия."""
    key = line.get('who', 'akk')
    key = 'akkordiy' if key == 'akk' else key
    if key not in voices:
        sys.exit('Нет голоса «%s» в tools/voices.json (реплика %s)' % (key, line['id']))
    return voices[key]


def plan_jobs(lines, manifest, voice_dir, force=False):
    """force — заново все переданные реплики (переозвучка новой моделью), иначе только новые и изменённые."""
    jobs = []
    for l in lines:
        if not force and manifest.get(l['id']) == text_hash(spoken(l)) and os.path.exists(os.path.join(voice_dir, l['id'] + '.mp3')):
            continue
        jobs.append(l)
    return jobs


def read_key():
    with open(os.path.join(ROOT, '.env'), encoding='utf-8') as f:
        for raw in f:
            k, sep, v = raw.strip().partition('=')
            if sep and k.strip() == 'ELEVENLABS_API_KEY':
                return v.strip().strip('"\'')
    sys.exit('ELEVENLABS_API_KEY не найден в .env')


def synth(text, voice, key):
    url = 'https://api.elevenlabs.io/v1/text-to-speech/%s?output_format=mp3_44100_64' % voice['voice_id']
    body = json.dumps({'text': text, 'model_id': voice['model_id'], 'voice_settings': voice['settings']}).encode('utf-8')
    for attempt in range(3):
        req = urllib.request.Request(url, data=body, method='POST', headers={
            'xi-api-key': key, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg'})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            detail = e.read().decode('utf-8', 'replace')[:500]
            print('HTTP %s: %s' % (e.code, detail), file=sys.stderr)
            if (e.code == 429 or e.code >= 500) and attempt < 2:
                time.sleep(5 * (attempt + 1))
                continue
            raise SystemExit(1)
        except urllib.error.URLError as e:
            print('Сеть: %s' % e.reason, file=sys.stderr)
            if attempt < 2:
                time.sleep(5 * (attempt + 1))
                continue
            raise SystemExit(1)


def louder(audio, db):
    """Тихий голос (шёпот, звонкая сова) поднимаем до остальных: иначе рядом с Аккордием реплику не расслышать."""
    if not db:
        return audio
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', '-af', 'volume=%sdB,alimiter=limit=0.94:level=false' % db,
                        '-b:a', '64k', '-f', 'mp3', 'pipe:1'], input=audio, capture_output=True, check=True)
    return r.stdout


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--only', default='')
    ap.add_argument('--max-chars', type=int, default=30000)
    ap.add_argument('--force', action='store_true', help='переозвучить реплики из --only, даже если текст не менялся')
    a = ap.parse_args()
    if a.force and not a.only:
        sys.exit('--force только вместе с --only: случайно переозвучить всё — дорого')

    os.makedirs(VOICE_DIR, exist_ok=True)
    mpath = os.path.join(VOICE_DIR, 'manifest.json')
    manifest = json.load(open(mpath, encoding='utf-8')) if os.path.exists(mpath) else {}
    lines = collect_lines(CONTENT)
    if a.only:
        pre = [p.strip() for p in a.only.split(',') if p.strip()]
        lines = [l for l in lines if any(l['id'].startswith(p) for p in pre)]
    jobs = plan_jobs(lines, manifest, VOICE_DIR, force=a.force)
    chars = sum(len(spoken(l)) for l in jobs)
    print('К генерации: %d реплик, %d символов (всего реплик: %d)' % (len(jobs), chars, len(lines)))
    if chars > a.max_chars:
        sys.exit('Превышен лимит --max-chars %d' % a.max_chars)
    if a.dry_run or not jobs:
        return
    voices = json.load(open(os.path.join(ROOT, 'tools', 'voices.json'), encoding='utf-8'))
    for l in jobs:
        voice_for(l, voices)  # все голоса есть — ещё до первой оплаченной реплики
    key = read_key()
    for i, l in enumerate(jobs, 1):
        voice = voice_for(l, voices)
        audio = louder(synth(spoken(l), voice, key), voice.get('gain_db', 0))
        path = os.path.join(VOICE_DIR, l['id'] + '.mp3')
        tmp = path + '.tmp'
        with open(tmp, 'wb') as f:
            f.write(audio)
        os.replace(tmp, path)
        manifest[l['id']] = text_hash(spoken(l))
        tmpm = mpath + '.tmp'
        with open(tmpm, 'w', encoding='utf-8') as f:
            json.dump(manifest, f, ensure_ascii=False, indent=1, sort_keys=True)
        os.replace(tmpm, mpath)
        print('[%d/%d] %s' % (i, len(jobs), l['id']))


if __name__ == '__main__':
    main()
