"""Verify the student commands against the baselines shipped to the browser."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts.build import ROOT, build_diagnostic_references, read_json


class ChallengeTest(unittest.TestCase):
    def test_modified_inputs_reproduce_every_target_change(self):
        cases = read_json("web/cases/cases.json")["cases"]
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory)
            build_diagnostic_references(cases, out)
            refs = json.loads((out / "weekly/references.json").read_text())
            for case in cases:
                name = case["id"]
                with self.subTest(case=name):
                    folder = out / "weekly" / name
                    subprocess.run([sys.executable, str(ROOT / "web/labs/diagnostics/lab.py"), name,
                                    "--input", "variant.json", "--out", "out"], cwd=folder,
                                   capture_output=True, check=True)
                    report = json.loads((folder / "out/diagnosis.json").read_text())
                    record = refs[name]
                    self.assertNotEqual(record["before"], record["after"])
                    self.assertEqual(record["variant"]["result"], report["result"])
                    self.assertEqual(record["variant"]["input_sha256"], report["input_sha256"])
                    self.assertNotEqual(record["input_sha256"], report["input_sha256"])
