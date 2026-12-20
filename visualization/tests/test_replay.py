"""Run with python3 -m unittest discover -s visualization/tests from the repository root."""

import json
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

from visualization import server
from visualization.parser import parse, playable_bytes, recordings


class ReplayTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.ep = self.root / "franka-fr3_ros-20261220T165124-stamp1"
        self.ep.mkdir()
        (self.ep / "config.json").write_text(json.dumps({"instruction": "demo", "task_name": "stamp1"}))
        (self.ep / "events.jsonl").write_text('{"kind":"worker_start","video_s":null,"turn":0}\n')

    def test_startup_only(self):
        info = parse(self.ep, True)
        self.assertEqual(info["duration"], 0)
        self.assertEqual(info["turns"], 0)
        self.assertEqual(info["instruction"], "demo")
        self.assertEqual(info["status"], "missing")
        self.assertFalse(info["video"] or info["eef"] or info["cot"])
        self.assertEqual(info["task"], "盖章")
        self.assertEqual(info["time"], "165124")

    def test_new_data_and_incomplete_last_line(self):
        self.assertFalse(parse(self.ep)["video"])
        (self.ep / "rollout.mp4").write_bytes(b"movie")
        (self.ep / "video.json").write_text('{"duration_s":2}')
        (self.ep / "result.json").write_text('{"end":"error"}')
        with (self.ep / "events.jsonl").open("a") as file:
            file.write('{"kind":"error","turn":1,"video_s":5.23}\n{"kind":"')
        info = parse(self.ep)
        self.assertTrue(info["video"])
        self.assertEqual(info["duration"], 5.23)
        self.assertEqual(info["status"], "error")
        self.assertEqual(len(parse(self.ep, True)["warnings"]), 1)
        (self.ep / "result.json").write_text('{"end":"finish","finish":{"status":"done"}}')
        self.assertEqual(parse(self.ep)["status"], "done")
        self.assertIsNone(parse(self.ep)["success"])

    def test_attachment_numbers_do_not_shift(self):
        pics = self.ep / "pictures"
        pics.mkdir()
        for name in ("001_start_wrist.jpg", "003_look.jpg"):
            (pics / name).touch()
        with (self.ep / "events.jsonl").open("a") as file:
            file.write('{"kind":"reply","turn":1,"reasoning":"recorded"}\n')
            file.write(
                '{"kind":"robot_result","name":"look","turn":1,"video_s":3.5,'
                '"result":{"cams":["over_shoulder","wrist"]}}\n'
            )
        info = parse(self.ep, True)
        self.assertTrue(info["cot"])
        self.assertEqual(len(info["observations"]), 2)
        self.assertEqual(info["observations"][1]["camera"], "wrist")
        self.assertEqual(info["observations"][1]["event"], 2)
        self.assertEqual(len(info["warnings"]), 1)

    def test_catalog_and_ranges(self):
        (self.root / "unrelated").mkdir()
        self.assertEqual(list(recordings(self.root)), [self.ep.name])
        (self.ep / "rollout.mp4").write_bytes(b"0123456789")
        httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        with patch.object(server, "LOGS", self.root), httpd:
            thread.start()
            try:
                conn = HTTPConnection("127.0.0.1", httpd.server_port)
                conn.request("GET", "/api/episodes")
                self.assertEqual(json.loads(conn.getresponse().read())[0]["id"], self.ep.name)
                for header, status, body in [
                    ("bytes=3-5", 206, b"345"),
                    ("bytes=-2", 206, b"89"),
                    ("bytes=8-", 206, b"89"),
                    ("bytes=10-", 416, b""),
                ]:
                    conn.request("GET", f"/media/{self.ep.name}/rollout.mp4", headers={"Range": header})
                    response = conn.getresponse()
                    self.assertEqual((response.status, response.read()), (status, body))
                conn.close()
            finally:
                httpd.shutdown()
                thread.join()

    def test_growing_video_ends_on_complete_fragment(self):
        mp4 = self.ep / "rollout.mp4"
        fragment = b"\x00\x00\x00\x08moof\x00\x00\x00\x0cmdat1234"
        mp4.write_bytes(fragment + fragment[:-2])
        self.assertEqual(playable_bytes(mp4), len(fragment))
        mp4.write_bytes(fragment * 2)
        self.assertEqual(playable_bytes(mp4), len(fragment) * 2)


if __name__ == "__main__":
    unittest.main()
