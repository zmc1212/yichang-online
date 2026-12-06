"""Prepare a Pages artifact by replacing one map in the approved game."""

import argparse
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
from shutil import copy2
import subprocess
from tempfile import TemporaryDirectory


spec = spec_from_file_location("map_sync", Path(__file__).with_name("sync-map-packs.py"))
release = module_from_spec(spec)
spec.loader.exec_module(release)

SITE_FILES = ("index.html", "style.css", "assets")
BASE_RENDERER = '"three":"./assets/three.module.min.js"'
VISUAL_RENDERER = '"three":"./assets/visual-renderer.js"'


def browser_checks(stage, definition):
    checks = definition["publishChecks"]
    if not checks or any(not check for check in checks):
        raise ValueError("线上地图包必须登记浏览器验收")
    with release.serve(stage) as url:
        for script, *flags in checks:
            release.run([*release.PYTHON, str(release.GAME / "tools" / script), "--url", url, *flags], stage)


def install_renderer(baseline, stage):
    release.copy_paths(baseline, stage, SITE_FILES)
    entry = stage / "index.html"
    html = entry.read_bytes()
    original, updated = BASE_RENDERER.encode(), VISUAL_RENDERER.encode()
    if html.count(original) + html.count(updated) != 1:
        raise ValueError("正式入口的 Three.js 模块映射无法确认")
    entry.write_bytes(html.replace(original, updated))
    copy2(release.GAME / "src/visual-renderer.js", stage / "assets/visual-renderer.js")


def republish(state, output):
    current = release.current(state)["release"]
    for snapshot in (state / "releases").iterdir():
        recorded = json.loads((snapshot / "files.json").read_text(encoding="utf-8"))
        if release.inventory(snapshot, SITE_FILES) != recorded:
            raise ValueError(f"已验收版本的文件校验失败：{snapshot.name}")
    if not (state / "releases" / current / "files.json").is_file():
        raise ValueError("已验收版本缺少文件清单")
    output.mkdir()
    release.copy_paths(state, output, ("current.json", "index.html", ".nojekyll", "releases"))
    print(f"Restoring verified Pages snapshot {current}", flush=True)


def prepare(state, region, workspace, commit, output, verify_current):
    previous = release.current(state)
    baseline = state / "releases" / previous["release"]
    expected = json.loads((baseline / "files.json").read_text(encoding="utf-8"))
    if release.inventory(baseline, SITE_FILES) != expected:
        raise ValueError("当前线上版本的文件校验失败")
    maps = release.registry()
    runtime = region == "runtime"
    definition = {"publishChecks": [check for map_pack in maps.values()
                                    for check in map_pack["publishChecks"]]} if runtime else maps[region]
    if verify_current:
        browser_checks(baseline, definition)
        return
    entry = None if runtime else definition["entry"] + "/"

    def change_allowed(file):
        if entry:
            return file.startswith(entry)
        return file in {"index.html", "assets/visual-renderer.js"}

    with TemporaryDirectory(prefix=f"{region}-pages-", dir=output.parent) as temporary:
        stage = Path(temporary)
        if runtime:
            install_renderer(baseline, stage)
        else:
            release.copy_paths(baseline, stage, ("index.html", "style.css"))
            for file in expected:
                if file.startswith("assets/") and not change_allowed(file):
                    release.copy_paths(baseline, stage, (file,))
            command = [*definition["import"], str(workspace)]
            subprocess.run(
                command, cwd=release.GAME, check=True, timeout=900,
                env={**os.environ, "YICHANG_MAP_OUTPUT": str(stage / "assets")},
            )
        checks = release.inventory(stage, SITE_FILES)
        affected = {file: row for file, row in checks.items() if change_allowed(file)}
        digest = sha256(json.dumps(affected, sort_keys=True).encode()).hexdigest()
        print(f"{region} · {len(affected)} files · {digest}", flush=True)
        if any(checks.get(file) != expected.get(file)
               for file in checks.keys() | expected.keys() if not change_allowed(file)):
            raise RuntimeError("候选版改动了发布范围外的文件")
        browser_checks(stage, definition)
        if release.inventory(stage, SITE_FILES) != checks:
            raise RuntimeError("候选包在验收期间发生变动")

        version = sha256(json.dumps(checks, sort_keys=True).encode()).hexdigest()[:24]
        output.mkdir()
        (output / "releases").mkdir()
        if version != previous["release"]:
            release.copy_paths(state, output, ("releases/" + previous["release"],))
        else:
            # Recording a new source commit for the same bytes must keep the
            # preceding release available to pages that already opened it.
            release.copy_paths(state, output, (
                f"releases/{directory.name}" for directory in (state / "releases").iterdir()
                if directory.is_dir() and directory.name != version
            ))
        candidate = output / "releases" / version
        release.copy_paths(stage, candidate, SITE_FILES)
        release.write_json(candidate / "files.json", checks)
        (output / "index.html").write_text(release.ENTRY_PAGE, encoding="utf-8")
        (output / ".nojekyll").touch()
        source_commits = previous.get("sourceCommits", {})
        if "campusCommit" in previous:
            source_commits = {"ctgu": previous["campusCommit"], **source_commits}
        metadata = {**previous, "release": version}
        if runtime:
            metadata.update(runtimeCommit=commit, renderer=digest)
        else:
            if region == "ctgu":
                metadata["campusCommit"] = commit
            metadata.update(sourceCommits={**source_commits, region: commit},
                            maps={**previous["maps"], region: digest})
        release.write_json(output / "current.json", metadata)
        print(f"{region} 提交 {commit} 通过验收 · {version}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", required=True, type=Path)
    parser.add_argument("--region", required=True)
    parser.add_argument("--workspace", type=Path)
    parser.add_argument("--sha")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--verify-current", action="store_true")
    args = parser.parse_args()
    if args.region == "republish":
        if not args.out or args.verify_current:
            parser.error("恢复已验收版本需要 --out")
        republish(args.state.resolve(), args.out.resolve())
        raise SystemExit
    if not args.verify_current and not (args.sha and args.out and (args.workspace or args.region == "runtime")):
        parser.error("构建候选版需要 --sha 和 --out，替换地图另须 --workspace")
    prepare(
        args.state.resolve(), args.region, args.workspace.resolve() if args.workspace else None,
        args.sha, args.out.resolve() if args.out else None, args.verify_current,
    )
