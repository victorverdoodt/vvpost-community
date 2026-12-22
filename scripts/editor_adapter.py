"""VVPost local MCP adapter for Godot, Unity and Unreal. Python 3.11+."""
import argparse
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tarfile
import tempfile
import time
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ENGINES = {"godot": ("project.godot", (".tscn", ".scn")), "unity": ("ProjectSettings/ProjectVersion.txt", (".unity",)),
           "unreal": ("*.uproject", (".umap",))}
OPS = ("inspect", "test", "capture", "build", "apply")


def git(root, *args):
    return subprocess.check_output(["git", "-C", root, *args], stderr=subprocess.DEVNULL, timeout=30).decode().strip()


BRIDGES = Path(__file__).resolve().parent / "editor_bridges"
UNITY_BRIDGE = ("VVPostEditorBridge.cs", "VVPostEditorBridge.asmdef")
UNITY_BRIDGE_DIR = "Assets/VVPostEditorBridge"
UNREAL_BRIDGE = "vvpost_unreal_bridge.py"
# Engine caches never enter a staged change, even when the project has no .gitignore for them.
CACHES = {"godot": (".godot", ".import"), "unity": ("Library", "Temp", "Logs", "obj", "UserSettings", "Build", "Builds"),
          "unreal": ("Binaries", "Intermediate", "Saved", "DerivedDataCache", "Build")}
CAPTURE_SIZE = (1280, 720)
LFS_POINTER = b"version https://git-lfs.github.com/spec/v1"


def unreal_map(scene):
    """Content/Maps/A.umap -> /Game/Maps/A, Plugins/X/Content/B.umap -> /X/B. Only names Unreal accepts."""
    match = re.fullmatch(r"Content/([A-Za-z0-9_/-]+)\.umap", scene)
    if match:
        return "/Game/" + match[1]
    match = re.fullmatch(r"Plugins/(?:[A-Za-z0-9_-]+/)*?([A-Za-z0-9_-]+)/Content/([A-Za-z0-9_/-]+)\.umap", scene)
    return "/" + match[1] + "/" + match[2] if match else None


def host_platform():
    return {"nt": "Win64"}.get(os.name) or ("Mac" if os.uname().sysname == "Darwin" else "Linux")


def unreal_tools(binary):
    """UnrealEditor-Cmd lives in Engine/Binaries/<Platform>. RunUAT and Build sit in Engine/Build/BatchFiles."""
    engine = Path(binary).resolve().parents[2]
    batch = engine / "Build" / "BatchFiles"
    if os.name == "nt":
        return batch / "RunUAT.bat", batch / "Build.bat"
    return batch / "RunUAT.sh", batch / ("Mac" if host_platform() == "Mac" else "Linux") / "Build.sh"


def unity_command(binary, copy, output, operation):
    log = ["-logFile", str(output / "editor.log")]
    if operation == "test":
        return [binary, "-batchmode", "-nographics", "-projectPath", str(copy), "-runTests", "-testPlatform",
                "EditMode", "-testResults", str(output / "results.xml"), *log]
    # Capture needs the GPU, so only capture runs without -nographics.
    return [binary, "-batchmode", *([] if operation == "capture" else ["-nographics"]), "-projectPath", str(copy),
            "-executeMethod", "VVPost.EditorBridge.Bridge.Run", "-vvpostJob", str(output / "job.json"), *log]


def unreal_commands(binary, copy, scene, output, operation):
    project, = copy.glob("*.uproject")
    common = ["-unattended", "-nop4", "-nosplash", "-nosound", "-stdout", "-FullStdOutLogOutput"]
    uat, build = unreal_tools(binary)
    steps = []
    modules = json.loads(project.read_text(encoding="utf-8-sig")).get("Modules")
    if modules and operation != "build":
        # C++ projects: the editor needs its modules compiled before it can open the copy.
        steps.append([str(build), project.stem + "Editor", host_platform(), "Development", "-Project=" + str(project),
                      "-WaitMutex", "-NoHotReload"])
    if operation == "test":
        steps.append([binary, str(project), *common, "-nullrhi", "-ExecCmds=Automation RunTests Project; Quit",
                      "-TestExit=Automation Test Queue Empty", "-ReportExportPath=" + str(output)])
    elif operation == "build":
        steps.append([str(uat), "BuildCookRun", "-project=" + str(project), "-noP4", "-unattended", "-utf8output",
                      "-platform=" + host_platform(), "-clientconfig=Development", "-build", "-cook", "-stage", "-pak",
                      "-archive", "-archivedirectory=" + str(output / "build"), "-map=" + unreal_map(scene),
                      "-unrealexe=" + binary])
    else:
        steps.append([binary, str(project), "-ExecutePythonScript=" + str(copy / UNREAL_BRIDGE), *common,
                      "-abslog=" + str(output / "editor.log"), "-RenderOffscreen" if operation == "capture" else "-nullrhi"])
    return steps


