"""Local adapter integration checks. No engine or license required."""
from argparse import Namespace
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import uuid

from editor_adapter import Adapter, ENGINES, Handler, ThreadingHTTPServer, git


class AdapterTest(unittest.TestCase):
    def project(self, engine):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve() / "repo"
        root.mkdir()
        marker, extensions = ENGINES[engine]
        file = root / marker.replace("*", "Example")
        file.parent.mkdir(exist_ok=True)
        file.write_text("test")
        scene = "level"+extensions[0]
        (root / scene).write_text("demo")
        git(root, "init", "-q")
        git(root, "add", ".")
        git(root, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture")
        opts = Namespace(engine=engine, project=str(root), output=tmp.name+"/results", version="1",
                         licensed=True, binary=None,image=None,preset=None,build=None,capture=None,apply=None,test=None)
        args = dict(engine=engine,revision=git(root,"rev-parse","HEAD"),scene=scene,id=str(uuid.uuid4()),
                    expires=(time.time()+60)*1000)
        return opts,args

    def test_transport(self):
        for engine in ENGINES:
            opts,args = self.project(engine)
            with ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
                server.adapter=Adapter(opts)
                server.token=uuid.uuid4().hex
                threading.Thread(target=server.serve_forever,daemon=True).start()
                try:
                    def send(method, params, token=server.token):
                        r=Request("http://127.0.0.1:%d/mcp"%server.server_port,
                                  json.dumps(dict(jsonrpc="2.0",id=1,method=method,params=params)).encode(),
                                  {"Authorization":"Bearer "+token})
                        with urlopen(r,timeout=10) as response:
                            return json.load(response)["result"]
                    with self.assertRaises(HTTPError):
                        send("initialize",{}, "incorrect")
                    self.assertIn("capabilities",send("initialize",{}))
                    params=dict(name="editor_inspect",arguments=args)
                    result=send("tools/call",params)["structuredContent"]
                    self.assertEqual(result,dict(ok=True,revision=args["revision"],id=args["id"],count=4))
                    with self.assertRaises(HTTPError):
                        send("tools/call",params)
                finally:
                    server.shutdown()

    def test_refusal_reads_the_request_body(self):
        # Unread request bytes make Windows reset the connection before the client reads the 403.
        from io import BytesIO
        from email.message import Message
        body = json.dumps(dict(jsonrpc="2.0", id=1, method="initialize", params={})).encode()
        for token in ("incorrect", None):
            handler = Handler.__new__(Handler)
            handler.server = Namespace(token="right", adapter=None)
            handler.path, handler.command, handler.request_version = "/mcp", "POST", "HTTP/1.1"
            handler.requestline, handler.client_address, handler.close_connection = "POST /mcp HTTP/1.1", ("127.0.0.1", 0), True
            handler.headers = Message()
            handler.headers["Content-Length"] = str(len(body))
            if token:
                handler.headers["Authorization"] = "Bearer " + token
            handler.rfile, handler.wfile = BytesIO(body), BytesIO()
            handler.do_POST()
            self.assertIn(b" 403 ", handler.wfile.getvalue().split(b"\r\n")[0])
            self.assertEqual(handler.rfile.read(), b"")

    def test_snapshot_and_review(self):
        opts,args=self.project("godot")
        opts.test=sys.executable
        (Path(opts.project) / "level.tscn").write_text("import pathlib; pathlib.Path('modified').touch()")
        git(opts.project,"add",".")
        git(opts.project,"-c","user.name=Test","-c","user.email=test@example.invalid","commit","-qm","script")
        args["revision"]=git(opts.project,"rev-parse","HEAD")
        # Use a local fixture executable with the same arguments as an approved hook.
        if os.name=="nt":
            opts.test=None
            opts.binary=sys.executable
            from unittest.mock import patch
            with patch("editor_adapter.local_commands",return_value=[[sys.executable,"level.tscn"]]):
                self.assertTrue(Adapter(opts).invoke("editor_test",args)["ok"])
        else:
            hook=Path(opts.output).parent/"hook"
            hook.write_text('#!/bin/sh\nexec "' +sys.executable+ '" "$2"\n')
            hook.chmod(0o700)
            opts.test=str(hook)
            self.assertTrue(Adapter(opts).invoke("editor_test",args)["ok"])
        self.assertFalse((Path(opts.project)/"modified").exists())

    def test_rejections(self):
        opts,args=self.project("unity")
        opts.licensed=False
        self.assertFalse(Adapter(opts).status()["license"])
        opts.licensed=True
        adapter=Adapter(opts)
        for change in [dict(scene="../level.unity"),dict(revision="b"*40),dict(expires=0),dict(engine="godot")]:
            with self.assertRaises(ValueError):
                adapter.invoke("editor_inspect",{**args,**change})
        (Path(opts.project)/"level.unity").write_text("changed")
        with self.assertRaises(ValueError):
            adapter.invoke("editor_inspect",args)


UNITY_SCENE = "%YAML 1.1\n--- !u!1 &1\nGameObject: {}\n--- !u!1 &2\nGameObject: {}\n--- !u!4 &3\nTransform: {}\n"
FAKE = Path(__file__).resolve().parent / "fake_editor_engine.py"


@unittest.skipIf(os.name == "nt", "the stand-in engines are shell scripts")
class EngineBridgeTest(unittest.TestCase):
    """Unity and Unreal through the bundled bridges, with stand-in executables (fake_editor_engine.py)."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        git(self.repo, "init", "-q")

    def tool(self, path, role):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('#!/bin/sh\nexec "%s" "%s" %s "$@"\n' % (sys.executable, FAKE, role))
        path.chmod(0o700)
        return path

    def commit(self, files):
        for name, text in files.items():
            (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / name).write_text(text)
        git(self.repo, "add", ".")
        git(self.repo, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture")
        return git(self.repo, "rev-parse", "HEAD")

    def adapter(self, engine, project, binary):
        opts = Namespace(engine=engine, project=str(project), output=str(self.tmp / "results"), version="1",
                         licensed=True, binary=str(binary), image=None, preset=None, build=None, capture=None,
                         apply=None, test=None)
        return Adapter(opts)

    def call(self, adapter, op, scene, revision):
        args = dict(engine=adapter.engine, revision=revision, scene=scene, id=str(uuid.uuid4()),
                    expires=(time.time() + 120) * 1000)
        return adapter.invoke("editor_" + op, args)

    def unchanged(self, revision):
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), revision)
        self.assertEqual(git(self.repo, "status", "--porcelain"), "")

    def test_unity_operations(self):
        revision = self.commit({"game/ProjectSettings/ProjectVersion.txt": "m_EditorVersion: 6000.0.30f1",
                                "game/Assets/Scenes/Main.unity": UNITY_SCENE, "README.md": "outside the project"})
        adapter = self.adapter("unity", self.repo / "game", self.tool(self.tmp / "Unity", "unity"))
        self.assertEqual(adapter.status()["operations"], ["apply", "build", "capture", "inspect", "test"])
        scene = "Assets/Scenes/Main.unity"
        self.assertEqual(self.call(adapter, "inspect", scene, revision)["count"], 2)
        self.assertTrue(self.call(adapter, "test", scene, revision)["ok"])
        build = self.call(adapter, "build", scene, revision)
        self.assertTrue(build["ok"])
        self.assertGreater(build["count"], 0)
        capture = self.call(adapter, "capture", scene, revision)
        image = self.tmp / "results" / capture["id"] / "capture.png"
        self.assertEqual(capture["artifact"], hashlib.sha256(image.read_bytes()).hexdigest())
        applied = self.call(adapter, "apply", scene, revision)
        self.assertEqual((applied["ok"], applied["count"]), (True, 1))
        self.unchanged(revision)
        branch = "vvpost/editor/" + applied["id"]
        self.assertEqual(applied["branch"], branch)
        self.assertEqual(git(self.repo, "rev-parse", branch + "^"), revision)
        # Only the re-saved scene: no Library cache, no bridge, nothing outside the project.
        self.assertEqual(git(self.repo, "diff", "--name-only", revision, branch), "game/" + scene)
        self.assertIn("Transform", git(self.repo, "show", branch + ":game/" + scene))
        patch = (self.tmp / "results" / applied["id"] / "changes.patch").read_bytes()
        self.assertEqual(applied["artifact"], hashlib.sha256(patch).hexdigest())

    def test_unity_missing_script_fails_inspect(self):
        revision = self.commit({"ProjectSettings/ProjectVersion.txt": "m_EditorVersion: 6000.0.30f1",
                                "Assets/Broken.unity": UNITY_SCENE + "# missing-script\n"})
        adapter = self.adapter("unity", self.repo, self.tool(self.tmp / "Unity", "unity"))
        self.assertFalse(self.call(adapter, "inspect", "Assets/Broken.unity", revision)["ok"])
        self.assertFalse(self.call(adapter, "apply", "Assets/Broken.unity", revision)["ok"])
        self.assertEqual(git(self.repo, "branch", "--list", "vvpost/*"), "")

    def test_unreal_operations(self):
        revision = self.commit({"Game.uproject": json.dumps({"FileVersion": 3, "Modules": [{"Name": "Game"}]}),
                                "Content/Maps/Arena.umap": "Begin Actor\nBegin Actor\nBegin Actor\n",
                                "Content/Bad Name.umap": "Begin Actor\n"})
        engine = self.tmp / "UE_5.5" / "Engine"
        binary = self.tool(engine / "Binaries" / "Linux" / "UnrealEditor-Cmd", "unreal")
        self.tool(engine / "Build" / "BatchFiles" / "RunUAT.sh", "uat")
        self.tool(engine / "Build" / "BatchFiles" / "Linux" / "Build.sh", "build")
        adapter = self.adapter("unreal", self.repo, binary)
        self.assertEqual(adapter.status()["operations"], ["apply", "build", "capture", "inspect", "test"])
        scene = "Content/Maps/Arena.umap"
        inspect = self.call(adapter, "inspect", scene, revision)
        self.assertEqual((inspect["ok"], inspect["count"]), (True, 3))
        self.assertTrue((self.tmp / "results" / inspect["id"] / "process-0.log").is_file())
        self.assertTrue(self.call(adapter, "test", scene, revision)["ok"])
        build = self.call(adapter, "build", scene, revision)
        self.assertEqual((build["ok"], build["count"]), (True, 3))
        self.assertIn("artifact", self.call(adapter, "capture", scene, revision))
        applied = self.call(adapter, "apply", scene, revision)
        self.unchanged(revision)
        # The PythonScriptPlugin entry and the bridge stay out of the change; Saved and Binaries too.
        self.assertEqual(git(self.repo, "diff", "--name-only", revision, applied["branch"]), scene)
        with self.assertRaises(ValueError):
            self.call(adapter, "inspect", "Content/Bad Name.umap", revision)

    def test_unreal_without_uat_has_no_build(self):
        self.commit({"Game.uproject": "{}", "Content/A.umap": "Begin Actor\n"})
        binary = self.tool(self.tmp / "Engine" / "Binaries" / "Linux" / "UnrealEditor-Cmd", "unreal")
        self.assertNotIn("build", self.adapter("unreal", self.repo, binary).status()["operations"])

    def test_apply_without_changes_creates_no_branch(self):
        revision = self.commit({"Game.uproject": "{}", "Content/A.umap": "Begin Actor\n"})
        helper = self.tmp / "noop"
        helper.write_text("#!/bin/sh\nexit 0\n")
        helper.chmod(0o700)
        opts = Namespace(engine="unreal", project=str(self.repo), output=str(self.tmp / "results"), version="1",
                         licensed=True, binary=None, image=None, preset=None, build=None, capture=None,
                         apply=str(helper), test=None)
        result = self.call(Adapter(opts), "apply", "Content/A.umap", revision)
        self.assertEqual((result["ok"], result["count"]), (True, 0))
        self.assertNotIn("branch", result)


class UnrealBridgeTest(unittest.TestCase):
    """Runs the Unreal bridge script against a stand-in unreal module: the flow and the report, not the engine API."""

    def test_report(self):
        from unittest import mock
        import types
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        out = Path(tmp.name)
        calls = []

        class Vector:
            def __init__(self, x=0.0, y=0.0, z=0.0):
                self.v = [x, y, z]
            def length(self):
                return sum(c * c for c in self.v) ** 0.5
            def normalize(self):
                n = self.length()
                self.v = [c / n for c in self.v]
            def __add__(self, o):
                return Vector(*[a + b for a, b in zip(self.v, o.v)])
            def __mul__(self, k):
                return Vector(*[a * k for a in self.v])

        class Actor:
            def get_class(self):
                return types.SimpleNamespace(get_name=lambda: type(self).__name__)
            def get_components_by_class(self, cls):
                return [1]

        class CameraActor(Actor):
            pass

        class Capture:
            def __init__(self):
                self.capture_component2d = mock.MagicMock()

        world = object()
        subsystems = {
            "LevelEditorSubsystem": mock.Mock(load_level=lambda path: calls.append(("load", path)) or True),
            "UnrealEditorSubsystem": mock.Mock(get_editor_world=lambda: world),
            "EditorActorSubsystem": mock.Mock(get_all_level_actors=lambda: [Actor(), Actor()],
                                              spawn_actor_from_class=lambda *a, **k: Capture()),
            "EditorAssetSubsystem": mock.Mock(save_asset=lambda path, only_if_is_dirty: calls.append(("save", path, only_if_is_dirty)) or True),
        }
        def export(_world, _target, folder, name):
            (Path(folder) / (name + ".png")).write_bytes(b"\x89PNG\r\n\x1a\n")
        unreal = types.SimpleNamespace(
            get_editor_subsystem=lambda cls: subsystems[cls], CameraActor=CameraActor, PrimitiveComponent=object,
            SceneCapture2D=object, Vector=Vector, log_error=lambda text: None,
            **{name: name for name in subsystems},
            TextureRenderTargetFormat=types.SimpleNamespace(RTF_RGBA8=1),
            SceneCaptureSource=types.SimpleNamespace(SCS_FINAL_COLOR_LDR=1),
            GameplayStatics=types.SimpleNamespace(get_actor_array_bounds=lambda a, b: (Vector(), Vector(100, 100, 100))),
            MathLibrary=types.SimpleNamespace(find_look_at_rotation=lambda a, b: (0, 0, 0)),
            RenderingLibrary=types.SimpleNamespace(create_render_target2d=lambda *a: object(), export_render_target=export))
        script = Path(__file__).resolve().parent / "editor_bridges" / "unreal" / "vvpost_unreal_bridge.py"
        for op in ("inspect", "capture", "apply"):
            job = out / (op + ".json")
            job.write_text(json.dumps(dict(operation=op, map="/Game/Maps/A", output=str(out), width=8, height=8)))
            with mock.patch.dict(sys.modules, unreal=unreal), mock.patch.dict(os.environ, VVPOST_EDITOR_JOB=str(job)):
                exec(compile(script.read_text(), str(script), "exec"), {"__name__": "__main__"})
            report = json.loads((out / "bridge.json").read_text())
            self.assertEqual((report["ok"], report["actors"], report.get("error")), (True, 2, None))
        self.assertTrue((out / "capture.png").is_file())
        self.assertIn(("save", "/Game/Maps/A", False), calls)


if __name__=="__main__":
    unittest.main()
