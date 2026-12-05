"""Build, test, and activate immutable copies of the playable site."""

import argparse
from contextlib import contextmanager
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
import time
from urllib.parse import urlsplit


GAME = Path(__file__).resolve().parents[1]
STORE = GAME / ".asset-packs" / "map-releases"
GAME_FILES = ("src", "tools", "index.html", "style.css", "package.json", "package-lock.json")
SHARED_ASSETS = ("assets/people", "assets/vehicles", "assets/THREE-LICENSE.txt")
PYTHON = (sys.executable, "-B", "-u")
RELEASE_ID = re.compile(r"[a-f0-9]{24}")

# A static host can serve this same directory without server-side routing.
ENTRY_PAGE = """<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="icon" href="data:,">
<title>宜昌online</title><p id="status">正在加载宜昌online…</p>
<script type="module">
try {
  const response = await fetch('./current.json', {cache: 'no-store'});
  if (!response.ok) throw Error(response.status);
  const {release} = await response.json();
  if (!/^[a-f0-9]{24}$/.test(release)) throw Error('release');
  location.replace('./releases/' + release + '/' + location.search + location.hash);
} catch {
  document.getElementById('status').textContent = '宜昌online 尚无可用版本，请稍后刷新。';
}
</script></html>
"""


def registry():
    maps = json.loads((GAME / "tools/map-packs.json").read_text(encoding="utf-8"))
    for key, row in maps.items():
        if not row["checks"] or any(not check for check in row["checks"]):
            raise ValueError(f"地图包还没有登记浏览器验收：{key}")
    return maps


def list_files(root, paths):
    for name in paths:
        path = root / name
        if path.is_file():
            yield path
        elif path.is_dir():
            yield from (file for file in sorted(path.rglob("*"))
                        if file.is_file() and "__pycache__" not in file.parts)
        else:
            raise FileNotFoundError(path)


def snapshot(workspace, maps):
    def stamp(root, paths):
        digest = sha256()
        for file in list_files(root, paths):
            stat = file.stat()
            digest.update(f"{file.relative_to(root).as_posix()}\0{stat.st_size}\0{stat.st_mtime_ns}\n".encode())
        return digest.hexdigest()

    return {
        "game": stamp(GAME, GAME_FILES),
        **{key: stamp(workspace / row["source"], row["watch"]) for key, row in maps.items()},
    }


def inventory(root, paths):
    checksums = {}
    for path in paths:
        files = {}
        for file in list_files(root, [path]):
            data = file.read_bytes()
            files[file.relative_to(root).as_posix()] = {"bytes": len(data), "sha256": sha256(data).hexdigest()}
        if not files or not all(item["bytes"] for item in files.values()):
            raise ValueError(f"地图资源缺失或为空：{path}")
        checksums.update(files)
    return checksums


def write_json(path, value):
    pending = path.with_suffix(".pending")
    pending.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    pending.replace(path)


