"""Read-only adapter for Fast-RUA harness recordings."""

import json
import re
from functools import lru_cache

TASKS = {
    "keyboard": "按键",
    "cup": "纸杯",
    "visual_count": "视觉计数",
    "multistep": "多阶段",
    "handover": "递送",
    "cube": "积木",
    "stamp": "盖章",
    "push": "推动",
}
FILES = (
    "events.jsonl",
    "states.jsonl",
    "cells.jsonl",
    "transcript.json",
    "config.json",
    "result.json",
    "video.json",
    "rollout.mp4",
    "pictures",
    "frames",
    "terminal.log",
    "worker.err",
    "prompt.md",
)


def recordings(root):
    return {
        p.name: p
        for p in sorted(root.glob("*"))
        if p.is_dir()
        and not p.is_symlink()
        and any((p / name).is_file() for name in ("events.jsonl", "result.json", "rollout.mp4"))
    }


def read(path):
    if path.is_file() and not path.is_symlink():
        return path.read_text(encoding="utf-8", errors="replace")
    return ""


def playable_bytes(path):
    """Ignore an unfinished moof/mdat pair while a fragmented recording is copying."""
    size = path.stat().st_size
    end = 0
    fragmented = False
    with path.open("rb") as stream:
        while stream.tell() < size:
            pos = stream.tell()
            header = stream.read(8)
            length = int.from_bytes(header[:4], "big")
            kind = header[4:]
            if length == 1:
                length = int.from_bytes(stream.read(8), "big")
            if length < 8 or pos + length > size:
                break
            stream.seek(pos + length)
            if kind == b"moof":
                fragmented = True
            elif kind == b"mdat" and fragmented:
                end = stream.tell()
            elif kind == b"mfra":
                return size
    return end or size


def parse(directory, detail=False):
    signature = tuple(
        (p.stat().st_mtime_ns, p.stat().st_size) if p.exists() else None for p in (directory / name for name in FILES)
    )
    return _parse(directory, detail, signature)


@lru_cache(maxsize=64)
def _parse(directory, detail, signature):
    warnings = []

    def load(name, default=None):
        raw = read(directory / name)
        if raw:
            try:
                return json.loads(raw)
            except ValueError:
                warnings.append(f"{name} 格式不完整")
        return {} if default is None else default

    def rows(name):
        result = []
        for i, line in enumerate(read(directory / name).splitlines(), 1):
            if not line.strip():
                continue
            try:
                item = json.loads(line)
                if isinstance(item, dict):
                    result.append(item)
            except ValueError:
                warnings.append(f"{name} 第 {i} 行无法解析")
        return result

    config, result, video = load("config.json"), load("result.json"), load("video.json")
    events, states = rows("events.jsonl"), rows("states.jsonl")
    pictures = sorted(f.name for f in (directory / "pictures").glob("*.jpg"))
    stamp = re.search(r"(\d{8})T(\d{6})-", directory.name)
    name = config.get("task_name") or result.get("task_name") or directory.name.split("-")[-1]
    key = name.rstrip("0123456789")
    mp4 = directory / "rollout.mp4"
    has_video = mp4.is_file() and not mp4.is_symlink()
    seconds = video.get("duration_s") or 0
    replies = [e for e in events if e.get("kind") == "reply"]
    turns = sorted({e["turn"] for e in events if e.get("turn")})
    finish = result.get("finish") or {}
    status = result.get("end") or "missing"
    if status == "finish":
        status = finish.get("status") or "finish"
    info = dict(
        id=directory.name,
        name=name,
        task=TASKS.get(key, key),
        date=stamp[1] if stamp else "",
        time=stamp[2] if stamp else "",
        instruction=result.get("instruction") or config.get("instruction") or "",
        status=status,
        success=result.get("success"),
        turns=len(turns),
        duration=max([seconds] + [e.get("video_s") or 0 for e in events + states]),
        videoSeconds=seconds,
        video=has_video,
        videoBytes=playable_bytes(mp4) if has_video else 0,
        cot=any(e.get("reasoning") for e in replies),
        eef=bool(states or any(e.get("kind") == "fr3_execution" for e in events)),
        pictures=bool(pictures),
        poster=next((f for f in pictures if "_start_" in f), None),
    )
    if not detail:
        return info

    cells = rows("cells.jsonl")
    transcript = load("transcript.json", [])
    # look() emits one numbered picture per returned camera in chronological
    # order. Earlier attachments can be dropped from the final transcript.
    images = {int(f.split("_")[0]): f for f in pictures if f.split("_")[0].isdigit()}
    observations = []
    number = 1

    def attach(camera, event, index):
        nonlocal number
        if number in images:
            observations.append(
                dict(
                    file="pictures/" + images[number],
                    camera=camera,
                    turn=event.get("turn", 0),
                    time=event.get("video_s") or 0,
                    event=index,
                    number=number,
                )
            )
        else:
            warnings.append(f"缺少图片 #{number}")
        number += 1

    for f in pictures:
        if "_start_" in f:
            attach(f.split("_start_")[1][:-4], {}, -1)
    for idx, e in enumerate(events):
        if e.get("kind") == "robot_result" and e.get("name") == "look":
            payload = e.get("result")
            if isinstance(payload, dict):
                for camera in payload.get("cams", []):
                    attach(camera, e, idx)
    for n, filename in images.items():
        if n >= number:
            observations.append(
                dict(file="pictures/" + filename, camera="未关联", turn=None, time=None, event=None, number=n)
            )
    frames = []
    by_cell = {c.get("cell"): c for c in cells}
    for f in sorted((directory / "frames").glob("cell*.jpg")):
        match = re.fullmatch(r"cell(\d+)_(.+)\.jpg", f.name)
        if match:
            cell = by_cell.get(int(match[1]), {})
            frames.append(
                dict(file="frames/" + f.name, camera=match[2], turn=cell.get("turn"), time=cell.get("video_s"))
            )
    return dict(
        **info,
        events=events,
        states=states,
        cells=cells,
        transcript=transcript,
        observations=observations,
        frames=frames,
        warnings=warnings,
        result=result,
        terminal=read(directory / "terminal.log"),
        worker=read(directory / "worker.err"),
        prompt=read(directory / "prompt.md"),
        metadata=video,
    )
