"""Prepare a checked Pages artifact from an approved game and a campus commit."""

import argparse
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
from tempfile import TemporaryDirectory


spec = spec_from_file_location("map_sync", Path(__file__).with_name("sync-map-packs.py"))
release = module_from_spec(spec)
spec.loader.exec_module(release)

EXPORT_CAMPUS = """
import { importCampus } from './tools/import-campus.mjs';
await importCampus(process.argv[1], process.argv[2]);
"""
SITE_FILES = ("index.html", "style.css", "assets")


def prepare(state, source, commit, output):
    previous = release.current(state)
    baseline = state / "releases" / previous["release"]
    expected = json.loads((baseline / "files.json").read_text(encoding="utf-8"))
    if release.inventory(baseline, SITE_FILES) != expected:
        raise ValueError("当前线上版本的文件校验失败")
    definition = release.registry()["ctgu"]
    entry = definition["entry"]
    with TemporaryDirectory(prefix="campus-pages-", dir=output.parent) as temporary:
        stage = Path(temporary)
        release.copy_paths(baseline, stage, ("index.html", "style.css"))
        for file in expected:
            if file.startswith("assets/") and not file.startswith(entry + "/"):
                release.copy_paths(baseline, stage, (file,))
        release.run(["node", "--input-type=module", "-e", EXPORT_CAMPUS, str(source), str(stage / "assets")], release.GAME)
        checks = release.inventory(stage, SITE_FILES)
        campus_files = release.inventory(stage, (entry,))
        with release.serve(stage) as url:
            for script, *flags in definition["publishChecks"]:
                release.run([*release.PYTHON, str(release.GAME / "tools" / script), "--url", url, *flags], stage)
        if release.inventory(stage, SITE_FILES) != checks:
            raise RuntimeError("候选包在验收期间发生变动")

        version = sha256(json.dumps(checks, sort_keys=True).encode()).hexdigest()[:24]
        output.mkdir()
        (output / "releases").mkdir()
        if version != previous["release"]:
            release.copy_paths(state, output, ("releases/" + previous["release"],))
        candidate = output / "releases" / version
        release.copy_paths(stage, candidate, SITE_FILES)
        release.write_json(candidate / "files.json", checks)
        (output / "index.html").write_text(release.ENTRY_PAGE, encoding="utf-8")
        (output / ".nojekyll").touch()
        release.write_json(output / "current.json", {
            **previous,
            "release": version,
            "campusCommit": commit,
            "maps": {
                **previous["maps"],
                "ctgu": sha256(json.dumps(campus_files, sort_keys=True).encode()).hexdigest(),
            },
        })
        print(f"校园提交 {commit} 通过验收 · {version}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", required=True, type=Path)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    prepare(args.state.resolve(), args.source.resolve(), args.sha, args.out.resolve())
