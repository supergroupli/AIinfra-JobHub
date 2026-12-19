import copy
import json
import tempfile
import unittest
from pathlib import Path

from scripts.interview import build_interview, interview_bank


class InterviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[1]
        cls.courses = [json.loads(p.read_text()) for p in (root / "content/courses").glob("*.json")]

    def test_one_bilingual_oral_pair_per_day(self):
        bank = interview_bank(self.courses)
        questions = bank["questions"]
        sources = {(c["id"], s["day"]): s for c in self.courses for s in c["steps"]}
        self.assertEqual(len(questions), len(sources))
        self.assertGreaterEqual(len(questions), 200)
        for key in ("question", "followUp"):
            for lang, end in [("zh", "？"), ("en", "?")]:
                texts = {q[key][lang] for q in questions}
                self.assertEqual(len(texts), len(questions))
                self.assertTrue(all(text.endswith(end) for text in texts))
        for q in questions:
            step = sources[q["course"], q["day"]]
            self.assertEqual(q["title"], step["title"])
            self.assertEqual(q["diagram"], step["diagram"])
            self.assertIn(q["pitfall"], step["troubleshooting"])
            self.assertIn(step["explanation"][0]["body"], q["answer"])
            self.assertRegex(q["fingerprint"], "^[a-f0-9]{64}$")

    def test_build_and_revision_tracking(self):
        course = copy.deepcopy(self.courses[0])
        with tempfile.TemporaryDirectory() as folder:
            before = build_interview([course], folder)
            self.assertEqual(json.loads((Path(folder) / "interview/questions.json").read_text()), before)
        course["steps"][0]["explanation"][0]["body"]["en"] += " Updated."
        after = interview_bank([course])
        self.assertNotEqual(before["questions"][0]["fingerprint"], after["questions"][0]["fingerprint"])
        self.assertEqual(before["questions"][1:], after["questions"][1:])

    def test_misaligned_or_untranslated_material_is_rejected(self):
        for mutate in [lambda steps: steps.reverse(), lambda steps: steps.pop(),
                       lambda steps: steps[0]["diagram"]["nodes"][0].pop("en")]:
            course = copy.deepcopy(self.courses[0])
            mutate(course["steps"])
            with self.assertRaises(ValueError):
                interview_bank([course])
