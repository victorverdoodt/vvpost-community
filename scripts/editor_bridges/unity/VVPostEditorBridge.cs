// VVPost editor bridge for Unity. scripts/editor_adapter.py copies this file into the temporary snapshot only
// (Assets/VVPostEditorBridge/Editor), runs it with -executeMethod and removes it before staging any change.
// It never touches the user's checkout. Unity 2021.3 or newer.
using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;

namespace VVPost.EditorBridge
{
    public static class Bridge
    {
        [Serializable]
        class Job
        {
            public string operation;
            public string scene;
            public string output;
            public int width = 1280;
            public int height = 720;
        }

        [Serializable]
        class Report
        {
            public bool ok;
            public string operation;
            public string scene;
            public int objects;
            public int roots;
            public int components;
            public int missingScripts;
            public int cameras;
            public long bytes;
            public string target;
            public string camera;
            public string error;
        }

        public static void Run()
        {
            Job job = null;
            var report = new Report();
            var code = 1;
            try
            {
                var args = Environment.GetCommandLineArgs();
                var i = Array.IndexOf(args, "-vvpostJob");
                if (i < 0 || i + 1 >= args.Length) throw new ArgumentException("Missing -vvpostJob");
                job = JsonUtility.FromJson<Job>(File.ReadAllText(args[i + 1]));
                report.operation = job.operation;
                report.scene = job.scene;
                if (job.operation == "apply")
                {
                    // Re-save the scene and its .meta in this editor version. The adapter stages the diff on a branch.
                    AssetDatabase.ForceReserializeAssets(new[] { job.scene },
                        ForceReserializeAssetsOptions.ReserializeAssetsAndMetadata);
                    AssetDatabase.SaveAssets();
                }
                var scene = EditorSceneManager.OpenScene(job.scene, OpenSceneMode.Single);
                if (!scene.IsValid() || !scene.isLoaded) throw new InvalidOperationException("Scene did not open");
                Count(scene, report);
                switch (job.operation)
                {
                    case "inspect":
                        report.ok = report.missingScripts == 0;
                        break;
                    case "capture":
                        Capture(scene, job, report);
                        report.ok = true;
                        break;
                    case "build":
                        report.ok = Build(job, report);
                        break;
                    case "apply":
                        report.ok = true;
                        break;
                    default:
                        throw new ArgumentException("Unknown operation");
                }
                code = report.ok ? 0 : 2;
            }
            catch (Exception e)
            {
                report.ok = false;
                report.error = e.GetType().Name + ": " + e.Message;
                Debug.LogException(e);
            }
            finally
            {
                if (job != null && !string.IsNullOrEmpty(job.output))
                    File.WriteAllText(Path.Combine(job.output, "bridge.json"), JsonUtility.ToJson(report));
            }
            EditorApplication.Exit(code);
        }

        static void Count(Scene scene, Report report)
        {
            foreach (var root in scene.GetRootGameObjects())
            {
                report.roots++;
                foreach (var t in root.GetComponentsInChildren<Transform>(true))
                {
                    report.objects++;
                    report.components += t.GetComponents<Component>().Length;
                    report.missingScripts += GameObjectUtility.GetMonoBehavioursWithMissingScriptCount(t.gameObject);
                }
                report.cameras += root.GetComponentsInChildren<Camera>(true).Length;
            }
        }

        static Camera FindCamera(Scene scene)
        {
            Camera first = null;
            foreach (var root in scene.GetRootGameObjects())
                foreach (var cam in root.GetComponentsInChildren<Camera>(false))
                {
                    if (!cam.enabled || cam.targetTexture != null) continue;
                    if (cam.CompareTag("MainCamera")) return cam;
                    if (first == null) first = cam;
                }
            return first;
        }

        // With no camera in the scene, frame every renderer from above and to the side.
        static Camera FramingCamera(Scene scene)
        {
            var bounds = new Bounds(Vector3.zero, Vector3.one);
            var any = false;
            foreach (var root in scene.GetRootGameObjects())
                foreach (var r in root.GetComponentsInChildren<Renderer>(false))
                {
                    if (!any) bounds = r.bounds;
                    else bounds.Encapsulate(r.bounds);
                    any = true;
                }
            var go = new GameObject("VVPost capture camera");
            SceneManager.MoveGameObjectToScene(go, scene);
            var cam = go.AddComponent<Camera>();
            var distance = Mathf.Max(bounds.extents.magnitude, 1f) * 2.4f;
            go.transform.position = bounds.center + new Vector3(-1f, 0.8f, -1f).normalized * distance;
            go.transform.LookAt(bounds.center);
            cam.nearClipPlane = Mathf.Max(0.01f, distance / 1000f);
            cam.farClipPlane = distance * 4f;
            return cam;
        }

        static void Capture(Scene scene, Job job, Report report)
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null)
                throw new InvalidOperationException("Capture needs a graphics device. Do not use -nographics.");
            var cam = FindCamera(scene);
            report.camera = cam != null ? cam.name : "framing";
            if (cam == null) cam = FramingCamera(scene);
            var rt = new RenderTexture(job.width, job.height, 24, RenderTextureFormat.ARGB32);
            var previousTarget = cam.targetTexture;
            var previousActive = RenderTexture.active;
            try
            {
                var rendered = false;
#if UNITY_6000_0_OR_NEWER
                var request = new RenderPipeline.StandardRequest { destination = rt };
                if (GraphicsSettings.currentRenderPipeline != null && RenderPipeline.SupportsRenderRequest(cam, request))
                {
                    RenderPipeline.SubmitRenderRequest(cam, request);
                    rendered = true;
                }
#endif
                if (!rendered)
                {
                    cam.targetTexture = rt;
                    cam.Render();
                }
                RenderTexture.active = rt;
                var image = new Texture2D(job.width, job.height, TextureFormat.RGB24, false);
                image.ReadPixels(new Rect(0, 0, job.width, job.height), 0, 0);
                image.Apply();
                File.WriteAllBytes(Path.Combine(job.output, "capture.png"), image.EncodeToPNG());
                UnityEngine.Object.DestroyImmediate(image);
            }
            finally
            {
                cam.targetTexture = previousTarget;
                RenderTexture.active = previousActive;
                rt.Release();
                UnityEngine.Object.DestroyImmediate(rt);
            }
        }

        static bool Build(Job job, Report report)
        {
            BuildTarget target;
            string name;
            switch (Application.platform)
            {
                case RuntimePlatform.WindowsEditor:
                    target = BuildTarget.StandaloneWindows64;
                    name = "Game.exe";
                    break;
                case RuntimePlatform.OSXEditor:
                    target = BuildTarget.StandaloneOSX;
                    name = "Game.app";
                    break;
                default:
                    target = BuildTarget.StandaloneLinux64;
                    name = "Game.x86_64";
                    break;
            }
            report.target = target.ToString();
            if (!BuildPipeline.IsBuildTargetSupported(BuildTargetGroup.Standalone, target))
                throw new InvalidOperationException("Build support for " + target + " is not installed");
            var result = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { job.scene },
                locationPathName = Path.Combine(job.output, "build", name),
                target = target,
                options = BuildOptions.None
            });
            report.bytes = (long)result.summary.totalSize;
            if (result.summary.result != BuildResult.Succeeded)
                report.error = "Build " + result.summary.result + " with " + result.summary.totalErrors + " errors";
            return result.summary.result == BuildResult.Succeeded;
        }
    }
}
