"""Stand-in for Unity, UnrealEditor-Cmd, RunUAT and Build, for scripts/test_editor_adapter.py.

It checks the command line each engine receives and does what the real engine would do to the copy:
counts objects, writes a PNG, writes a player, re-saves the scene and leaves caches behind.
It is no evidence that the real editors accept these commands.
"""
import json
import os
from pathlib import Path
import sys
import zlib
import struct

PNG = b"\x89PNG\r\n\x1a\n"


def png(path):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    raw = b"".join(b"\x00" + b"\xff\x00\x00" * 4 for _ in range(4))
    path.write_bytes(PNG + chunk(b"IHDR", struct.pack(">IIBBBBB", 4, 4, 8, 2, 0, 0, 0)) +
                     chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def value(args, flag):
    return args[args.index(flag) + 1]


def prefixed(args, prefix):
    found = [a[len(prefix):] for a in args if a.startswith(prefix)]
    assert len(found) == 1, (prefix, args)
    return found[0]


def unity(args):
    project = Path(value(args, "-projectPath"))
    assert "-batchmode" in args
    (project / "Library").mkdir(exist_ok=True)
    (project / "Library" / "ArtifactDB").write_text("cache")
    if "-runTests" in args:
        Path(value(args, "-testResults")).write_text("<test-run result='Passed'/>")
        return 0
    assert value(args, "-executeMethod") == "VVPost.EditorBridge.Bridge.Run"
    bridge = project / "Assets/VVPostEditorBridge/Editor/VVPostEditorBridge.cs"
    assert bridge.is_file() and "class Bridge" in bridge.read_text()
    job = json.loads(Path(value(args, "-vvpostJob")).read_text())
    assert ("-nographics" in args) == (job["operation"] != "capture")
    scene = project / job["scene"]
    text = scene.read_text()
    output = Path(job["output"])
    report = dict(ok=True, operation=job["operation"], scene=job["scene"], objects=text.count("--- !u!1 &"))
    if "missing-script" in text:
        report.update(ok=False, missingScripts=1)
    if job["operation"] == "capture":
        png(output / "capture.png")
    elif job["operation"] == "build":
        (output / "build").mkdir()
        (output / "build" / "Game.x86_64").write_bytes(b"\x7fELF player")
    elif job["operation"] == "apply":
        scene.write_text(text + "--- !u!4 &9\nTransform: {}\n")
        (project / "Packages").mkdir(exist_ok=True)
    (output / "bridge.json").write_text(json.dumps(report))
    return 0 if report["ok"] else 2


def unreal_editor(args):
    project = Path(args[0])
    assert project.suffix == ".uproject" and "-unattended" in args
    copy = project.parent
    (copy / "Saved").mkdir(exist_ok=True)
    (copy / "Saved" / "editor.log").write_text("log")
    if any(a.startswith("-ExecCmds=Automation RunTests") for a in args):
        return 0
    script = Path(prefixed(args, "-ExecutePythonScript="))
    assert script.is_file() and script.parent == copy
    plugins = json.loads(project.read_text())["Plugins"]
    assert {"Name": "PythonScriptPlugin", "Enabled": True} in plugins
    job = json.loads(Path(os.environ["VVPOST_EDITOR_JOB"]).read_text())
    assert ("-RenderOffscreen" in args) == (job["operation"] == "capture")
    assert ("-nullrhi" in args) == (job["operation"] != "capture")
    relative = "Content/" + job["map"][len("/Game/"):] + ".umap"
    level = copy / relative
    output = Path(job["output"])
    report = dict(ok=True, operation=job["operation"], scene=job["map"], actors=level.read_text().count("Begin Actor"))
    if job["operation"] == "capture":
        png(output / "capture.png")
    elif job["operation"] == "apply":
        level.write_text(level.read_text() + "Resaved\n")
    (output / "bridge.json").write_text(json.dumps(report))
    return 0


def run_uat(args):
    assert args[0] == "BuildCookRun"
    assert prefixed(args, "-map=").startswith("/Game/")
    archive = Path(prefixed(args, "-archivedirectory="))
    archive.mkdir(parents=True)
    (archive / "Game.pak").write_bytes(b"pak")
    return 0


def build(args):
    project = Path(prefixed(args, "-Project="))
    assert args[0] == project.stem + "Editor"
    (project.parent / "Binaries").mkdir(exist_ok=True)
    (project.parent / "Binaries" / "built").write_text("modules")
    return 0


if __name__ == "__main__":
    role, args = sys.argv[1], sys.argv[2:]
    sys.exit({"unity": unity, "unreal": unreal_editor, "uat": run_uat, "build": build}[role](args))
