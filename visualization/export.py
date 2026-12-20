"""Build a public replay site and a separate Hugging Face upload directory."""

import argparse
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

if __package__:
    from .parser import parse, recordings
else:
    from parser import parse, recordings

HERE = Path(__file__).resolve().parent
DATASET = "HarrisonPENG/Fast-RUA-replays"
SAFE_ID = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*")
PRIVATE_FIELD = re.compile(
    r"api_base|api_proxy|ca_file|sam3_url|pid|password|authorization|api[_-]?key|access_token|secret", re.I
)
# Keep the source log line numbers and event indices intact for timeline links.
MASKS = [
    (re.compile(r"""(?:https?|wss?)://[^\s"'<>]+""", re.I), "[endpoint]"),
    (re.compile(r"""(?:/home|/Users|/root|/private|/mnt|/opt|/var|/tmp|/data|/dev)/[^\s"'<>]+"""), "[path]"),
    (re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"), "[address]"),
    (re.compile(r"\b\d{10,}(?=:\d{13,})"), "[camera]"),
    (re.compile(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}"), "[email]"),
    (re.compile(r"(?i)\b(?:bearer\s+|sk-|hf_|gh[pousr]_|github_pat_)[\w.=-]{8,}"), "[credential]"),
    (re.compile(r"""(?i)\b(?:api[_-]?key|password|access_token|secret)["']?\s*[:=]\s*["']?[^\s"',}]+"""), "[credential]"),
]


def redact(value):
    if isinstance(value, dict):
        return {k: "[redacted]" if PRIVATE_FIELD.fullmatch(k) and v else redact(v) for k, v in value.items()}
    if isinstance(value, list):
        return [redact(v) for v in value]
    if isinstance(value, str):
        for pattern, replacement in MASKS:
            value = pattern.sub(replacement, value)
    return value


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf8")


def prepare_video(source, target, size):
    """Remux complete fragments only. Preserve the H.264 stream without re-encoding."""
    target.parent.mkdir(parents=True)
    with tempfile.TemporaryDirectory() as temp:
        if size < source.stat().st_size:
            clipped = Path(temp) / "complete.mp4"
            with source.open("rb") as src, clipped.open("wb") as dst:
                remaining = size
                while remaining:
                    block = src.read(min(remaining, 1024 * 1024))
                    if not block:
                        raise ValueError(f"Recording changed during export: {source}")
                    dst.write(block)
                    remaining -= len(block)
            source = clipped
        subprocess.run([
            "ffmpeg", "-v", "error", "-xerror", "-nostdin", "-i", str(source), "-map", "0:v:0",
            "-c:v", "copy", "-map_metadata", "-1", "-movflags", "+faststart", str(target),
        ], check=True)
    return float(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(target),
    ]))


def export(logs, output, dataset=DATASET):
    catalog = recordings(logs.resolve())
    if not catalog or not re.fullmatch(r"[\w.-]+/[\w.-]+", dataset):
        raise ValueError("Expected recordings and a dataset ID in the form owner/name")
    output.mkdir(parents=True, exist_ok=False)
    site, videos = output / "site", output / "dataset"
    (site / "data").mkdir(parents=True)
    (site / "media").mkdir()
    videos.mkdir()
    (site / ".nojekyll").touch()
    for folder, pattern in (
        ("js", "*.js"), ("styles", "*.css"), ("vendor", "*.js"),
        ("vendor", "*.LICENSE"), ("vendor", "*.NOTICE"),
    ):
        (site / folder).mkdir(exist_ok=True)
        for asset in (HERE / folder).glob(pattern):
            shutil.copyfile(asset, site / folder / asset.name)
    for name in ("LICENSE", "NOTICE"):
        shutil.copyfile(HERE.parent / name, site / name)
    html = (HERE / "index.html").read_text(encoding="utf8")
    html = html.replace('<html lang="zh-CN">', f'<html lang="zh-CN" data-hf-dataset="{dataset}">')
    (site / "index.html").write_text(html, encoding="utf8")
    index = []
    for key, directory in catalog.items():
        if not SAFE_ID.fullmatch(key):
            raise ValueError(f"Unsafe recording ID: {key}")
        info = redact(parse(directory))
        ep = redact(parse(directory, True))
        if info["video"]:
            target = videos / key / "rollout.mp4"
            actual = prepare_video(directory / "rollout.mp4", target, info["videoBytes"])
            for record in (info, ep):
                record.update(videoBytes=target.stat().st_size, availableSeconds=actual)
            if actual + 0.2 < ep["videoSeconds"]:
                print(f'{key}: {actual:.2f}s available of {ep["videoSeconds"]:.2f}s')
        images = {item["file"] for item in ep["observations"] + ep["frames"]}
        if info["poster"]:
            images.add("pictures/" + info["poster"])
        for name in images:
            src = directory / name
            if not re.fullmatch(r"(pictures|frames)/[\w.-]+\.jpg", name) or src.resolve() != src.absolute():
                raise ValueError(f"Invalid image: {name}")
            dest = site / "media" / key / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dest)
        write_json(site / "data" / (key + ".json"), ep)
        index.append(info)
    write_json(site / "data" / "episodes.json", index)
    print(f"{len(index)} recordings, {sum(i['video'] for i in index)} videos. Review both folders before publishing.")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("output", type=Path, help="New directory outside the source tree")
    cli.add_argument("--logs", type=Path, default=HERE.parent / "logs")
    cli.add_argument("--dataset", default=DATASET)
    args = cli.parse_args()
    export(args.logs.resolve(), args.output.resolve(), args.dataset)
