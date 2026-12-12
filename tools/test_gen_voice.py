import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gen_voice as g


class GenVoiceTests(unittest.TestCase):
    def test_text_hash(self):
        self.assertEqual(g.text_hash('Привет, Фёдор!'), '73e7885b7a')

    def test_collect_lines_nested_and_skips_underscore(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, 'lessons'))
            lesson = {'id': 'K9', 'steps': [
                {'type': 'play', 'prompt': {'id': 'K9.p', 'text': 'Играй'},
                 'explain': [{'id': 'K9.e', 'text': 'Смотри', 'tts': 'Смо-три'}]}]}
            json.dump(lesson, open(os.path.join(d, 'lessons', 'K9.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            json.dump({'id': 'x', 'text': 'нет'}, open(os.path.join(d, 'lessons', '_schema.json'), 'w'))
            json.dump({'idle': [{'id': 'c.1', 'text': 'Привет'}]}, open(os.path.join(d, 'common.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            lines = g.collect_lines(d)
            self.assertEqual([l['id'] for l in lines], ['K9.p', 'K9.e', 'c.1'])
            self.assertEqual(lines[1]['tts'], 'Смо-три')
            self.assertNotIn('tts', lines[0])

    def test_plan_jobs(self):
        with tempfile.TemporaryDirectory() as d:
            a = {'id': 'a', 'text': 'Один'}
            b = {'id': 'b', 'text': 'Два'}
            c = {'id': 'c', 'text': 'Три'}
            for i in 'ab':
                open(os.path.join(d, i + '.mp3'), 'wb').write(b'x')
            manifest = {'a': g.text_hash('Один'), 'b': g.text_hash('старый'), 'c': g.text_hash('Три')}
            self.assertEqual([l['id'] for l in g.plan_jobs([a, b, c], manifest, d)], ['b', 'c'])

    def test_plan_uses_tts(self):
        with tempfile.TemporaryDirectory() as d:
            a = {'id': 'a', 'text': 'Один', 'tts': 'О-дин'}
            open(os.path.join(d, 'a.mp3'), 'wb').write(b'x')
            self.assertEqual(g.plan_jobs([a], {'a': g.text_hash('О-дин')}, d), [])


if __name__ == '__main__':
    unittest.main()
