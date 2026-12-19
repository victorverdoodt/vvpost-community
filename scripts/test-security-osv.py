import json, pathlib, tempfile, subprocess, sys
samples={
 "requirements.txt":"requests==2.32.5\n",
 "package-lock.json":json.dumps({"name":"sample","version":"1.0.0","lockfileVersion":3,"packages":{"node_modules/lodash":{"version":"4.17.20"}}}),
 "go.mod":"module example.com/fixture\n\ngo 1.19\n\nrequire golang.org/x/text v0.3.6\n",
 "Cargo.lock":'version = 3\n[[package]]\nname = "time"\nversion = "0.1.42"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n',
 "Gemfile.lock":"GEM\n  remote: https://rubygems.org/\n  specs:\n    rack (2.2.3)\n\nPLATFORMS\n  ruby\n\nDEPENDENCIES\n  rack\n",
 "composer.lock":json.dumps({"packages":[{"name":"symfony/http-foundation","version":"v5.4.0"}],"packages-dev":[]})
}
lib='Newtonsoft.Json/12.0.1'
nuget={'App.deps.json':{'runtimeTarget':{'name':'.NETCoreApp,Version=v8.0'},'targets':{'.NETCoreApp,Version=v8.0':{lib:{'runtime':{'lib/netstandard2.0/Newtonsoft.Json.dll':{}}}}},'libraries':{lib:{'type':'package','serviceable':True,'sha512':''}}},'packages.lock.json':{'version':1,'dependencies':{'net8.0':{'Newtonsoft.Json':{'type':'Transitive','resolved':'12.0.1'}}}},'project.assets.json':{'version':3,'targets':{'net8.0':{lib:{'type':'package'}}}},'packages.config':'<packages><package id="Newtonsoft.Json" version="12.0.1"/></packages>'}
samples.update({k:v if isinstance(v,str) else json.dumps(v) for k,v in nuget.items()})
# Run inside the built security kit, offline, with read-only root and tmpfs at /tmp.
for name,sample in samples.items():
 with tempfile.TemporaryDirectory() as root:
    pathlib.Path(root,name).write_text(sample)
    r=subprocess.run([sys.executable,"-I","/opt/vv-security/runner.py","osv"],cwd=root,capture_output=True)
    data=json.loads(r.stdout)
    assert r.returncode == 0 and data.get("findings"), (name, data.get("error"))
    assert all(item["file"] == name for item in data["findings"]), name
    print(name, "OK", flush=True)

with tempfile.TemporaryDirectory() as root:
    pathlib.Path(root,"Test.csproj").write_text("<Project />")
    pathlib.Path(root,"requirements.txt").write_text("requests==2.32.5")
    r=subprocess.run([sys.executable,"-I","/opt/vv-security/runner.py","osv"],cwd=root,capture_output=True)
    assert json.loads(r.stdout).get("error")=="NUGET_UNRESOLVED"
    print("Unresolved .NET project OK")
