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


def build(root):
    files = collect(root)
    h = hashlib.sha1()
    for f in files:
        h.update(f.encode('utf-8') + b'\0')
        with open(os.path.join(root, f), 'rb') as fh:
            h.update(fh.read())
        h.update(b'\0')
    return {'version': h.hexdigest()[:10], 'files': files}


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(ROOT, 'precache.json'))
    ap.add_argument('--root', default=ROOT)
    a = ap.parse_args()
    data = build(a.root)
    with open(a.out, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    print(f"precache: {len(data['files'])} files, version {data['version']}", file=sys.stderr)
