#!/usr/bin/env python3
"""Сборка уроков четырёх планет из tools/lessons/*.py в app/content/lessons/<id>.json.

Правьте тексты в tools/lessons, затем запускайте этот скрипт: файлы R*, N*, P*, C* в app/content/lessons собраны им.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from lessons import kristallia, notia, pesennaya, ritmus  # noqa: E402

# Слова, в которых голос ошибается ударением или буквой: на экране остаётся обычный текст, меняется только озвучка.
SPEAK = {'Дворжак': 'Дво́ржак', 'затакт': 'зата́кт', 'досок': 'досо́к', 'пятом ладу': 'пятом ладу́', 'Буква «E» и маленькая «m»': 'Буква Е и маленькая эм',
         'Тс-с-с… ': 'Тссс! ', 'Зови зрителей': 'Зови́ зрителей', 'Значит, грустить — это тоже музыка?': 'Значит, грустить, это тоже музыка?'}


def number(obj, prefix, at):
    """Номера реплик по порядку: R1-01, R1-02 …"""
    if isinstance(obj, list):
        for x in obj:
            at = number(x, prefix, at)
    elif isinstance(obj, dict):
        if 'id' in obj and 'text' in obj:
            at += 1
            obj['id'] = f'{prefix}-{at:02d}'
            say = obj.get('tts', obj['text'])
            for word, spoken in SPEAK.items():
                say = say.replace(word, spoken)
            if say != obj['text']:
                obj['tts'] = say
        for v in obj.values():
            if isinstance(v, (dict, list)):
                at = number(v, prefix, at)
    return at


def main():
    n = chars = 0
    for planet, mod in (('ritmus', ritmus), ('notia', notia), ('pesennaya', pesennaya), ('kristallia', kristallia)):
        for l in mod.LESSONS:
            number(l['steps'], l['id'], 0)
            out = {'id': l['id'], 'planet': planet, 'title': l['title'], 'kind': l['kind'], 'dad': l['dad']}
            if l['notes']:
                out['teachesNotes'] = l['notes'].split()
            out['steps'] = l['steps']
            with open(os.path.join(ROOT, 'app/content/lessons', l['id'] + '.json'), 'w', encoding='utf-8') as f:
                json.dump(out, f, ensure_ascii=False, indent=2)
                f.write('\n')
            n += 1
    print('уроков:', n)


if __name__ == '__main__':
    main()