def current(site):
    try:
        value = json.loads((site / "current.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    if not RELEASE_ID.fullmatch(value["release"]) or not (site / "releases" / value["release"] / "index.html").is_file():
        raise ValueError("当前发布指向的版本目录缺失")
    return value


def copy_paths(source, target, paths):
    for relative in paths:
        origin, path = source / relative, target / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        if origin.is_dir():
            shutil.copytree(origin, path, ignore=shutil.ignore_patterns("__pycache__"))
        else:
            shutil.copy2(origin, path)


def run(command, stage, timeout=900):
    print("运行 " + " ".join(map(str, command)), flush=True)
    subprocess.run(command, cwd=stage, check=True, timeout=timeout)


class QuietHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_request(self, code="-", size="-"):
        if str(code).startswith(("4", "5")):
            super().log_request(code, size)


class MapServer(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"
    request_queue_size = 128

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def handle_error(self, request, client_address):
        # Leaving a region can cancel in-flight asset requests.
        if not isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError, ConnectionAbortedError)):
            super().handle_error(request, client_address)


class ReleaseHandler(QuietHandler):
    def send_head(self):
        if urlsplit(self.path).path not in ("/", "/index.html"):
            return super().send_head()
        site = Path(self.directory)
        active = current(site)
        if not active:
            return super().send_head()
        version = "releases/" + active["release"] + "/"
        body = (site / version / "index.html").read_text(encoding="utf-8")
        body = body.replace("<head>", f'<head><base href="./{version}">', 1).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        return BytesIO(body)


@contextmanager
def serve(directory, port=0, handler=QuietHandler):
    with MapServer(("127.0.0.1", port), partial(handler, directory=str(directory))) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            worker.join()


@contextmanager
def publish_lock(store):
    with (store / "publish.lock").open("a+b") as handle:
        if os.name == "nt":
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def sync(store, workspace, maps, source, previous):
    site = store / "site"
    previous_sources = previous["sources"] if previous else {}
    all_maps = previous_sources.get("game") != source["game"]
    changed = [key for key in maps if all_maps or previous_sources.get(key) != source[key]]
    if not changed:
        return

    print("构建候选地图包 " + "、".join(changed), flush=True)
    with TemporaryDirectory(prefix="candidate-", dir=store) as temporary:
        stage = Path(temporary)
        copy_paths(GAME, stage, GAME_FILES)
        if (GAME / "node_modules").is_dir():
            copy_paths(GAME, stage, ("node_modules",))
        else:
            npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
            if not npm:
                raise RuntimeError("需要 Node.js 和 npm 才能构建地图包")
            run([npm, "ci", "--no-audit", "--no-fund"], stage)
        if previous:
            baseline = site / "releases" / previous["release"]
            copy_paths(baseline, stage, (*SHARED_ASSETS, *(row["entry"] for key, row in maps.items() if key not in changed)))
        else:
            run(["node", "tools/import-maps.mjs", str(workspace)], stage)
        for key in changed:
            if previous or not (stage / maps[key]["entry"]).is_dir():
                run([*maps[key]["import"], str(workspace)], stage)

        run(["node", "tools/build.mjs"], stage)
        if source != snapshot(workspace, maps):
            raise RuntimeError("构建期间有新修改，本轮候选包重新构建")
        paths = ("index.html", "style.css", "assets")
        files = inventory(stage, paths)
        map_versions = {}
        for key, row in maps.items():
            members = inventory(stage, [row["entry"]])
            map_versions[key] = sha256(json.dumps(members, sort_keys=True).encode()).hexdigest()
        if previous:
            for key in maps.keys() - set(changed):
                expected = previous.get("maps", {}).get(key)
                if expected and map_versions[key] != expected:
                    raise RuntimeError(f"上一个通过验收的地图包已经变动：{key}")
        # Several maps share the street/river seam. Run their checks once for
        # each candidate even when multiple maps list the same check.
        checks = dict.fromkeys(tuple(check) for key in changed for check in maps[key]["checks"])
        with serve(stage) as url:
            for check in checks:
                run([*PYTHON, "tools/" + check[0], "--url", url, *check[1:]], stage)

        if files != inventory(stage, paths):
            raise RuntimeError("候选包在验收期间发生变动")
        release_id = sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:24]
        version = site / "releases" / release_id
        if version.exists():
            if inventory(version, paths) != files:
                raise RuntimeError("已存在的版本与通过验收的文件不一致")
        else:
            export = stage / "publish"
            copy_paths(stage, export, paths)
            write_json(export / "files.json", files)
            export.rename(version)
        write_json(site / "current.json", {"release": release_id, "sources": source, "maps": map_versions})
        print(f"验收通过，已启用 {release_id}", flush=True)


def watch(store, workspace, continuous):
    site = store / "site"
    last_attempt = None
    while True:
        try:
            maps = registry()
            source = snapshot(workspace, maps)
            if source != last_attempt:
                last_attempt = source
                sync(store, workspace, maps, source, current(site))
        except Exception as error:
            if not continuous:
                raise
            print(f"本轮未切版：{error}", file=sys.stderr, flush=True)
        if not continuous:
            return
        time.sleep(2)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--workspace", type=Path, default=GAME.parent)
    cli.add_argument("--store", type=Path, default=STORE)
    cli.add_argument("--watch", action="store_true", help="在源场景改动后自动更新")
    cli.add_argument("--serve", type=int, metavar="PORT", help="提供稳定的本地游戏入口，0 使用空闲端口")
    args = cli.parse_args()
    store, workspace = args.store.resolve(), args.workspace.resolve()
    site = store / "site"
    (site / "releases").mkdir(parents=True, exist_ok=True)
    with publish_lock(store):
        (site / "index.html").write_text(ENTRY_PAGE, encoding="utf-8")
        if args.serve is None:
            watch(store, workspace, args.watch)
        else:
            with serve(site, args.serve, ReleaseHandler) as url:
                print(f"宜昌online 地图发布入口 {url}", flush=True)
                watch(store, workspace, args.watch)
                if not args.watch:
                    while True:
                        time.sleep(1)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
