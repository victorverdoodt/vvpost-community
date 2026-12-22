"""VVPost editor bridge for Unreal Engine 5.

scripts/editor_adapter.py runs it inside the editor with -ExecutePythonScript, on a temporary copy of the commit.
The job comes from the VVPOST_EDITOR_JOB file: operation, map (long package name), output, width and height.
The bridge writes bridge.json next to it. It never touches the user's checkout.
"""
import json
import os
import traceback

import unreal

with open(os.environ["VVPOST_EDITOR_JOB"], encoding="utf8") as job_file:
    JOB = json.load(job_file)
REPORT = {"ok": False, "operation": JOB["operation"], "scene": JOB["map"]}


def write_report():
    with open(os.path.join(JOB["output"], "bridge.json"), "w", encoding="utf8") as f:
        json.dump(REPORT, f)


def actors():
    return unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()


def open_map():
    if not unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).load_level(JOB["map"]):
        raise RuntimeError("Map did not load: " + JOB["map"])
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    if world is None:
        raise RuntimeError("No editor world")
    found = actors()
    REPORT["actors"] = len(found)
    REPORT["cameras"] = len([a for a in found if isinstance(a, unreal.CameraActor)])
    REPORT["classes"] = len({a.get_class().get_name() for a in found})
    return world, found


def view_point(found):
    for actor in found:
        if isinstance(actor, unreal.CameraActor):
            REPORT["camera"] = actor.get_actor_label()
            return actor.get_actor_location(), actor.get_actor_rotation(), actor.camera_component.field_of_view
    REPORT["camera"] = "framing"
    visible = [a for a in found if a.get_components_by_class(unreal.PrimitiveComponent)]
    if visible:
        center, extent = unreal.GameplayStatics.get_actor_array_bounds(visible, True)
    else:
        center, extent = unreal.Vector(0, 0, 0), unreal.Vector(500, 500, 500)
    distance = max(extent.length(), 100.0) * 2.4
    direction = unreal.Vector(-1.0, -1.0, 0.8)
    direction.normalize()
    location = center + direction * distance
    return location, unreal.MathLibrary.find_look_at_rotation(location, center), 90.0


def capture(world, found):
    width, height = int(JOB["width"]), int(JOB["height"])
    target = unreal.RenderingLibrary.create_render_target2d(world, width, height,
                                                            unreal.TextureRenderTargetFormat.RTF_RGBA8)
    location, rotation, fov = view_point(found)
    subsystem = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    camera = subsystem.spawn_actor_from_class(unreal.SceneCapture2D, location, rotation, transient=True)
    try:
        component = camera.capture_component2d
        component.set_editor_property("texture_target", target)
        component.set_editor_property("capture_source", unreal.SceneCaptureSource.SCS_FINAL_COLOR_LDR)
        component.set_editor_property("fov_angle", fov)
        component.capture_scene()
        unreal.RenderingLibrary.export_render_target(world, target, JOB["output"], "capture.png")
    finally:
        subsystem.destroy_actor(camera)
    # Some engine versions add their own extension to the exported file.
    for name in ("capture.png", "capture.png.png", "capture"):
        path = os.path.join(JOB["output"], name)
        if os.path.isfile(path):
            if name != "capture.png":
                os.replace(path, os.path.join(JOB["output"], "capture.png"))
            return
    raise RuntimeError("Render target was not exported")


def apply_change():
    # Re-save the map in this engine version, even when nothing is dirty. The adapter stages the diff on a branch.
    if not unreal.get_editor_subsystem(unreal.EditorAssetSubsystem).save_asset(JOB["map"], only_if_is_dirty=False):
        raise RuntimeError("Map was not saved")


def run(opened=None):
    try:
        world, found = opened or open_map()
        if JOB["operation"] == "capture":
            capture(world, found)
        elif JOB["operation"] == "apply":
            apply_change()
        elif JOB["operation"] != "inspect":
            raise ValueError("Unknown operation")
        REPORT["ok"] = True
    except Exception as error:  # noqa: BLE001 - every failure goes to the report
        REPORT["error"] = type(error).__name__ + ": " + str(error)
        unreal.log_error(traceback.format_exc())
    finally:
        write_report()


def main():
    ticks = int(JOB.get("settle_ticks", 0))
    keep_alive = getattr(unreal, "EditorPythonScripting", None)
    if JOB["operation"] != "capture" or not ticks or not hasattr(keep_alive, "set_keep_python_script_alive"):
        run()
        return
    # Let shaders and streaming settle for a few frames before the capture (UE 5.5 or newer).
    try:
        opened = open_map()
    except Exception as error:  # noqa: BLE001
        REPORT["error"] = type(error).__name__ + ": " + str(error)
        write_report()
        return
    keep_alive.set_keep_python_script_alive(True)
    state = {"left": ticks, "handle": None}

    def tick(_delta):
        state["left"] -= 1
        if state["left"] > 0:
            return
        unreal.unregister_slate_post_tick_callback(state["handle"])
        run(opened)
        unreal.SystemLibrary.quit_editor()

    state["handle"] = unreal.register_slate_post_tick_callback(tick)


main()
