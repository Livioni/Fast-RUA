"""Local, read-only HTTP server for the replay application. Python 3.9+."""

import argparse
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

if __package__:
    from .parser import parse, recordings
else:
    from parser import parse, recordings

HERE = Path(__file__).resolve().parent
LOGS = HERE.parent / "logs"
STATIC = {
    "index.html": "text/html",
    "styles/app.css": "text/css",
    "vendor/three.module.min.js": "text/javascript",
    "vendor/echarts.min.js": "text/javascript",
}
STATIC.update({"js/" + path.name: "text/javascript" for path in (HERE / "js").glob("*.js")})


def byte_range(header, size):
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header)
    if not match or not any(match.groups()):
        raise ValueError
    left, right = match.groups()
    start = int(left) if left else max(0, size - int(right))
    end = min(int(right), size - 1) if left and right else size - 1
    if start > end:
        raise ValueError
    return start, end


class Handler(BaseHTTPRequestHandler):
    def respond(self, data):
        body = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def stream(self, path, mime):
        if not path.is_file():
            return self.send_error(404)
        size = path.stat().st_size
        if mime == "video/mp4":
            # Pin byte ranges to the same complete fragment boundary across seeks.
            version = parse_qs(urlsplit(self.path).query).get("bytes", [""])[0]
            if re.fullmatch(r"[1-9][0-9]{0,17}", version):
                size = min(size, int(version))
        start, end = 0, size - 1
        header = self.headers.get("Range")
        if header:
            try:
                start, end = byte_range(header, size)
            except ValueError:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Cache-Control", "private, max-age=3600" if mime.startswith("image") else "no-cache")
        self.end_headers()
        if self.command != "HEAD":
            with path.open("rb") as f:
                f.seek(start)
                remaining = end - start + 1
                while remaining:
                    chunk = f.read(min(remaining, 256 * 1024))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)

    def do_GET(self):
        if self.headers.get("Host", "").split(":")[0] not in ("localhost", "127.0.0.1"):
            return self.send_error(403)
        try:
            name = unquote(urlsplit(self.path).path).lstrip("/") or "index.html"
            if name in STATIC:
                return self.stream(HERE / name, STATIC[name])
            catalog = recordings(LOGS)
            if name == "api/episodes":
                return self.respond([parse(directory) for directory in catalog.values()])
            parts = name.split("/", 2)
            if len(parts) == 3 and parts[0:2] == ["api", "episodes"] and parts[2] in catalog:
                return self.respond(parse(catalog[parts[2]], True))
            if len(parts) == 3 and parts[0] == "media" and parts[1] in catalog:
                directory, file = catalog[parts[1]], parts[2]
                if file == "rollout.mp4" or re.fullmatch(r"(?:pictures|frames)/[\w.-]+\.jpg", file):
                    path = (directory / file).resolve()
                    if path.is_relative_to(directory):
                        return self.stream(path, "video/mp4" if file.endswith(".mp4") else "image/jpeg")
            self.send_error(404)
        except (BrokenPipeError, ConnectionResetError):
            pass  # Browser cancelled a media request while seeking.

    do_HEAD = do_GET


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", default=8080, type=int)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"Fast-RUA → http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