def local_commands(engine, binary, copy, scene, operation, output, preset):
    if engine == "godot":
        cmd = [binary, "--headless", "--path", str(copy)]
        if operation == "build":
            return [cmd + ["--export-debug", preset, str(output / "game.exe" if os.name == "nt" else output / "game.x86_64")]]
        return [cmd + ["--quit-after", "2", "res://" + scene]]
    if engine == "unity":
        return [unity_command(binary, copy, output, operation)]
    return unreal_commands(binary, copy, scene, output, operation)


def folder_size(path):
    return sum(f.stat().st_size for f in path.rglob("*") if f.is_file() and not f.is_symlink()) if path.is_dir() else 0


class Adapter:
    def __init__(self, args):
        self.args = args
        self.root = Path(args.project).resolve(strict=True)
        self.engine = args.engine
        marker, self.extensions = ENGINES[self.engine]
        project, = self.root.glob(marker)
        if not project.is_file() or not project.resolve().is_relative_to(self.root):
            raise ValueError("Invalid project marker")
        self.top = Path(git(self.root, "rev-parse", "--show-toplevel")).resolve()
        self.prefix = git(self.root, "rev-parse", "--show-prefix")
        self.output = Path(args.output).resolve()
        if self.output.is_relative_to(self.top):
            raise ValueError("Choose an output folder outside the repository")
        self.output.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.current = None
        self.cancelled = threading.Event()
        self.actions = {"inspect"}
        self.bridge = {}
        if args.binary or args.image:
            self.actions.add("test")
            if self.engine == "godot" and args.preset:
                self.actions.add("build")
        if args.binary and self.engine in ("unity", "unreal"):
            # The editor itself inspects, builds, captures and re-saves the scene through a bundled bridge.
            names = UNITY_BRIDGE if self.engine == "unity" else (UNREAL_BRIDGE,)
            self.bridge = {n: hashlib.sha256((BRIDGES / self.engine / n).read_bytes()).digest() for n in names}
            self.actions.update(("capture", "apply"))
            if self.engine == "unity" or unreal_tools(args.binary)[0].is_file():
                self.actions.add("build")
        if args.image and (self.engine != "godot" or not re.fullmatch(r"[a-z0-9./:_-]+@sha256:[0-9a-f]{64}", args.image)):
            raise ValueError("Use a pinned Godot image")
        self.helpers = {}
        for op in OPS[1:]:
            path = getattr(args, op)
            if path:
                helper = Path(path).resolve(strict=True)
                if not helper.is_file() or helper.is_relative_to(self.top):
                    raise ValueError("Use a trusted executable outside the repository")
                self.helpers[op] = (helper, hashlib.sha256(helper.read_bytes()).digest())
                self.actions.add(op)

    def status(self):
        return dict(root=str(self.root), engine=self.engine, version=self.args.version,
                    revision=git(self.root, "rev-parse", "HEAD"),
                    dirty=bool(git(self.root, "status", "--porcelain", "--", ".")),
                    license=self.engine != "unity" or self.args.licensed, operations=sorted(self.actions))

    def invoke(self, name, args):
        if name == "editor_status":
            return self.status()
        if not name.startswith("editor_") or not self.lock.acquire(False):
            raise ValueError("Unavailable")
        try:
            self.cancelled.clear()
            self.current = args.get("id")
            return self.execute(name[7:], args)
        finally:
            self.current = None
            self.lock.release()

    def uses_bridge(self, op):
        return bool(self.bridge) and op in ("inspect", "capture", "apply") and op not in self.helpers

    def execute(self, op, args):
        state = self.status()
        scene = args["scene"]
        ticket = str(uuid.UUID(args["id"]))
        revision = args["revision"]
        deadline = int(args["expires"]) / 1000
        if (args["engine"] != self.engine or op not in self.actions or state["dirty"] or not state["license"]
                or revision != state["revision"] or not time.time() < deadline <= time.time() + 901
                or not isinstance(scene, str) or any(s in scene for s in ("\\", ":", "\r", "\n"))
                or any(p in ("", ".", "..") for p in scene.split("/")) or not scene.lower().endswith(self.extensions)):
            raise ValueError("Invalid request")
        target = (self.root / scene).resolve(strict=True)
        if not target.is_relative_to(self.root) or not target.is_file():
            raise ValueError("Invalid scene")
        git(self.root, "--literal-pathspecs", "ls-files", "--error-unmatch", "--", scene)
        if self.engine == "unreal" and self.args.binary and op not in self.helpers and not unreal_map(scene):
            raise ValueError("Unreal map outside Content or with a name Unreal rejects")
        output = self.output / ticket
        output.mkdir(mode=0o700, exist_ok=False)
        result = dict(id=ticket, revision=revision, ok=True)
        if op == "inspect" and not self.uses_bridge(op):
            # Without an editor executable, inspect only reads the committed file size.
            result["count"] = target.stat().st_size
        else:
            with tempfile.TemporaryDirectory(prefix="vvpost-engine-") as temp:
                tree = Path(temp).resolve() / "tree"  # resolve: Windows TEMP can be a short 8.3 path
                copy = tree / self.prefix
                copy.mkdir(parents=True)
                self.snapshot(revision, Path(temp), copy)
                if not (copy / scene).is_file() or self.status() != state:
                    raise ValueError("Snapshot changed")
                pristine = {}
                if self.uses_bridge(op) or (self.engine == "unity" and self.bridge and op == "build" and op not in self.helpers):
                    pristine = self.install_bridge(copy, scene, output, op)
                env = {k: os.environ[k] for k in ("PATH", "HOME", "TEMP", "TMP", "USERPROFILE", "SystemRoot",
                                                    "LOCALAPPDATA", "APPDATA", "PROGRAMDATA") if k in os.environ}
                if self.engine == "unreal" and pristine:
                    env["VVPOST_EDITOR_JOB"] = str(output / "job.json")
                if op in self.helpers:
                    exe, digest = self.helpers[op]
                    if digest != hashlib.sha256(exe.read_bytes()).digest():
                        raise ValueError("Helper changed")
                    steps = [[str(exe), str(copy), scene, str(output), revision]]
                elif self.args.image:
                    cmd = ["docker","run","--rm","--pull=never","--network=none","--cap-drop=ALL",
                           "--security-opt=no-new-privileges","--pids-limit=256","--memory=4g","--cpus=2",
                           "--name","vvpost-"+ticket,"-v",str(copy)+":/project","-v",str(output)+":/output",
                           "--entrypoint","godot",self.args.image,"--headless","--path","/project"]
                    cmd += ["--export-debug",self.args.preset,"/output/game.x86_64"] if op == "build" else ["--quit-after","2","res://"+scene]
                    steps = [cmd]
                else:
                    steps = local_commands(self.engine, self.args.binary, copy, scene, op, output, self.args.preset)
                result["ok"] = self.run_steps(steps, copy, env, output, deadline, ticket, op)
                if pristine:
                    report = self.read_report(output)
                    result["ok"] = result["ok"] and report.get("ok") is True
                    if op == "inspect":
                        result["count"] = int(report.get("objects", report.get("actors", 0)))
                if op == "build" and result["ok"] and op not in self.helpers and self.engine != "godot":
                    # The engine reported success: the build folder must hold the player.
                    result["count"] = folder_size(output / "build")
                    result["ok"] = result["count"] > 0
                if op == "capture" and result["ok"]:
                    image = output / "capture.png"
                    if (not image.is_file() or image.is_symlink() or image.stat().st_size > 32000000
                            or image.read_bytes()[:8] != b"\x89PNG\r\n\x1a\n"):
                        raise ValueError("Invalid capture")
                    result["artifact"] = hashlib.sha256(image.read_bytes()).hexdigest()
                if op == "apply" and result["ok"]:
                    for path, data in pristine.items():
                        if data is None:
                            shutil.rmtree(path, ignore_errors=True) if path.is_dir() else path.unlink(missing_ok=True)
                        else:
                            path.write_bytes(data)
                    result.update(self.stage(tree, revision, ticket, op, scene, output))
        with (output / "result.json").open("x", encoding="utf8") as f:
            json.dump(result, f)
        return result

    def snapshot(self, revision, temp, copy):
        """Only committed ordinary files. No working tree changes, submodules or symlinks. LFS objects are smudged."""
        archive = temp / "snapshot.tar"
        subprocess.run(["git", "-C", self.root, "archive", "--format=tar", "-o", archive, revision, "."],
                       timeout=90, check=True, stderr=subprocess.DEVNULL)
        with tarfile.open(archive) as tf:
            for member in tf:
                if not member.isdir() and not member.isfile():
                    raise ValueError("Unsupported snapshot entry")
                dest = (copy / member.name).resolve()
                if not dest.is_relative_to(copy) or ":" in member.name or "\\" in member.name:
                    raise ValueError("Invalid snapshot path")
                if member.isdir():
                    dest.mkdir(parents=True, exist_ok=True)
                    continue
                dest.parent.mkdir(parents=True, exist_ok=True)
                with tf.extractfile(member) as source:
                    data = source.read(len(LFS_POINTER))
                    with dest.open("xb") as target_file:
                        target_file.write(data)
                        shutil.copyfileobj(source, target_file)
                if data == LFS_POINTER and member.size < 1024:
                    self.smudge(dest)
                if member.mode & 0o111:
                    dest.chmod(0o700)
        archive.unlink()

    def smudge(self, path):
        pointer = path.read_bytes()
        try:
            content = subprocess.run(["git", "-C", self.root, "lfs", "smudge"], input=pointer, capture_output=True,
                                     timeout=300, check=True).stdout
        except (OSError, subprocess.SubprocessError) as error:
            raise ValueError("Git LFS object unavailable") from error
        path.write_bytes(content)

    def install_bridge(self, copy, scene, output, op):
        """Copies the verified bridge into the snapshot. Returns what to restore before staging a change."""
        for name, digest in self.bridge.items():
            if hashlib.sha256((BRIDGES / self.engine / name).read_bytes()).digest() != digest:
                raise ValueError("Bridge changed")
        job = dict(operation=op, scene=scene, output=str(output), width=CAPTURE_SIZE[0], height=CAPTURE_SIZE[1])
        pristine = {}
        if self.engine == "unity":
            folder = copy / UNITY_BRIDGE_DIR
            if folder.exists():
                raise ValueError("Bridge folder already in the project")
            (folder / "Editor").mkdir(parents=True)
            for name in UNITY_BRIDGE:
                shutil.copyfile(BRIDGES / "unity" / name, folder / "Editor" / name)
            pristine[folder] = None
            pristine[folder.with_name(folder.name + ".meta")] = None
        else:
            project, = copy.glob("*.uproject")
            original = project.read_bytes()
            descriptor = json.loads(original.decode("utf-8-sig"))
            plugins = descriptor.setdefault("Plugins", [])
            if not any(p.get("Name") == "PythonScriptPlugin" and p.get("Enabled") for p in plugins):
                plugins.append({"Name": "PythonScriptPlugin", "Enabled": True})
                project.write_text(json.dumps(descriptor, indent="\t"), encoding="utf-8")
                pristine[project] = original
            script = copy / UNREAL_BRIDGE
            if script.exists():
                raise ValueError("Bridge file already in the project")
            shutil.copyfile(BRIDGES / "unreal" / UNREAL_BRIDGE, script)
            pristine[script] = None
            job.update(map=unreal_map(scene), settle_ticks=120)
        with (output / "job.json").open("x", encoding="utf8") as f:
            json.dump(job, f)
        return pristine

    def read_report(self, output):
        path = output / "bridge.json"
        if not path.is_file() or path.is_symlink() or path.stat().st_size > 65536:
            return {}
        try:
            report = json.loads(path.read_text(encoding="utf-8-sig"))
        except ValueError:
            return {}
        return report if isinstance(report, dict) else {}

    def run_steps(self, steps, copy, env, output, deadline, ticket, op):
        for index, cmd in enumerate(steps):
            seconds = int(deadline - time.time())
            if seconds < 1 or self.cancelled.is_set():
                raise ValueError("Expired")
            try:
                with (output / ("process-%d.log" % index)).open("xb") as log, \
                        subprocess.Popen(cmd, cwd=copy, env=env, stdin=subprocess.DEVNULL,
                                         stdout=log, stderr=subprocess.STDOUT) as proc:
                    while proc.poll() is None:
                        if self.cancelled.wait(0.25) or time.time() >= deadline:
                            proc.kill()
                            raise TimeoutError()
                    if proc.returncode != 0:
                        return False
            except TimeoutError:
                if self.args.image and op not in self.helpers:
                    subprocess.run(["docker", "stop", "vvpost-"+ticket], timeout=20, capture_output=True)
                raise
        return True

    def stage(self, tree, revision, ticket, op, scene, output):
        """Commits the changed copy on vvpost/editor/<ticket>, parented on the revision. The checkout,
        its index and HEAD stay as they are. Engine caches and untracked engine output are left out."""
        gitdir = git(self.root, "rev-parse", "--absolute-git-dir")
        with tempfile.TemporaryDirectory(prefix="vvpost-index-") as temp:
            env = dict(os.environ, GIT_INDEX_FILE=str(Path(temp) / "index"), GIT_DIR=gitdir, GIT_WORK_TREE=str(tree),
                       GIT_AUTHOR_NAME="VVPost Editor", GIT_AUTHOR_EMAIL="editor@vvpost.invalid",
                       GIT_COMMITTER_NAME="VVPost Editor", GIT_COMMITTER_EMAIL="editor@vvpost.invalid")
            run = lambda *a, **k: subprocess.run(["git", *a], env=env, cwd=tree, check=True, capture_output=True,
                                                  timeout=120, **k).stdout.decode().strip()
            run("read-tree", revision)
            base = self.prefix.rstrip("/") or "."
            excludes = [":(exclude)" + self.prefix + cache for cache in CACHES[self.engine]]
            run("add", "-A", "--", base, *excludes)
            new_tree = run("write-tree")
            if new_tree == run("rev-parse", revision + "^{tree}"):
                return dict(count=0)
            commit = run("commit-tree", new_tree, "-p", revision, "-m",
                         "VVPost: %s de %s no editor\n\nPedido %s" % (op, scene, ticket))
            branch = "vvpost/editor/" + ticket
            run("update-ref", "refs/heads/" + branch, commit, "")
            patch = subprocess.run(["git", "--git-dir", gitdir, "diff", "--binary", revision, commit],
                                   check=True, capture_output=True, timeout=120).stdout
            (output / "changes.patch").write_bytes(patch)
            changed = run("diff", "--name-only", revision, commit).splitlines()
        return dict(count=len(changed), branch=branch, artifact=hashlib.sha256(patch).hexdigest())


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        # Read the body before any answer, the refusal included: on Windows, closing the connection with unread bytes
        # sends a reset, and the client got WinError 10053 (connection aborted) instead of the 403.
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            size = -1
        body = self.rfile.read(size) if 0 < size < 16384 else None
        if (self.path != "/mcp" or self.headers.get("Origin") or
                not hmac.compare_digest(self.headers.get("Authorization", ""), "Bearer " + self.server.token)):
            self.send_error(403)
            return
        try:
            if body is None:
                raise ValueError()
            msg = json.loads(body)
            method = msg["method"]
            if method == "notifications/cancelled":
                if msg["params"].get("requestId") == self.server.adapter.current and self.server.adapter.current:
                    self.server.adapter.cancelled.set()
                self.send_response(202)
                self.end_headers()
                return
            if method == "notifications/initialized":
                self.send_response(202)
                self.end_headers()
                return
            if method == "initialize":
                result = dict(protocolVersion="2025-06-18", capabilities={"tools": {}}, serverInfo={"name":"VVPost Editor","version":"1"})
            elif method == "tools/list":
                result = {"tools":[{"name":"editor_"+op,"inputSchema":{"type":"object"}} for op in ["status",*sorted(self.server.adapter.actions)]]}
            elif method == "tools/call":
                p = msg["params"]
                data = self.server.adapter.invoke(p["name"], p["arguments"])
                result = {"structuredContent":data,"content":[{"type":"text","text":json.dumps(data)}]}
            else:
                raise ValueError()
            raw = json.dumps(dict(jsonrpc="2.0",id=msg["id"],result=result)).encode()
        except Exception:
            self.send_error(409)
            return
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("engine", choices=ENGINES)
    parser.add_argument("project")
    parser.add_argument("--version", required=True)
    parser.add_argument("--output",default=str(Path.home()/".vvpost-editor"))
    parser.add_argument("--port",default=48731,type=int)
    parser.add_argument("--licensed",action="store_true")
    parser.add_argument("--binary", type=lambda p:str(Path(p).resolve(strict=True)))
    parser.add_argument("--image")
    parser.add_argument("--preset")
    for op in OPS[1:]:
        parser.add_argument("--"+op)
    args=parser.parse_args()
    if args.binary and (not Path(args.binary).is_file() or Path(args.binary).is_relative_to(Path(git(args.project,'rev-parse','--show-toplevel')).resolve())):
        parser.error("Choose an editor executable outside the checkout")
    server=ThreadingHTTPServer(("127.0.0.1",args.port),Handler)
    server.adapter=Adapter(args)
    server.token=secrets.token_urlsafe(32)
    if args.port == 0:
        print("adapter",server.server_port,server.token,flush=True)
    else:
        print("Local adapter key (only enter in VVPost MCP panel):",server.token,flush=True)
    server.serve_forever()


if __name__=="__main__":
    main()
