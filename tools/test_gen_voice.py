import array
import subprocess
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

    def test_hero_voice(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, 'lessons'))
            lesson = {'id': 'R1', 'steps': [{'type': 'story', 'frames': [{'who': 'drums', 'pose': 'wave', 'id': 'R1-01', 'text': 'Раз'}, {'who': 'akk', 'pose': 'wave', 'id': 'R1-02', 'text': 'Два'}]}, {'type': 'say', 'id': 'R1-03', 'text': 'Три'}]}
            json.dump(lesson, open(os.path.join(d, 'lessons', 'R1.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            voices = {'akkordiy': {'voice_id': 'A'}, 'drums': {'voice_id': 'D'}}
            self.assertEqual([g.voice_for(l, voices)['voice_id'] for l in g.collect_lines(d)], ['D', 'A', 'A'])
            with self.assertRaises(SystemExit):
                g.voice_for({'id': 'x', 'text': 'y', 'who': 'bass'}, voices)

    def test_collect_terms_json(self):
        with tempfile.TemporaryDirectory() as d:
            terms = [{'id': 'grif', 'word': 'гриф', 'explain': 'Гриф — ручка.'},
                     {'id': 'lad', 'word': 'лад', 'explain': 'Лад — порожек.', 'tts': 'Лад — по-рожек.'}]
            json.dump(terms, open(os.path.join(d, 'terms.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            lines = g.collect_lines(d)
            self.assertEqual([l['id'] for l in lines], ['T-grif', 'T-lad'])
            self.assertEqual(lines[0]['text'], 'Гриф — ручка.')
            self.assertNotIn('tts', lines[0])
            self.assertEqual(g.spoken(lines[1]), 'Лад — по-рожек.')

    def test_collect_trainings_json(self):
        with tempfile.TemporaryDirectory() as d:
            tr = {'trainings': [{'id': 't01', 'steps': [{'type': 'song', 'prompt': {'id': 't01-01', 'text': 'Играй.'}}]}]}
            json.dump(tr, open(os.path.join(d, 'trainings.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            lines = g.collect_lines(d)
            self.assertEqual([l['id'] for l in lines], ['t01-01'])

    def test_collect_howto_explain(self):
        with tempfile.TemporaryDirectory() as d:
            common = {'howTo': {'p': [{'id': 'C-howTo-p-1', 'text': 'Короткая', 'explain': 'Длинное объяснение.'}]}}
            json.dump(common, open(os.path.join(d, 'common.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            lines = g.collect_lines(d)
            self.assertEqual(sorted(l['id'] for l in lines), ['C-howTo-p-1', 'C-howTo-p-1-explain'])
            ex = [l for l in lines if l['id'].endswith('-explain')][0]
            self.assertEqual(ex['text'], 'Длинное объяснение.')

    def test_real_content_has_all_explains(self):
        lines = {l['id']: l for l in g.collect_lines(g.CONTENT)}
        for grp in ('p', 'fingers'):
            for n in (1, 2, 3):
                self.assertIn('C-howTo-%s-%d-explain' % (grp, n), lines)
        self.assertTrue(any(i.startswith('T-') for i in lines))

    def test_plan_jobs(self):
        with tempfile.TemporaryDirectory() as d:
            a = {'id': 'a', 'text': 'Один'}
            b = {'id': 'b', 'text': 'Два'}
            c = {'id': 'c', 'text': 'Три'}
            for i in 'ab':
                open(os.path.join(d, i + '.mp3'), 'wb').write(b'x')
            manifest = {'a': g.text_hash('Один'), 'b': g.text_hash('старый'), 'c': g.text_hash('Три')}
            self.assertEqual([l['id'] for l in g.plan_jobs([a, b, c], manifest, d)], ['b', 'c'])

    def test_plan_force_regenerates_selected(self):
        with tempfile.TemporaryDirectory() as d:
            a = {'id': 'a', 'text': 'Один'}
            open(os.path.join(d, 'a.mp3'), 'wb').write(b'x')
            self.assertEqual(g.plan_jobs([a], {'a': g.text_hash('Один')}, d, force=True), [a])

    def test_force_needs_only(self):
        r = subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__), 'gen_voice.py'), '--force', '--dry-run'], capture_output=True, text=True)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('--only', r.stderr + r.stdout)

    def test_plan_uses_tts(self):
        with tempfile.TemporaryDirectory() as d:
            a = {'id': 'a', 'text': 'Один', 'tts': 'О-дин'}
            open(os.path.join(d, 'a.mp3'), 'wb').write(b'x')
            self.assertEqual(g.plan_jobs([a], {'a': g.text_hash('О-дин')}, d), [])

    def test_louder_raises_quiet_voice(self):
        def peak(mp3):
            raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', '-ac', '1', '-f', 's16le', 'pipe:1'], input=mp3, capture_output=True, check=True).stdout
            return max(abs(v) for v in array.array('h', raw[:len(raw) // 2 * 2]))
        quiet = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-af', 'volume=-12dB', '-f', 'mp3', 'pipe:1'], capture_output=True, check=True).stdout
        self.assertIs(g.louder(quiet, 0), quiet)
        self.assertGreater(peak(g.louder(quiet, 5)), 1.5 * peak(quiet))


if __name__ == '__main__':
    unittest.main()
