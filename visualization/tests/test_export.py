"""Public build coverage without requiring ffmpeg, GitHub or Hugging Face."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from visualization.export import export, redact


class ExportTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.logs = self.root / "logs"
        self.ep = self.logs / "test-run"
        self.output = self.root / "build"
        self.ep.mkdir(parents=True)
        (self.ep / "events.jsonl").write_text('{"kind":"worker_start","pid":5678,"turn":0}\n')
        (self.ep / "terminal.log").write_text("http://127.0.0.1:8080/v1\n/home/user/trace.py\n")

    def test_public_logs(self):
        export(self.logs, self.output, "org/replays")
        site = self.output / "site"
        self.assertIn('data-hf-dataset="org/replays"', (site / "index.html").read_text())
        self.assertTrue((site / ".nojekyll").exists())
        self.assertFalse((site / "server.py").exists())
        data = json.loads((site / "data/test-run.json").read_text())
        self.assertFalse(data["video"])
        self.assertEqual(data["terminal"], "[endpoint]\n[path]\n")
        self.assertEqual(data["events"][0]["pid"], "[redacted]")
        self.assertIn("127.0.0.1", (self.ep / "terminal.log").read_text())
        with self.assertRaises(FileExistsError):
            export(self.logs, self.output)

    def test_media_split(self):
        def remux(source, target, size):
            target.parent.mkdir()
            target.write_bytes(source.read_bytes()[:size])
            return 2.5

        (self.ep / "rollout.mp4").write_bytes(b"clip")
        (self.ep / "pictures").mkdir()
        (self.ep / "pictures/001_start_wrist.jpg").write_bytes(b"picture")
        (self.ep / "pictures/private.npy").touch()
        with patch("visualization.export.prepare_video", remux):
            export(self.logs, self.output)
        site = self.output / "site"
        self.assertFalse(list(site.rglob("*.mp4")))
        self.assertFalse(list(site.rglob("*.npy")))
        self.assertTrue((site / "media/test-run/pictures/001_start_wrist.jpg").exists())
        self.assertEqual((self.output / "dataset/test-run/rollout.mp4").read_bytes(), b"clip")
        info = json.loads((site / "data/episodes.json").read_text())[0]
        self.assertEqual(info["availableSeconds"], 2.5)

    def test_nested_redaction(self):
        data = redact({"settings": [{"api_base": "private", "frame_id": "123456789012:1234567890123456789"}]})
        self.assertEqual(data["settings"][0]["frame_id"], "[camera]:1234567890123456789")
        self.assertEqual(data["settings"][0]["api_base"], "[redacted]")
        self.assertEqual(redact("API_KEY=example user@example.org"), "[credential] [email]")

    def test_reject_external_image(self):
        (self.ep / "pictures").mkdir()
        (self.ep / "pictures/001_start_wrist.jpg").symlink_to(self.ep / "terminal.log")
        with self.assertRaises(ValueError):
            export(self.logs, self.output)
