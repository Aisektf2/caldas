import { normalizeAngle } from './physics';
import type { CameraPreset } from './types';

export interface ChaseCameraState {
  yaw: number;
  dist: number;
  height: number;
  lookAhead: number;
  lookY: number;
  fov: number;
  smoothTargetY: number;
  lateralOffset: number;
  initialized: boolean;
}

export interface ChaseCameraInput {
  targetX: number;
  targetY: number;
  targetZ: number;
  heading: number;
  speed: number;
  lateralSpeed: number;
  inVehicle: boolean;
  isMoto: boolean;
  preset: CameraPreset;
  userOrbitOffset: number;
  cameraPitch: number;
  draggingLook: boolean;
  trauma: number;
  timeSec: number;
  dt: number;
  groundHeightFn: (x: number, z: number) => number;
}

export interface ChaseCameraOutput {
  camX: number;
  camY: number;
  camZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  fov: number;
  effectiveYaw: number;
  nextUserOrbitOffset: number;
}

function expDamp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function createChaseCameraState(initialYaw: number): ChaseCameraState {
  return {
    yaw: initialYaw,
    dist: 5.8,
    height: 2.55,
    lookAhead: 2.2,
    lookY: 1.55,
    fov: 56,
    smoothTargetY: 0,
    lateralOffset: 0,
    initialized: false,
  };
}

/**
 * Target-anchored polar chase camera:
 * Locks X/Z directly to the rendered vehicle/player position while smoothly damping
 * relative yaw, distance pullback, height, lateral slip, and FOV.
 * This completely eliminates velocity-dependent lag and backward snap pulses at high speeds
 * even when frame delta (dt) varies across frames.
 */
export function stepChaseCamera(
  state: ChaseCameraState,
  input: ChaseCameraInput
): ChaseCameraOutput {
  const {
    targetX,
    targetY,
    targetZ,
    heading,
    speed,
    lateralSpeed,
    inVehicle,
    isMoto,
    preset,
    cameraPitch,
    draggingLook,
    trauma,
    timeSec,
    dt,
    groundHeightFn,
  } = input;

  let nextUserOrbitOffset = input.userOrbitOffset;

  if (!state.initialized) {
    state.yaw = heading;
    state.smoothTargetY = targetY;
    state.initialized = true;
  }

  // Smooth heading follow in angular space (never world-space XZ lag)
  if (inVehicle) {
    const driftSlipYaw = Math.max(-0.18, Math.min(0.18, lateralSpeed * 0.012));
    const headingDiff = normalizeAngle(heading - driftSlipYaw - state.yaw);
    state.yaw = normalizeAngle(state.yaw + headingDiff * (1 - Math.exp(-7.5 * dt)));
    if (!draggingLook && speed > 1.8) {
      nextUserOrbitOffset *= Math.exp(-3.0 * dt);
    }
  } else if (!draggingLook && speed > 1.2) {
    const headingDiff = normalizeAngle(heading - state.yaw);
    state.yaw = normalizeAngle(state.yaw + headingDiff * (1 - Math.exp(-2.2 * dt)));
  }

  const speedNorm = Math.min(1, Math.max(0, speed / 38));
  let desiredDist = inVehicle
    ? (isMoto ? 5.6 : 7.5) + speedNorm * (isMoto ? 1.8 : 2.3)
    : 5.5;
  let desiredH = inVehicle ? (isMoto ? 2.45 : 3.05) : 2.45;
  let desiredLookAhead = inVehicle ? 6.2 + speedNorm * 2.8 : 2.3;
  let desiredLookY = inVehicle ? (isMoto ? 1.25 : 1.38) : 1.48;
  let desiredFov = inVehicle ? 58 + speedNorm * 16 : 56;

  if (preset === 'far') {
    desiredDist = inVehicle ? (isMoto ? 9.8 : 12.6) + speedNorm * 2.8 : 9.2;
    desiredH = inVehicle ? 5.1 : 4.1;
    desiredLookAhead = inVehicle ? 8.2 : 3.2;
  } else if (preset === 'hood') {
    desiredDist = inVehicle ? (isMoto ? -0.1 : -0.35) : 2.5;
    desiredH = inVehicle ? (isMoto ? 1.48 : 1.62) : 1.9;
    desiredLookAhead = inVehicle ? 14.0 : 5.0;
    desiredLookY = inVehicle ? 1.32 : 1.6;
    desiredFov = inVehicle ? 64 + speedNorm * 14 : 58;
  }

  // Smooth ONLY scalar polar parameters so distance from vehicle is silky-smooth & monotonic
  state.dist = expDamp(state.dist, desiredDist, 6.5, dt);
  state.height = expDamp(state.height, desiredH, 7.5, dt);
  state.lookAhead = expDamp(state.lookAhead, desiredLookAhead, 7.0, dt);
  state.lookY = expDamp(state.lookY, desiredLookY, 8.0, dt);
  state.fov = expDamp(state.fov, desiredFov, 6.0, dt);

  // Smooth vertical terrain height gently without letting it drift > 0.75m from true ground
  state.smoothTargetY = expDamp(state.smoothTargetY, targetY, 14.0, dt);
  if (Math.abs(state.smoothTargetY - targetY) > 0.75) {
    state.smoothTargetY = targetY + Math.sign(state.smoothTargetY - targetY) * 0.75;
  }

  // Subtle lateral drift camera offset (purely local, never pulls backward)
  const desiredLat = inVehicle && preset !== 'hood'
    ? Math.max(-0.85, Math.min(0.85, lateralSpeed * 0.08))
    : 0;
  state.lateralOffset = expDamp(state.lateralOffset, desiredLat, 6.5, dt);

  const effectiveYaw = normalizeAngle(state.yaw + nextUserOrbitOffset);
  const fwdX = Math.cos(effectiveYaw);
  const fwdZ = Math.sin(effectiveYaw);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const pitchExtraY = Math.sin(cameraPitch - 0.24) * Math.max(0, state.dist) * 0.85;

  // Deterministic high-frequency shake from trauma only (zero jitter when trauma === 0)
  const shakeMag = trauma > 0.001 ? trauma * trauma * 0.45 : 0;
  const shakeX = shakeMag > 0 ? Math.sin(timeSec * 47.3) * shakeMag : 0;
  const shakeY = shakeMag > 0 ? Math.cos(timeSec * 53.1) * shakeMag * 0.75 : 0;
  const shakeZ = shakeMag > 0 ? Math.sin(timeSec * 41.7 + 1.4) * shakeMag : 0;

  const camX = targetX - fwdX * state.dist + rightX * state.lateralOffset + shakeX;
  const camZ = targetZ - fwdZ * state.dist + rightZ * state.lateralOffset + shakeZ;
  const groundUnderCam = groundHeightFn(camX, camZ);
  const camY = Math.max(
    groundUnderCam + 0.95,
    state.smoothTargetY + state.height + pitchExtraY + shakeY
  );

  const lookX = targetX + fwdX * state.lookAhead;
  const lookY = state.smoothTargetY + state.lookY;
  const lookZ = targetZ + fwdZ * state.lookAhead;

  return {
    camX,
    camY,
    camZ,
    lookX,
    lookY,
    lookZ,
    fov: state.fov,
    effectiveYaw,
    nextUserOrbitOffset,
  };
}
