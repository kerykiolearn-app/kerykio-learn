import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TutorState } from '../../types';
import {
  fetchTutor3dModelBuffer,
  parsePreparedTutor3dScene,
} from '../../services/tutor3dModelLoader';
import { voiceService, type AudioBandLevels } from '../../services/voiceService';
import {
  computeLipSyncMorphTargets,
  coordinateLipSyncWithExpression,
  createLipSyncState,
} from '../../utils/tutor3dLipSync';
import {
  MajaCharacterController,
  type ArmPoseTargets,
  type LegPoseTargets,
  type MajaPresentationMode,
} from '../../utils/majaCharacterController';
import { useMotionPreferences } from '../../utils/motionPreferences';
import {
  TUTOR_3D_BONE_NAMES,
  TUTOR_3D_FULL_CAMERA,
  TUTOR_3D_FULL_MODEL_URL,
  TUTOR_3D_HEAD_CAMERA,
  TUTOR_3D_HEAD_MODEL_URL,
  TUTOR_3D_MODEL_URL,
  TUTOR_3D_MORPH_MESHES,
  TUTOR_3D_PORTRAIT_CAMERA,
} from '../../utils/tutor3dModelConfig';

interface TutorAvatar3DProps {
  state: TutorState;
  size?: 'sm' | 'md' | 'lg' | 'hero';
  framing?: 'body' | 'head';
  bodyVariant?: 1 | 2;
  speechText?: string;
  onFallbackTo2D?: (reason?: string) => void;
}

const getStageDimensions = (size: TutorAvatar3DProps['size']) => {
  switch (size) {
    case 'sm':
      return { maxWidth: 380, height: '260px' };
    case 'md':
      return { maxWidth: 680, height: 'min(68vh, 520px)' };
    case 'hero':
      return { maxWidth: 1080, height: 'min(74vh, 640px)' };
    case 'lg':
    default:
      return { maxWidth: 840, height: 'min(70vh, 560px)' };
  }
};

type MorphMeshTarget = {
  mesh: THREE.Mesh;
  dict: Record<string, number>;
  influences: number[];
};

const damp = (current: number, target: number, lambda: number, dt: number): number =>
  THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));

/**
 * Aligns a bone in world space so its vector toward `childBone` points along `targetWorldDir`,
 * regardless of arbitrary parent bind-pose rotations (eliminates T-pose cleanly).
 */
function aimBoneWorld(
  bone: THREE.Object3D | undefined,
  childBone: THREE.Object3D | undefined,
  targetWorldDir: THREE.Vector3
): THREE.Quaternion | null {
  if (!bone || !childBone || !bone.parent) return null;
  bone.updateMatrixWorld(true);
  const pBone = bone.getWorldPosition(new THREE.Vector3());
  const pChild = childBone.getWorldPosition(new THREE.Vector3());
  const currentDir = pChild.sub(pBone);
  if (currentDir.lengthSq() < 1e-6) return null;
  currentDir.normalize();

  const desiredDir = targetWorldDir.clone().normalize();
  const deltaWorld = new THREE.Quaternion().setFromUnitVectors(currentDir, desiredDir);
  const worldQuat = bone.getWorldQuaternion(new THREE.Quaternion());
  const parentWorldQuat = bone.parent.getWorldQuaternion(new THREE.Quaternion());

  const nextLocal = parentWorldQuat.invert().multiply(deltaWorld).multiply(worldQuat);
  bone.quaternion.copy(nextLocal);
  bone.updateMatrixWorld(true);
  return nextLocal.clone();
}

/**
 * Stage 4 — Wide, unclipped 3D Upper-Body Portrait (hips/waist upward, no circular/box clip)
 * with relaxed hanging arms, bent elbows under chest, speaking hand gestures,
 * natural head/neck/eye animation, and voiceService lip-sync.
 */
