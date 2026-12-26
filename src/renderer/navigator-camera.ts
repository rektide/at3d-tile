import {
  NavigatorCameraMotion,
  type NavigatorCameraCommand,
  type NavigatorCameraPose,
} from "@use-gpu/at3d";
import { LoopContext } from "@use-gpu/frame";
import { OrbitControls } from "@use-gpu/interact";
import {
  keyed,
  use,
  useContext,
  useFiber,
  useMemo,
  useResource,
  useVersion,
  type LC,
  type LiveElement,
} from "@use-gpu/live";
import { OrbitCamera } from "@use-gpu/workbench";
import type { vec3 } from "gl-matrix";

const SCENE_HOME: NavigatorCameraPose = {
  radius: 6.2,
  bearing: 0.38,
  pitch: 0.34,
  roll: 0,
  target: [0, 0.65, 0],
};
const MODEL_HOME: NavigatorCameraPose = {
  radius: 4.2,
  bearing: 0.38,
  pitch: 0.22,
  roll: 0,
  target: [0, 0.05, 0],
};

export type NavigatorPoseDetail = NavigatorCameraPose & { readonly moving: boolean };

/** Drive only the camera fiber in AutoCanvas's existing frame loop. */
export const CameraRig: LC<{
  readonly canvas: HTMLCanvasElement;
  readonly payloadId: string;
  readonly isScene: boolean;
  readonly children?: LiveElement;
}> = ({ canvas, payloadId, isScene, children }) => {
  const fiber = useFiber();
  const request = useContext(LoopContext);
  const state = useResource(
    (dispose) => {
      const root = canvas.getRootNode();
      const host = root instanceof ShadowRoot ? root.host : canvas;
      const motion = new NavigatorCameraMotion(isScene ? SCENE_HOME : MODEL_HOME);
      const state = {
        host,
        motion,
        mouse: { ...motion.pose } as NavigatorCameraPose | null,
        notify: false,
      };

      const command = (event: Event) => {
        const detail = (event as CustomEvent<NavigatorCameraCommand>).detail;
        if (!Array.isArray(detail?.axes) || detail.axes.length !== 6) return;
        if (!motion.command(detail, performance.now())) return;
        state.mouse = motion.moving ? null : { ...motion.pose };
        state.notify = true;
        request(fiber);
      };
      host.addEventListener("navigator-camera", command);
      dispose(() => host.removeEventListener("navigator-camera", command));
      return state;
    },
    [canvas, payloadId, isScene, request, fiber],
  );

  const { motion, mouse } = state;
  const pose = motion.advance(performance.now());
  if (motion.moving) request(fiber);

  // Re-seed just the pointer controls on release/reset. The camera, pass and
  // scene stay mounted, and dragging resumes from the last six-axis pose.
  const version = useVersion(mouse);
  const controls = useMemo(() => {
    if (!mouse) return null;
    let initial = true;
    return keyed(OrbitControls, `mouse:${version}`, {
      ...mouse,
      render: (radius: number, bearing: number, pitch: number, target: vec3) => {
        if (!initial && state.mouse === mouse) {
          motion.pose = {
            radius,
            bearing,
            pitch,
            roll: mouse.roll,
            target: [target[0], target[1], target[2]],
          };
          request(fiber);
        }
        initial = false;
        return null;
      },
    });
  }, [state, mouse, version]);

  if (state.notify) {
    state.notify = motion.moving;
    const detail: NavigatorPoseDetail = {
      ...pose,
      target: [...pose.target],
      moving: motion.moving,
    };
    state.host.dispatchEvent(new CustomEvent("navigator-pose", { detail }));
  }
  return [use(OrbitCamera, { ...pose, children }), controls];
};
