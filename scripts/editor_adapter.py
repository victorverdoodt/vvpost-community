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


def local_command(engine, binary, root, scene, operation, output, preset):
    if engine == "godot":
        cmd = [binary, "--headless", "--path", str(root)]
        if operation == "build":
            return cmd + ["--export-debug", preset, str(output / "game.exe" if os.name == "nt" else output / "game.x86_64")]
        return cmd + ["--quit-after", "2", "res://" + scene]
    if engine == "unity":
        return [binary, "-batchmode", "-nographics", "-projectPath", str(root), "-runTests", "-testPlatform",
                "EditMode", "-testResults", str(output / "results.xml"), "-logFile", str(output / "editor.log")]
    project, = root.glob("*.uproject")
    return [binary, str(project), "-unattended", "-nop4", "-nullrhi", "-nosound",
            "-ExecCmds=Automation RunTests Project; Quit", "-TestExit=Automation Test Queue Empty",
            "-ReportExportPath=" + str(output)]


class Adapter:
    def __init__(self, args):
        self.args = args
        self.root = Path(args.project).resolve(strict=True)
        self.engine = args.engine
        marker, self.extensions = ENGINES[self.engine]
        project, = self.root.glob(marker)
        if not project.is_file() or not project.resolve().is_relative_to(self.root):
            raise ValueError("Invalid project marker")
        self.output = Path(args.output).resolve()
        if self.output.is_relative_to(Path(git(self.root, "rev-parse", "--show-toplevel")).resolve()):
            raise ValueError("Choose an output folder outside the repository")
        self.output.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.current = None
        self.cancelled = threading.Event()
        self.actions = {"inspect"}
        if args.binary or args.image:
            self.actions.add("test")
            if self.engine == "godot" and args.preset:
                self.actions.add("build")
        if args.image and (self.engine != "godot" or not re.fullmatch(r"[a-z0-9./:_-]+@sha256:[0-9a-f]{64}", args.image)):
            raise ValueError("Use a pinned Godot image")
        self.helpers = {}
        for op in OPS[1:]:
            path = getattr(args, op)
            if path:
                helper = Path(path).resolve(strict=True)
                if not helper.is_file() or helper.is_relative_to(Path(git(self.root, "rev-parse", "--show-toplevel")).resolve()):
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
        output = self.output / ticket
        output.mkdir(mode=0o700, exist_ok=False)
        result = dict(id=ticket, revision=revision, ok=True)
        if op == "inspect":
            result["count"] = target.stat().st_size
        else:
            with tempfile.TemporaryDirectory(prefix="vvpost-engine-") as temp:
                copy = Path(temp) / "project"
                copy.mkdir()
                # Only committed ordinary files. No working tree changes, submodules or symlinks.
                archive = Path(temp) / "snapshot.tar"
                subprocess.run(["git", "-C", self.root, "archive", "--format=tar", "-o", archive, revision, "."],
                               timeout=90, check=True, stderr=subprocess.DEVNULL)
                import tarfile
                with tarfile.open(archive) as tf:
                    for member in tf:
                        if not member.isdir() and not member.isfile():
                            raise ValueError("Unsupported snapshot entry")
                        dest = (copy / member.name).resolve()
                        if not dest.is_relative_to(copy) or ":" in member.name or "\\" in member.name:
                            raise ValueError("Invalid snapshot path")
                        if member.isdir():
                            dest.mkdir(parents=True, exist_ok=True)
                        else:
                            dest.parent.mkdir(parents=True, exist_ok=True)
                            with tf.extractfile(member) as source, dest.open("xb") as target_file:
                                shutil.copyfileobj(source, target_file)
                            if member.mode & 0o111:
                                dest.chmod(0o700)
                if not (copy / scene).is_file() or self.status() != state:
                    raise ValueError("Snapshot changed")
                env = {k: os.environ[k] for k in ("PATH", "HOME", "TEMP", "TMP", "USERPROFILE", "SystemRoot",
                                                    "LOCALAPPDATA", "APPDATA", "PROGRAMDATA") if k in os.environ}
                if op in self.helpers:
                    exe, digest = self.helpers[op]
                    if digest != hashlib.sha256(exe.read_bytes()).digest():
                        raise ValueError("Helper changed")
                    cmd = [str(exe), str(copy), scene, str(output), revision]
                elif self.args.image:
                    cmd = ["docker","run","--rm","--pull=never","--network=none","--cap-drop=ALL",
                           "--security-opt=no-new-privileges","--pids-limit=256","--memory=4g","--cpus=2",
                           "--name","vvpost-"+ticket,"-v",str(copy)+":/project","-v",str(output)+":/output",
                           "--entrypoint","godot",self.args.image,"--headless","--path","/project"]
                    cmd += ["--export-debug",self.args.preset,"/output/game.x86_64"] if op == "build" else ["--quit-after","2","res://"+scene]
                else:
                    cmd = local_command(self.engine, self.args.binary, copy, scene, op, output, self.args.preset)
                seconds = int(deadline - time.time())
                if seconds < 1 or self.cancelled.is_set():
                    raise ValueError("Expired")
                try:
                    with subprocess.Popen(cmd, cwd=copy, env=env, stdin=subprocess.DEVNULL,
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as proc:
                        while proc.poll() is None:
                            if self.cancelled.wait(0.25) or time.time() >= deadline:
                                proc.kill()
                                raise TimeoutError()
                        result["ok"] = proc.returncode == 0
                except TimeoutError:
                    if self.args.image and op not in self.helpers:
                        subprocess.run(["docker", "stop", "vvpost-"+ticket], timeout=20, capture_output=True)
                    raise
                if op == "capture" and result["ok"]:
                    image = output / "capture.png"
                    if image.is_symlink() or image.stat().st_size > 32000000:
                        raise ValueError("Invalid capture")
                    result["artifact"] = hashlib.sha256(image.read_bytes()).hexdigest()
                if op == "apply" and result["ok"]:
                    # Export staged output for review, never overwrite the user's checkout.
                    with tarfile.open(output / "review.tar", "x") as tf:
                        tf.add(copy, arcname="project")
        with (output / "result.json").open("x", encoding="utf8") as f:
            json.dump(result, f)
        return result


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if (self.path != "/mcp" or self.headers.get("Origin") or
                not hmac.compare_digest(self.headers.get("Authorization", ""), "Bearer " + self.server.token)):
            self.send_error(403)
            return
        try:
            size = int(self.headers["Content-Length"])
            if not 0 < size < 16384:
                raise ValueError()
            msg = json.loads(self.rfile.read(size))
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
