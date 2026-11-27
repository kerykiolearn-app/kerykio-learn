/**
 * Stage 1 — 3D Model Preparation Config for Maya Tutor AI
 * Source asset: /models/maya-tutor.glb (glTF 2.0, 73 joints, 51 ARKit morph targets)
 */

export const TUTOR_3D_MODEL_URL = '/models/maya-tutor.glb';
export const TUTOR_3D_HEAD_MODEL_URL = '/models/maya-tutor.glb';
export const TUTOR_3D_FULL_MODEL_URL = '/models/maya-tutor.glb';
export const TUTOR_3D_CACHE_NAME = 'kerykio-3d-models-v1';

/**
 * Non-destructive upper-body portrait camera framing (full hanging hands/fingers up to head: y ≈ 0.69m .. 1.75m).
 * 29° FOV at 2.04m frames head, neck, shoulders, upper torso, and full hanging arms/fingers with zero bottom clipping.
 */
export const TUTOR_3D_PORTRAIT_CAMERA = {
  fov: 29,
  near: 0.1,
  far: 20,
  position: [0, 1.24, 2.04] as const,
  target: [0, 1.22, 0] as const,
};

/**
 * Full-body standing camera framing for Body Variant 2 (entire figure from shoes at y=0 to head at y≈1.75m).
 */
export const TUTOR_3D_FULL_CAMERA = {
  fov: 33,
  near: 0.1,
  far: 20,
  position: [0, 0.90, 3.60] as const,
  target: [0, 0.88, 0] as const,
};

/**
 * Head-and-neck bust camera framing for the dedicated head-only 3D mode (head, neck, slight collarbone/decollete).
 */
export const TUTOR_3D_HEAD_CAMERA = {
  fov: 25,
  near: 0.1,
  far: 20,
  position: [0, 1.56, 0.98] as const,
  target: [0, 1.55, 0] as const,
};

/**
 * Lower-body meshes hidden at runtime so GPU does not shade off-screen geometry.
 * The original GLB file remains completely unmodified.
 */
export const TUTOR_3D_HIDDEN_MESH_NAMES = ['outfit_bottom', 'outfit_shoes'] as const;

export const TUTOR_3D_BONE_NAMES = {
  root: 'AvatarRoot',
  hips: 'Hips',
  leftUpLeg: 'LeftUpLeg',
  rightUpLeg: 'RightUpLeg',
  spine: 'Spine',
  spine1: 'Spine1',
  spine2: 'Spine2',
  neck: 'Neck',
  neck1: 'Neck1',
  neck2: 'Neck2',
  head: 'Head',
  leftEye: 'LeftEye',
  rightEye: 'RightEye',
  leftShoulder: 'LeftShoulder',
  leftArm: 'LeftArm',
  leftForeArm: 'LeftForeArm',
  leftForeArm1: 'LeftForeArm1',
  leftForeArm2: 'LeftForeArm2',
  leftHand: 'LeftHand',
  leftThumb1: 'LeftHandThumb1',
  leftThumb2: 'LeftHandThumb2',
  leftThumb3: 'LeftHandThumb3',
  leftIndex1: 'LeftHandIndex1',
  leftIndex2: 'LeftHandIndex2',
  leftIndex3: 'LeftHandIndex3',
  leftMiddle1: 'LeftHandMiddle1',
  leftMiddle2: 'LeftHandMiddle2',
  leftMiddle3: 'LeftHandMiddle3',
  leftRing1: 'LeftHandRing1',
  leftRing2: 'LeftHandRing2',
  leftRing3: 'LeftHandRing3',
  leftPinky1: 'LeftHandPinky1',
  leftPinky2: 'LeftHandPinky2',
  leftPinky3: 'LeftHandPinky3',
  rightShoulder: 'RightShoulder',
  rightArm: 'RightArm',
  rightForeArm: 'RightForeArm',
  rightForeArm1: 'RightForeArm1',
  rightForeArm2: 'RightForeArm2',
  rightHand: 'RightHand',
  rightThumb1: 'RightHandThumb1',
  rightThumb2: 'RightHandThumb2',
  rightThumb3: 'RightHandThumb3',
  rightIndex1: 'RightHandIndex1',
  rightIndex2: 'RightHandIndex2',
  rightIndex3: 'RightHandIndex3',
  rightMiddle1: 'RightHandMiddle1',
  rightMiddle2: 'RightHandMiddle2',
  rightMiddle3: 'RightHandMiddle3',
  rightRing1: 'RightHandRing1',
  rightRing2: 'RightHandRing2',
  rightRing3: 'RightHandRing3',
  rightPinky1: 'RightHandPinky1',
  rightPinky2: 'RightHandPinky2',
  rightPinky3: 'RightHandPinky3',
  leftLeg: 'LeftLeg',
  leftFoot: 'LeftFoot',
  leftToeBase: 'LeftToeBase',
  rightLeg: 'RightLeg',
  rightFoot: 'RightFoot',
  rightToeBase: 'RightToeBase',
} as const;

export const TUTOR_3D_MORPH_MESHES = {
  head: 'AvatarHead',
  eyelashes: 'AvatarEyelashes',
  teethLower: 'AvatarTeethLower',
} as const;
