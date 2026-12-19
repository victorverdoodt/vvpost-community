"""Local adapter integration checks. No engine or license required."""
from argparse import Namespace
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
            with patch("editor_adapter.local_command",return_value=[sys.executable,"level.tscn"]):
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


if __name__=="__main__":
    unittest.main()
