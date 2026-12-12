#!/usr/bin/env python3
"""Собирает app/precache.json: версия (sha1[:10] по всем файлам) и список файлов для офлайна.
Только stdlib. Запускается в CI перед публикацией. Файл в git не коммитится."""
import argparse, hashlib, json, os, re, sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app'))
SKIP_DIRS = {'mic-test', 'dev'}
SKIP_FILES = {'precache.json', 'sw.js', '.DS_Store'}


def collect(root):
    files = []
    for d, dirs, names in os.walk(root):
        rel_d = os.path.relpath(d, root)
        if rel_d == '.':
            dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
        dirs[:] = [x for x in dirs if not x.startswith('.')]
        for n in names:
            if n in SKIP_FILES or re.match(r'^_.*\.json$', n) or n.startswith('.'):
                continue
            rel = n if rel_d == '.' else os.path.join(rel_d, n)
            files.append(rel.replace(os.sep, '/'))
    return sorted(files)


STAMP_RE = re.compile(r"const VERSION = '[^']*';")
PLACEHOLDER = "const VERSION = '__VERSION__';"


def sw_bytes(root):
    p = os.path.join(root, 'sw.js')
    if not os.path.exists(p):
        return b''
    with open(p, encoding='utf-8') as fh:
        return STAMP_RE.sub(PLACEHOLDER, fh.read()).encode('utf-8')


def build(root):
    files = collect(root)
    h = hashlib.sha1()
    h.update(sw_bytes(root) + b'\0')  # логика воркера тоже меняет версию (sw.js нормализован без штампа)
    entries = []
    for f in files:
        h.update(f.encode('utf-8') + b'\0')
        with open(os.path.join(root, f), 'rb') as fh:
            data = fh.read()
        h.update(data)
        h.update(b'\0')
        # sha каждого файла: воркер при обновлении копирует из прежнего кэша то, что не изменилось, и качает только остальное
        entries.append({'url': f, 'sha': hashlib.sha1(data).hexdigest()[:16]})
    # files оставлен для совместимости (старый воркер и тесты); entries — то же самое с хэшами
    return {'version': h.hexdigest()[:10], 'files': files, 'entries': entries}


def stamp_sw(root, version):
    p = os.path.join(root, 'sw.js')
    with open(p, encoding='utf-8') as fh:
        src = fh.read()
    if not STAMP_RE.search(src):
        raise SystemExit('sw.js: нет строки const VERSION')
    with open(p, 'w', encoding='utf-8') as fh:
        fh.write(STAMP_RE.sub(f"const VERSION = '{version}';", src, count=1))


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(ROOT, 'precache.json'))
    ap.add_argument('--root', default=ROOT)
    ap.add_argument('--stamp-sw', action='store_true', help='записать версию в sw.js (только в CI, не коммитить)')
    a = ap.parse_args()
    data = build(a.root)
    with open(a.out, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    if a.stamp_sw:
        stamp_sw(a.root, data['version'])
    print(f"precache: {len(data['files'])} files, version {data['version']}", file=sys.stderr)
