"""Prepare a Pages artifact by replacing one map in the approved game."""

import argparse
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory


spec = spec_from_file_location("map_sync", Path(__file__).with_name("sync-map-packs.py"))
release = module_from_spec(spec)
spec.loader.exec_module(release)

SITE_FILES = ("index.html", "style.css", "assets")


def browser_checks(stage, definition):
    checks = definition["publishChecks"]
    if not checks or any(not check for check in checks):
        raise ValueError("线上地图包必须登记浏览器验收")
    with release.serve(stage) as url:
        for script, *flags in checks:
            release.run([*release.PYTHON, str(release.GAME / "tools" / script), "--url", url, *flags], stage)


def prepare(state, region, workspace, commit, output, verify_current):
    previous = release.current(state)
    baseline = state / "releases" / previous["release"]
    expected = json.loads((baseline / "files.json").read_text(encoding="utf-8"))
    if release.inventory(baseline, SITE_FILES) != expected:
        raise ValueError("当前线上版本的文件校验失败")
    definition = release.registry()[region]
    if verify_current:
        browser_checks(baseline, definition)
        return
    entry = definition["entry"]
    with TemporaryDirectory(prefix=f"{region}-pages-", dir=output.parent) as temporary:
        stage = Path(temporary)
        release.copy_paths(baseline, stage, ("index.html", "style.css"))
        for file in expected:
            if file.startswith("assets/") and not file.startswith(entry + "/"):
                release.copy_paths(baseline, stage, (file,))
        command = [*definition["import"], str(workspace)]
        subprocess.run(
            command, cwd=release.GAME, check=True, timeout=900,
            env={**os.environ, "YICHANG_MAP_OUTPUT": str(stage / "assets")},
        )
        checks = release.inventory(stage, SITE_FILES)
        map_files = release.inventory(stage, (entry,))
        map_digest = sha256(json.dumps(map_files, sort_keys=True).encode()).hexdigest()
        print(f"{region} · {len(map_files)} files · {map_digest}", flush=True)
        if {file: row for file, row in checks.items() if not file.startswith(entry + "/")} != {
            file: row for file, row in expected.items() if not file.startswith(entry + "/")
        }:
            raise RuntimeError("地图导入改动了其他分区或游戏文件")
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
        release.write_json(output / "current.json", {
            **previous,
            "release": version,
            **({"campusCommit": commit} if region == "ctgu" else {}),
            "sourceCommits": {**source_commits, region: commit},
            "maps": {
                **previous["maps"],
                region: map_digest,
            },
        })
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
    if not args.verify_current and not (args.workspace and args.sha and args.out):
        parser.error("构建候选版需要 --workspace、--sha 和 --out")
    prepare(
        args.state.resolve(), args.region, args.workspace.resolve() if args.workspace else None,
        args.sha, args.out.resolve() if args.out else None, args.verify_current,
    )