export const TutorAvatar3D: React.FC<TutorAvatar3DProps> = ({
  state,
  size = 'lg',
  framing = 'body',
  bodyVariant = 1,
  speechText,
  onFallbackTo2D,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onFallbackRef = useRef(onFallbackTo2D);
  const stateRef = useRef<TutorState>(state);
  const speechTextRef = useRef<string | undefined>(speechText);
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  const motionPrefsRef = useRef({ deletedMotion, reducedMotion });

  useEffect(() => {
    onFallbackRef.current = onFallbackTo2D;
  }, [onFallbackTo2D]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    speechTextRef.current = speechText;
  }, [speechText]);

  useEffect(() => {
    motionPrefsRef.current = { deletedMotion, reducedMotion };
  }, [deletedMotion, reducedMotion]);

  const isSpeakingRef = useRef<boolean>(false);
  const visemePhaseRef = useRef<number>(0);
  const audioVolumeRef = useRef<number>(0);
  const audioBandsRef = useRef<AudioBandLevels>({ rms: 0, low: 0, mid: 0, high: 0 });
  const spokenPhraseRef = useRef<string>('');
  const phraseUpdatedAtRef = useRef<number>(0);
  const playbackProgressRef = useRef<number | null>(null);

  const [loadPercent, setLoadPercent] = useState<number>(0);
  const [isReady, setIsReady] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const orbitRef = useRef({
    isDragging: false,
    activePointerId: null as number | null,
    lastX: 0,
    lastY: 0,
    targetYaw: 0,
    targetPitch: 0,
    currentYaw: 0,
    currentPitch: 0,
    isReturning: false,
    returnTimerId: null as ReturnType<typeof setTimeout> | null,
  });

  const stageDims = getStageDimensions(size);

  useEffect(() => {
    const unsubSpeaking = voiceService.subscribeSpeaking((speaking, phase) => {
      isSpeakingRef.current = speaking;
      visemePhaseRef.current = speaking ? phase : 0;
      if (!speaking) {
        playbackProgressRef.current = null;
      }
    });
    const unsubVolume = voiceService.subscribeAudioVolume((volume) => {
      audioVolumeRef.current = volume;
    });
    const unsubBands = voiceService.subscribeAudioBands((bands) => {
      audioBandsRef.current = bands;
    });
    const unsubPhrase = voiceService.subscribeSpokenPhrase((phrase) => {
      spokenPhraseRef.current = phrase;
      phraseUpdatedAtRef.current = performance.now();
      playbackProgressRef.current = null;
    });
    const unsubProgress = voiceService.subscribeSpeechProgress((info) => {
      if (info && typeof info.progress === 'number') {
        playbackProgressRef.current = info.progress;
      }
    });
    return () => {
      unsubSpeaking();
      unsubVolume();
      unsubBands();
      unsubPhrase();
      unsubProgress();
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let rafId: number | null = null;
    const abortController = new AbortController();

    let renderer: THREE.WebGLRenderer | null = null;
    let scene: THREE.Scene | null = null;
    let loadedRoot: THREE.Object3D | null = null;
    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envRenderTarget: THREE.WebGLRenderTarget | null = null;
    let roomEnv: RoomEnvironment | null = null;

    const disposeObjectTree = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) {
          mesh.geometry.dispose();
        }
        if (mesh.material) {
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of materials) {
            const anyMat = mat as unknown as Record<string, unknown>;
            for (const val of Object.values(anyMat)) {
              if (val && typeof val === 'object' && (val as THREE.Texture).isTexture) {
                (val as THREE.Texture).dispose();
              }
            }
            mat.dispose();
          }
        }
      });
    };

    const init = async () => {
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
        });
      } catch {
        if (!disposed) {
          onFallbackRef.current?.('WebGL niedostępny na tym urządzeniu — przełączono na tryb 2D.');
        }
        return;
      }

      if (disposed) {
        renderer.dispose();
        return;
      }

      const width = container.clientWidth || stageDims.maxWidth;
      const height = container.clientHeight || 480;

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NeutralToneMapping;
      renderer.toneMappingExposure = 1.0;

      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      container.appendChild(renderer.domElement);

      scene = new THREE.Scene();

      // Standard glTF RoomEnvironment IBL + symmetrical soft lighting so face, eyes & hair match model.glb faithfully
      pmremGenerator = new THREE.PMREMGenerator(renderer);
      roomEnv = new RoomEnvironment();
      envRenderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
      scene.environment = envRenderTarget.texture;
      scene.environmentIntensity = 0.85;

      const isFullBody = framing !== 'head' && bodyVariant === 2;
      const camConfig =
        framing === 'head'
          ? TUTOR_3D_HEAD_CAMERA
          : isFullBody
          ? TUTOR_3D_FULL_CAMERA
          : TUTOR_3D_PORTRAIT_CAMERA;
      const camera = new THREE.PerspectiveCamera(
        camConfig.fov,
        width / height,
        camConfig.near,
        camConfig.far
      );
      camera.position.set(camConfig.position[0], camConfig.position[1], camConfig.position[2]);
      camera.lookAt(camConfig.target[0], camConfig.target[1], camConfig.target[2]);

      const hemiLight = new THREE.HemisphereLight(0xffffff, 0x3b4252, 0.55);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xffffff, 0.65);
      keyLight.position.set(0.0, 1.85, 2.0);
      scene.add(keyLight);

      let lastW = width;
      let lastH = height;
      let isViewportCollapsed = width <= 0 || height <= 0;
      let syncRenderLoop: (() => void) | null = null;

      const resizeObserver =
        typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver((entries) => {
              if (!renderer || disposed) return;
              const entry = entries[0];
              if (!entry) return;
              const rawW = Math.round(entry.contentRect.width);
              const rawH = Math.round(entry.contentRect.height);
              const nextCollapsed = rawW <= 0 || rawH <= 0;
              const collapsedChanged = nextCollapsed !== isViewportCollapsed;
              isViewportCollapsed = nextCollapsed;
              if (!nextCollapsed && (rawW !== lastW || rawH !== lastH)) {
                lastW = rawW;
                lastH = rawH;
                camera.aspect = rawW / rawH;
                camera.updateProjectionMatrix();
                renderer.setSize(rawW, rawH);
              }
              if (collapsedChanged) {
                syncRenderLoop?.();
              }
            })
          : null;
      resizeObserver?.observe(container);

      let characterController: MajaCharacterController | null = null;
      let onVisibilityChange: (() => void) | null = null;
      let intersectionObserver: IntersectionObserver | null = null;

      try {
        const modelUrl =
          framing === 'head'
            ? TUTOR_3D_HEAD_MODEL_URL
            : isFullBody
            ? TUTOR_3D_FULL_MODEL_URL
            : TUTOR_3D_MODEL_URL;
        const buffer = await fetchTutor3dModelBuffer((p) => {
          if (!disposed) setLoadPercent(p.percent);
        }, abortController.signal, modelUrl);
        if (disposed) return;

        const gltf = await parsePreparedTutor3dScene(buffer, {
          preserveFullBody: isFullBody,
        });
        if (disposed) {
          disposeObjectTree(gltf.scene);
          return;
        }

        loadedRoot = gltf.scene;

        const bones: Record<string, THREE.Object3D> = {};
        const restQuats: Record<string, THREE.Quaternion> = {};
        const morphTargets: Record<string, MorphMeshTarget> = {};

        const boneSet = new Set<string>(Object.values(TUTOR_3D_BONE_NAMES));
        const morphSet = new Set<string>(Object.values(TUTOR_3D_MORPH_MESHES));

        loadedRoot.traverse((obj) => {
          if (boneSet.has(obj.name)) {
            bones[obj.name] = obj;
            restQuats[obj.name] = obj.quaternion.clone();
          }

          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            if (morphSet.has(obj.name) && mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
              morphTargets[obj.name] = {
                mesh,
                dict: mesh.morphTargetDictionary,
                influences: mesh.morphTargetInfluences,
              };
            }

            if (framing === 'head') {
              // Dedicated head-only bust mask for maya-tutor-head.glb: keep head, neck, collarbones & upper shoulders
              if ((obj.name === 'AvatarBody' || obj.name === 'outfit_top') && mesh.material) {
                const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                for (const m of mats) {
                  m.onBeforeCompile = (shader) => {
                    shader.vertexShader =
                      'varying vec3 vTutorHeadRestPos;\n' +
                      shader.vertexShader.replace(
                        '#include <begin_vertex>',
                        '#include <begin_vertex>\n  vTutorHeadRestPos = position;'
                      );
                    shader.fragmentShader =
                      'varying vec3 vTutorHeadRestPos;\n' +
                      shader.fragmentShader.replace(
                        '#include <clipping_planes_fragment>',
                        '#include <clipping_planes_fragment>\n  if (vTutorHeadRestPos.y < 1.32 || abs(vTutorHeadRestPos.x) > 0.23) discard;'
                      );
                  };
                  m.customProgramCacheKey = () => 'tutor-head-bust-mask-v1';
                  m.needsUpdate = true;
                }
              }
            } else if (!isFullBody) {
              // Non-destructive bind-pose waist mask on AvatarBody: in bind-pose (T-pose),
              // arms & hands are at y ≈ 1.42m while legs/pelvis are below y = 0.91m.
              // Discarding rest-pose y < 0.91 cleanly hides legs in all 3D rotations without ever clipping hands.
              if (obj.name === 'AvatarBody' && mesh.material) {
                const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                for (const m of mats) {
                  m.onBeforeCompile = (shader) => {
                    shader.vertexShader =
                      'varying float vTutorRestY;\n' +
                      shader.vertexShader.replace(
                        '#include <begin_vertex>',
                        '#include <begin_vertex>\n  vTutorRestY = position.y;'
                      );
                    shader.fragmentShader =
                      'varying float vTutorRestY;\n' +
                      shader.fragmentShader.replace(
                        '#include <clipping_planes_fragment>',
                        '#include <clipping_planes_fragment>\n  if (vTutorRestY < 0.91) discard;'
                      );
                  };
                  m.customProgramCacheKey = () => 'tutor-body-waist-mask-v1';
                  m.needsUpdate = true;
                }
              }
            }
          }
        });

        const pivotY = framing === 'head' ? 1.55 : isFullBody ? 0.88 : 1.35;
        const pivotGroup = new THREE.Group();
        pivotGroup.position.set(0, pivotY, 0);
        loadedRoot.position.set(0, -pivotY, 0);
        pivotGroup.add(loadedRoot);
        scene.add(pivotGroup);
        pivotGroup.updateMatrixWorld(true);

        // Calibrate anatomical finger curl axes from the T-pose bind skeleton before arm posing
        const fingerCurlAxes: Record<string, THREE.Vector3> = {};
        const calibrateFingerChain = (
          jointNames: readonly [string, string, string],
          sideSign: 1 | -1,
          isThumb: boolean
        ) => {
          const inwardPalm = new THREE.Vector3(-sideSign * 0.35, -0.94, 0).normalize();
          const defaultAxis = new THREE.Vector3(0, 0, -sideSign);
          for (let i = 0; i < jointNames.length; i++) {
            const name = jointNames[i];
            const bone = bones[name];
            if (!bone) continue;
            bone.updateMatrixWorld(true);
            let worldAxis = defaultAxis.clone();
            if (isThumb) {
              const nextBone = i + 1 < jointNames.length ? bones[jointNames[i + 1]] : undefined;
              const dir = nextBone
                ? nextBone
                    .getWorldPosition(new THREE.Vector3())
                    .sub(bone.getWorldPosition(new THREE.Vector3()))
                : new THREE.Vector3(sideSign * 0.7, -0.1, 0.7);
              if (dir.lengthSq() > 1e-6) {
                dir.normalize();
                const cross = new THREE.Vector3().crossVectors(dir, inwardPalm);
                if (cross.lengthSq() > 1e-6) {
                  worldAxis = cross.normalize();
                }
              }
            }
            const worldQuat = bone.getWorldQuaternion(new THREE.Quaternion());
            fingerCurlAxes[name] = worldAxis.applyQuaternion(worldQuat.invert()).normalize();
          }
        };

        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.leftThumb1, TUTOR_3D_BONE_NAMES.leftThumb2, TUTOR_3D_BONE_NAMES.leftThumb3],
          1,
          true
        );
        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.leftIndex1, TUTOR_3D_BONE_NAMES.leftIndex2, TUTOR_3D_BONE_NAMES.leftIndex3],
          1,
          false
        );
        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.leftMiddle1, TUTOR_3D_BONE_NAMES.leftMiddle2, TUTOR_3D_BONE_NAMES.leftMiddle3],
          1,
          false
        );
        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.leftRing1, TUTOR_3D_BONE_NAMES.leftRing2, TUTOR_3D_BONE_NAMES.leftRing3],
          1,
          false
        );
        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.leftPinky1, TUTOR_3D_BONE_NAMES.leftPinky2, TUTOR_3D_BONE_NAMES.leftPinky3],
          1,
          false
        );
        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.rightThumb1, TUTOR_3D_BONE_NAMES.rightThumb2, TUTOR_3D_BONE_NAMES.rightThumb3],
          -1,
          true
        );
        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.rightIndex1, TUTOR_3D_BONE_NAMES.rightIndex2, TUTOR_3D_BONE_NAMES.rightIndex3],
          -1,
          false
        );
        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.rightMiddle1, TUTOR_3D_BONE_NAMES.rightMiddle2, TUTOR_3D_BONE_NAMES.rightMiddle3],
          -1,
          false
        );
        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.rightRing1, TUTOR_3D_BONE_NAMES.rightRing2, TUTOR_3D_BONE_NAMES.rightRing3],
          -1,
          false
        );
        calibrateFingerChain(
          [TUTOR_3D_BONE_NAMES.rightPinky1, TUTOR_3D_BONE_NAMES.rightPinky2, TUTOR_3D_BONE_NAMES.rightPinky3],
          -1,
          false
        );

        // Compute exact world-space relaxed arm pose:
        // - Full-Body Variant 2: arms & forearms hang vertically along thighs (zero chest triangle)
        // - Portrait Variant 1 / Head: existing bent-elbow portrait rest pose unchanged
        if (isFullBody) {
          const leftArmHanging = aimBoneWorld(
            bones[TUTOR_3D_BONE_NAMES.leftArm],
            bones[TUTOR_3D_BONE_NAMES.leftForeArm],
            new THREE.Vector3(0.06, -0.99, 0.04)
          );
          if (leftArmHanging) restQuats[TUTOR_3D_BONE_NAMES.leftArm] = leftArmHanging;

          const rightArmHanging = aimBoneWorld(
            bones[TUTOR_3D_BONE_NAMES.rightArm],
            bones[TUTOR_3D_BONE_NAMES.rightForeArm],
            new THREE.Vector3(-0.06, -0.99, 0.04)
          );
          if (rightArmHanging) restQuats[TUTOR_3D_BONE_NAMES.rightArm] = rightArmHanging;

          const leftForeArmHanging = aimBoneWorld(
            bones[TUTOR_3D_BONE_NAMES.leftForeArm],
            bones[TUTOR_3D_BONE_NAMES.leftHand],
            new THREE.Vector3(0.01, -0.98, 0.14)
          );
          if (leftForeArmHanging) restQuats[TUTOR_3D_BONE_NAMES.leftForeArm] = leftForeArmHanging;

          const rightForeArmHanging = aimBoneWorld(
            bones[TUTOR_3D_BONE_NAMES.rightForeArm],
            bones[TUTOR_3D_BONE_NAMES.rightHand],
            new THREE.Vector3(-0.01, -0.98, 0.14)
          );
          if (rightForeArmHanging) restQuats[TUTOR_3D_BONE_NAMES.rightForeArm] = rightForeArmHanging;
        } else {
          const leftArmRelaxed = aimBoneWorld(
            bones[TUTOR_3D_BONE_NAMES.leftArm],
            bones[TUTOR_3D_BONE_NAMES.leftForeArm],
            new THREE.Vector3(0.14, -0.96, 0.14)
          );
          if (leftArmRelaxed) restQuats[TUTOR_3D_BONE_NAMES.leftArm] = leftArmRelaxed;

          const rightArmRelaxed = aimBoneWorld(
            bones[TUTOR_3D_BONE_NAMES.rightArm],
            bones[TUTOR_3D_BONE_NAMES.rightForeArm],
            new THREE.Vector3(-0.14, -0.96, 0.14)
          );
          if (rightArmRelaxed) restQuats[TUTOR_3D_BONE_NAMES.rightArm] = rightArmRelaxed;

          const leftForeArmRelaxed = aimBoneWorld(
            bones[TUTOR_3D_BONE_NAMES.leftForeArm],
            bones[TUTOR_3D_BONE_NAMES.leftHand],
            new THREE.Vector3(-0.18, -0.26, 0.95)
          );
          if (leftForeArmRelaxed) restQuats[TUTOR_3D_BONE_NAMES.leftForeArm] = leftForeArmRelaxed;

          const rightForeArmRelaxed = aimBoneWorld(
            bones[TUTOR_3D_BONE_NAMES.rightForeArm],
            bones[TUTOR_3D_BONE_NAMES.rightHand],
            new THREE.Vector3(0.18, -0.26, 0.95)
          );
          if (rightForeArmRelaxed) restQuats[TUTOR_3D_BONE_NAMES.rightForeArm] = rightForeArmRelaxed;
        }

        setIsReady(true);

        const morphEntries = Object.values(morphTargets);
        const setMorph = (name: string, targetValue: number, lambda: number, dt: number) => {
          const clamped = THREE.MathUtils.clamp(targetValue, 0, 1);
          for (let i = 0; i < morphEntries.length; i++) {
            const entry = morphEntries[i];
            const idx = entry.dict[name];
            if (idx !== undefined) {
              entry.influences[idx] = damp(entry.influences[idx] ?? 0, clamped, lambda, dt);
            }
          }
        };

        const tmpOffsetEuler = new THREE.Euler(0, 0, 0, 'XYZ');
        const tmpOffsetQuat = new THREE.Quaternion();
        const applyBoneOffset = (boneName: string, rx: number, ry: number, rz: number) => {
          const bone = bones[boneName];
          const rest = restQuats[boneName];
          if (!bone || !rest) return;
          tmpOffsetEuler.set(rx, ry, rz);
          tmpOffsetQuat.setFromEuler(tmpOffsetEuler);
          bone.quaternion.copy(rest).multiply(tmpOffsetQuat);
        };

        // Pre-allocated scratch math objects for zero-allocation per-frame character-space arm/finger rigging
        const tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
        const tmpDeltaChar = new THREE.Quaternion();
        const tmpPivotWorld = new THREE.Quaternion();
        const tmpParentWorld = new THREE.Quaternion();
        const tmpParentChar = new THREE.Quaternion();
        const tmpParentCharInv = new THREE.Quaternion();
        const tmpFingerQuat = new THREE.Quaternion();

        const applyCharacterBoneOffset = (
          boneName: string,
          rx: number,
          ry: number,
          rz: number,
          updateWorld = false
        ) => {
          const bone = bones[boneName];
          const rest = restQuats[boneName];
          if (!bone || !rest || !bone.parent) return;
          tmpEuler.set(rx, ry, rz, 'XYZ');
          tmpDeltaChar.setFromEuler(tmpEuler);
          (loadedRoot ?? pivotGroup).getWorldQuaternion(tmpPivotWorld);
          bone.parent.getWorldQuaternion(tmpParentWorld);
          tmpParentChar.copy(tmpPivotWorld).invert().multiply(tmpParentWorld);
          tmpParentCharInv.copy(tmpParentChar).invert();
          bone.quaternion
            .copy(tmpParentCharInv)
            .multiply(tmpDeltaChar)
            .multiply(tmpParentChar)
            .multiply(rest);
          if (updateWorld) {
            bone.updateMatrixWorld(true);
          }
        };

        const applyFingerChainCurl = (
          jointNames: readonly [string, string, string],
          curl: number,
          weights: readonly [number, number, number]
        ) => {
          for (let i = 0; i < 3; i++) {
            const name = jointNames[i];
            const bone = bones[name];
            const rest = restQuats[name];
            const axis = fingerCurlAxes[name];
            if (!bone || !rest || !axis) continue;
            tmpFingerQuat.setFromAxisAngle(axis, curl * weights[i]);
            bone.quaternion.copy(rest).multiply(tmpFingerQuat);
          }
        };

        const applyArmPose = (side: 'left' | 'right', arm: ArmPoseTargets, breathShoulder: number) => {
          const s: 1 | -1 = side === 'left' ? 1 : -1;
          const isLeft = side === 'left';

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftShoulder : TUTOR_3D_BONE_NAMES.rightShoulder,
            0,
            0,
            s * (breathShoulder + arm.shoulderLift),
            true
          );

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftArm : TUTOR_3D_BONE_NAMES.rightArm,
            -arm.armForward,
            s * arm.armForward * 0.12,
            s * arm.armOut,
            true
          );

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftForeArm : TUTOR_3D_BONE_NAMES.rightForeArm,
            -arm.foreArmBend,
            -s * (arm.foreArmBend * 0.14 + arm.foreArmInward),
            0,
            true
          );

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftForeArm1 : TUTOR_3D_BONE_NAMES.rightForeArm1,
            0,
            0,
            -s * arm.foreArmTwist * 0.4,
            true
          );

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftForeArm2 : TUTOR_3D_BONE_NAMES.rightForeArm2,
            0,
            0,
            -s * arm.foreArmTwist * 0.6,
            true
          );

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftHand : TUTOR_3D_BONE_NAMES.rightHand,
            -arm.wristPitch,
            s * arm.wristYaw,
            -s * arm.wristRoll,
            false
          );

          const thumbWeights: readonly [number, number, number] = [0.35, 0.55, 0.45];
          const fingerWeights: readonly [number, number, number] = [0.45, 0.85, 0.65];

          applyFingerChainCurl(
            isLeft
              ? [TUTOR_3D_BONE_NAMES.leftThumb1, TUTOR_3D_BONE_NAMES.leftThumb2, TUTOR_3D_BONE_NAMES.leftThumb3]
              : [TUTOR_3D_BONE_NAMES.rightThumb1, TUTOR_3D_BONE_NAMES.rightThumb2, TUTOR_3D_BONE_NAMES.rightThumb3],
            arm.fingers.thumb,
            thumbWeights
          );
          applyFingerChainCurl(
            isLeft
              ? [TUTOR_3D_BONE_NAMES.leftIndex1, TUTOR_3D_BONE_NAMES.leftIndex2, TUTOR_3D_BONE_NAMES.leftIndex3]
              : [TUTOR_3D_BONE_NAMES.rightIndex1, TUTOR_3D_BONE_NAMES.rightIndex2, TUTOR_3D_BONE_NAMES.rightIndex3],
            arm.fingers.index,
            fingerWeights
          );
          applyFingerChainCurl(
            isLeft
              ? [TUTOR_3D_BONE_NAMES.leftMiddle1, TUTOR_3D_BONE_NAMES.leftMiddle2, TUTOR_3D_BONE_NAMES.leftMiddle3]
              : [TUTOR_3D_BONE_NAMES.rightMiddle1, TUTOR_3D_BONE_NAMES.rightMiddle2, TUTOR_3D_BONE_NAMES.rightMiddle3],
            arm.fingers.middle,
            fingerWeights
          );
          applyFingerChainCurl(
            isLeft
              ? [TUTOR_3D_BONE_NAMES.leftRing1, TUTOR_3D_BONE_NAMES.leftRing2, TUTOR_3D_BONE_NAMES.leftRing3]
              : [TUTOR_3D_BONE_NAMES.rightRing1, TUTOR_3D_BONE_NAMES.rightRing2, TUTOR_3D_BONE_NAMES.rightRing3],
            arm.fingers.ring,
            fingerWeights
          );
          applyFingerChainCurl(
            isLeft
              ? [TUTOR_3D_BONE_NAMES.leftPinky1, TUTOR_3D_BONE_NAMES.leftPinky2, TUTOR_3D_BONE_NAMES.leftPinky3]
              : [TUTOR_3D_BONE_NAMES.rightPinky1, TUTOR_3D_BONE_NAMES.rightPinky2, TUTOR_3D_BONE_NAMES.rightPinky3],
            arm.fingers.pinky,
            fingerWeights
          );
        };

        const hipsRestPos = bones[TUTOR_3D_BONE_NAMES.hips]
          ? bones[TUTOR_3D_BONE_NAMES.hips].position.clone()
          : null;

        const applyLegPose = (side: 'left' | 'right', leg: LegPoseTargets) => {
          const s: 1 | -1 = side === 'left' ? 1 : -1;
          const isLeft = side === 'left';

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftUpLeg : TUTOR_3D_BONE_NAMES.rightUpLeg,
            leg.thighPitch,
            s * leg.thighYaw,
            s * leg.thighOut,
            true
          );

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftLeg : TUTOR_3D_BONE_NAMES.rightLeg,
            leg.kneeBend,
            0,
            0,
            true
          );

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftFoot : TUTOR_3D_BONE_NAMES.rightFoot,
            leg.anklePitch,
            0,
            s * leg.ankleRoll,
            true
          );

          applyCharacterBoneOffset(
            isLeft ? TUTOR_3D_BONE_NAMES.leftToeBase : TUTOR_3D_BONE_NAMES.rightToeBase,
            leg.toePitch,
            0,
            0,
            false
          );
        };

        const presentationMode: MajaPresentationMode =
          framing === 'head'
            ? 'headOnly'
            : isFullBody
            ? 'silhouette2'
            : 'silhouette1';
        characterController = new MajaCharacterController(presentationMode);
        let prevTime = performance.now();
        let isTabHidden = typeof document !== 'undefined' && document.hidden;
        let isOffscreen = false;

        const lipSyncState = createLipSyncState();

        const renderFrame = (now: number) => {
          if (disposed || !renderer || !scene || !characterController || isTabHidden || isOffscreen || isViewportCollapsed) {
            rafId = null;
            return;
          }

          const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
          prevTime = now;

          const currentState = stateRef.current;
          const { deletedMotion: isDeleted, reducedMotion: isReduced } = motionPrefsRef.current;
          const motionScale = isDeleted ? 0 : isReduced ? 0.2 : 1;

          const speakingActive = isSpeakingRef.current || currentState === 'speaking';
          const bands = audioBandsRef.current;
          const rawVol = speakingActive ? Math.max(audioVolumeRef.current, bands.rms) : 0;
          const activePhrase = spokenPhraseRef.current || speechTextRef.current || '';

          const lipFrame = computeLipSyncMorphTargets(
            {
              dt,
              nowMs: now,
              speakingActive,
              tutorState: currentState,
              rawVol,
              bands,
              spokenPhrase: activePhrase,
              phraseUpdatedAtMs: phraseUpdatedAtRef.current,
              playbackProgress: playbackProgressRef.current,
              smileBoost: 0,
            },
            lipSyncState
          );
          const hasAudibleSpeech = lipFrame.hasAudibleSpeech;

          const pose = characterController.update(dt, {
            tutorState: currentState,
            hasAudibleSpeech,
            audioEnergy: rawVol,
            speechText: activePhrase,
            isUserDragging: orbitRef.current.isDragging,
            isReturningFromDrag: orbitRef.current.isReturning,
            motionScale,
          });
          const fbPose = pose.fullBody ?? null;

          // =========================================================================
          // PRIORITY 1: Speech Lip-Sync (Multilingual Visemes + Full Closure) & Blinking
          // =========================================================================
          setMorph('eyeBlinkLeft', pose.blink, 42, dt);
          setMorph('eyeBlinkRight', pose.blink, 42, dt);
          const lidFollow = pose.eyeLidFollow;
          if (lidFollow) {
            setMorph('eyeLookUpLeft', lidFollow.lookUpLeft, 12, dt);
            setMorph('eyeLookUpRight', lidFollow.lookUpRight, 12, dt);
            setMorph('eyeLookDownLeft', lidFollow.lookDownLeft, 12, dt);
            setMorph('eyeLookDownRight', lidFollow.lookDownRight, 12, dt);
            setMorph('eyeLookInLeft', lidFollow.lookInLeft, 12, dt);
            setMorph('eyeLookOutLeft', lidFollow.lookOutLeft, 12, dt);
            setMorph('eyeLookInRight', lidFollow.lookInRight, 12, dt);
            setMorph('eyeLookOutRight', lidFollow.lookOutRight, 12, dt);
          }

          const mt = lipFrame.targets;
          const jawLambda = mt.jawOpen < (lipSyncState.smoothJaw + 0.01) ? 20 : 16;
          setMorph('jawOpen', mt.jawOpen, jawLambda, dt);
          setMorph('mouthClose', mt.mouthClose, 18, dt);
          setMorph('mouthFunnel', mt.mouthFunnel, 16, dt);
          setMorph('mouthPucker', mt.mouthPucker, 16, dt);
          setMorph('mouthStretchLeft', mt.mouthStretch, 16, dt);
          setMorph('mouthStretchRight', mt.mouthStretch, 16, dt);
          setMorph('mouthPressLeft', mt.mouthPress, 18, dt);
          setMorph('mouthPressRight', mt.mouthPress, 18, dt);
          setMorph('mouthRollLower', mt.mouthRollLower, 16, dt);
          setMorph('mouthRollUpper', mt.mouthRollUpper, 16, dt);
          setMorph('mouthShrugLower', mt.mouthShrugLower, 16, dt);
          setMorph('mouthLowerDownLeft', mt.mouthLowerDown, mt.mouthLowerDown === 0 ? 22 : 16, dt);
          setMorph('mouthLowerDownRight', mt.mouthLowerDown, mt.mouthLowerDown === 0 ? 22 : 16, dt);
          setMorph('mouthUpperUpLeft', mt.mouthUpperUp, mt.mouthUpperUp === 0 ? 22 : 16, dt);
          setMorph('mouthUpperUpRight', mt.mouthUpperUp, mt.mouthUpperUp === 0 ? 22 : 16, dt);

          const expr = pose.expression;
          const coordinated = coordinateLipSyncWithExpression(lipFrame, expr, pose.emotion, rawVol);
          setMorph('mouthSmileLeft', coordinated.mouthSmile, 8, dt);
          setMorph('mouthSmileRight', coordinated.mouthSmile, 8, dt);
          setMorph('mouthDimpleLeft', coordinated.mouthDimple, 7, dt);
          setMorph('mouthDimpleRight', coordinated.mouthDimple, 7, dt);
          setMorph('mouthFrownLeft', coordinated.mouthFrown, 7, dt);
          setMorph('mouthFrownRight', coordinated.mouthFrown, 7, dt);

          setMorph('browInnerUp', coordinated.browInnerUp, 6, dt);
          setMorph('browOuterUpLeft', pose.browOuterUpLeft ?? expr.browOuterUp, 6, dt);
          setMorph('browOuterUpRight', pose.browOuterUpRight ?? expr.browOuterUp, 6, dt);
          setMorph('browDownLeft', expr.browDown, 6, dt);
          setMorph('browDownRight', expr.browDown, 6, dt);
          setMorph('eyeSquintLeft', expr.eyeSquint, 8, dt);
          setMorph('eyeSquintRight', expr.eyeSquint, 8, dt);
          setMorph('eyeWideLeft', expr.eyeWide, 8, dt);
          setMorph('eyeWideRight', expr.eyeWide, 8, dt);
          setMorph('cheekSquintLeft', coordinated.cheekSquint, 8, dt);
          setMorph('cheekSquintRight', coordinated.cheekSquint, 8, dt);
          setMorph('noseSneerLeft', expr.noseSneer, 7, dt);
          setMorph('noseSneerRight', expr.noseSneer, 7, dt);

          // =========================================================================
          // PRIORITY 3 & 4: Full-Body Locomotion, Pelvis, Spine, Head, Eyes & Limbs
          // =========================================================================
          if (fbPose && loadedRoot) {
            loadedRoot.position.set(fbPose.stageX, -pivotY, fbPose.stageZ);
            loadedRoot.rotation.y = fbPose.bodyYaw;
            loadedRoot.updateMatrixWorld(true);

            const hipsBone = bones[TUTOR_3D_BONE_NAMES.hips];
            if (hipsBone && hipsRestPos) {
              hipsBone.position.set(
                hipsRestPos.x + fbPose.hipX,
                hipsRestPos.y + fbPose.hipY,
                hipsRestPos.z + fbPose.hipZ
              );
            }
            applyBoneOffset(
              TUTOR_3D_BONE_NAMES.hips,
              fbPose.hipPitch,
              fbPose.hipYaw,
              fbPose.hipRoll
            );
            bones[TUTOR_3D_BONE_NAMES.hips]?.updateMatrixWorld(true);
          }

          applyBoneOffset(TUTOR_3D_BONE_NAMES.spine1, pose.spinePitch * 0.5, pose.spineYaw * 0.6, pose.spineRoll * 0.5);
          applyBoneOffset(TUTOR_3D_BONE_NAMES.spine2, pose.spinePitch, pose.spineYaw, pose.spineRoll);

          applyBoneOffset(TUTOR_3D_BONE_NAMES.neck, pose.headPitch * 0.28, pose.headYaw * 0.32, pose.headRoll * 0.28);
          applyBoneOffset(TUTOR_3D_BONE_NAMES.neck1, pose.headPitch * 0.2, pose.headYaw * 0.22, pose.headRoll * 0.2);
          applyBoneOffset(TUTOR_3D_BONE_NAMES.neck2, pose.headPitch * 0.12, pose.headYaw * 0.14, pose.headRoll * 0.12);
          applyBoneOffset(TUTOR_3D_BONE_NAMES.head, pose.headPitch * 0.55, pose.headYaw * 0.52, pose.headRoll * 0.52);

          applyBoneOffset(TUTOR_3D_BONE_NAMES.leftEye, pose.leftEyePitch, pose.leftEyeYaw, 0);
          applyBoneOffset(TUTOR_3D_BONE_NAMES.rightEye, pose.rightEyePitch, pose.rightEyeYaw, 0);

          // =========================================================================
          // PRIORITY 2: Anatomically Coherent Arms, Forearm Twist, Wrists & Fingers (+ Legs in Full Body)
          // =========================================================================
          if (pose.leftArm) {
            applyArmPose('left', pose.leftArm, pose.breathShoulder);
          }
          if (pose.rightArm) {
            applyArmPose('right', pose.rightArm, pose.breathShoulder);
          }
          if (fbPose) {
            applyLegPose('left', fbPose.leftLeg);
            applyLegPose('right', fbPose.rightLeg);
          }

          // 5. Interactive 3D Orbit Rotation around upper-body/head pivot + 3s automatic return
          const orbit = orbitRef.current;
          if (orbit.isReturning && !orbit.isDragging) {
            if (isDeleted) {
              orbit.targetYaw = 0;
              orbit.targetPitch = 0;
              orbit.isReturning = false;
            } else {
              orbit.targetYaw = damp(orbit.targetYaw, 0, 3.2, dt);
              orbit.targetPitch = damp(orbit.targetPitch, 0, 3.2, dt);
              if (Math.abs(orbit.targetYaw) < 0.002 && Math.abs(orbit.targetPitch) < 0.002) {
                orbit.targetYaw = 0;
                orbit.targetPitch = 0;
                orbit.isReturning = false;
              }
            }
          }
          if (isDeleted) {
            orbit.currentYaw = orbit.targetYaw;
            orbit.currentPitch = orbit.targetPitch;
          } else {
            orbit.currentYaw = damp(orbit.currentYaw, orbit.targetYaw, 14, dt);
            orbit.currentPitch = damp(orbit.currentPitch, orbit.targetPitch, 14, dt);
          }
          pivotGroup.rotation.set(orbit.currentPitch, orbit.currentYaw, 0);

          renderer.render(scene, camera);
          if (!disposed && !isTabHidden && !isOffscreen && !isViewportCollapsed) {
            rafId = requestAnimationFrame(renderFrame);
          } else {
            rafId = null;
          }
        };

        syncRenderLoop = () => {
          const shouldPause = disposed || isTabHidden || isOffscreen || isViewportCollapsed;
          if (shouldPause) {
            characterController?.pause();
            if (rafId !== null) {
              cancelAnimationFrame(rafId);
              rafId = null;
            }
          } else {
            prevTime = performance.now();
            characterController?.resume();
            if (rafId === null) {
              rafId = requestAnimationFrame(renderFrame);
            }
          }
        };

        onVisibilityChange = () => {
          isTabHidden = typeof document !== 'undefined' && document.hidden;
          syncRenderLoop?.();
        };
        document.addEventListener('visibilitychange', onVisibilityChange);

        if (typeof IntersectionObserver !== 'undefined') {
          intersectionObserver = new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (!entry) return;
              isOffscreen = !entry.isIntersecting && entry.intersectionRatio <= 0.01;
              syncRenderLoop?.();
            },
            { threshold: [0, 0.02] }
          );
          intersectionObserver.observe(container);
        }

        syncRenderLoop();
      } catch (err: any) {
        if (!disposed && err?.name !== 'AbortError') {
          onFallbackRef.current?.(
            err?.message || 'Błąd ładowania modelu 3D — przełączono na tryb 2D.'
          );
        }
      }

      return () => {
        if (onVisibilityChange) {
          document.removeEventListener('visibilitychange', onVisibilityChange);
        }
        intersectionObserver?.disconnect();
        characterController?.dispose();
        resizeObserver?.disconnect();
      };
    };

    let cleanupObserver: (() => void) | undefined;
    init().then((fn) => {
      if (disposed) {
        fn?.();
      } else {
        cleanupObserver = fn;
      }
    });

    return () => {
      disposed = true;
      abortController.abort();
      cleanupObserver?.();
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (loadedRoot) {
        disposeObjectTree(loadedRoot);
      }
      envRenderTarget?.dispose();
      roomEnv?.dispose();
      pmremGenerator?.dispose();
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      }
    };
  }, [size, stageDims.maxWidth, framing, bodyVariant]);

  // Interactive mouse click-and-drag & touch 3D rotation with 3s auto-return
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const YAW_LIMIT = 0.85;
    const PITCH_LIMIT = 0.28;
    const RETURN_DELAY_MS = 3000;
    const orbit = orbitRef.current;

    const clearReturnTimer = () => {
      if (orbit.returnTimerId !== null) {
        clearTimeout(orbit.returnTimerId);
        orbit.returnTimerId = null;
      }
    };

    const scheduleAutoReturn = () => {
      clearReturnTimer();
      orbit.returnTimerId = setTimeout(() => {
        orbit.returnTimerId = null;
        if (!orbit.isDragging) {
          orbit.isReturning = true;
        }
      }, RETURN_DELAY_MS);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      clearReturnTimer();
      orbit.isReturning = false;
      orbit.isDragging = true;
      orbit.activePointerId = e.pointerId;
      orbit.lastX = e.clientX;
      orbit.lastY = e.clientY;
      setIsDragging(true);

      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!orbit.isDragging || orbit.activePointerId !== e.pointerId) return;
      e.preventDefault();
      const dx = e.clientX - orbit.lastX;
      const dy = e.clientY - orbit.lastY;
      orbit.lastX = e.clientX;
      orbit.lastY = e.clientY;

      orbit.targetYaw = THREE.MathUtils.clamp(orbit.targetYaw + dx * 0.0085, -YAW_LIMIT, YAW_LIMIT);
      orbit.targetPitch = THREE.MathUtils.clamp(orbit.targetPitch + dy * 0.0055, -PITCH_LIMIT, PITCH_LIMIT);
    };

    const finishDrag = (e: PointerEvent) => {
      if (!orbit.isDragging || orbit.activePointerId !== e.pointerId) return;
      orbit.isDragging = false;
      orbit.activePointerId = null;
      setIsDragging(false);

      try {
        if (container.hasPointerCapture(e.pointerId)) {
          container.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      scheduleAutoReturn();
    };

    container.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);

    return () => {
      clearReturnTimer();
      orbit.isDragging = false;
      orbit.activePointerId = null;
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, []);

  return (
    <div
      style={{ maxWidth: stageDims.maxWidth, height: stageDims.height }}
      className={`relative w-full mx-auto select-none touch-none bg-transparent overflow-visible ${
        isReady ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''
      }`}
      role="img"
      aria-label="Interaktywny awatar 3D Tutora Maya — przeciągnij, aby obrócić"
    >
      <div ref={containerRef} className="w-full h-full touch-none select-none" />

      {!isReady && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-200 pointer-events-none">
          <div className="w-8 h-8 rounded-full border-2 border-indigo-400/30 border-t-indigo-400 animate-spin" />
          <span className="text-[11px] font-semibold tracking-wide text-indigo-200">
            Ładowanie 3D{loadPercent > 0 ? ` ${loadPercent}%` : '…'}
          </span>
        </div>
      )}
    </div>
  );
};
