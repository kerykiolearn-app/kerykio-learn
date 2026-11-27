import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  TUTOR_3D_CACHE_NAME,
  TUTOR_3D_HIDDEN_MESH_NAMES,
  TUTOR_3D_MODEL_URL,
} from '../utils/tutor3dModelConfig';

export interface ModelLoadProgress {
  loaded: number;
  total: number;
  percent: number;
  fromCache: boolean;
}

const inMemoryGlbBuffers = new Map<string, ArrayBuffer>();
const inflightBufferPromises = new Map<string, Promise<ArrayBuffer>>();
const inflightProgressListeners = new Map<string, Set<(progress: ModelLoadProgress) => void>>();

/**
 * Checks whether the 3D model is already cached in memory so switching 2D <-> 3D is instant.
 */
export function isTutor3dModelBuffered(modelUrl: string = TUTOR_3D_MODEL_URL): boolean {
  return inMemoryGlbBuffers.has(modelUrl);
}

function awaitWithSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
  onCleanup?: () => void
): Promise<T> {
  if (!signal) {
    return promise.finally(() => onCleanup?.());
  }
  if (signal.aborted) {
    onCleanup?.();
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      onCleanup?.();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        onCleanup?.();
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        onCleanup?.();
        reject(err);
      }
    );
  });
}

/**
 * Fetches a 3D GLB model ONLY on demand (never on app startup / 2D mode).
 * Uses Cache Storage when available and streams download progress for the buffering UI.
 */
export async function fetchTutor3dModelBuffer(
  onProgress?: (progress: ModelLoadProgress) => void,
  signal?: AbortSignal,
  modelUrl: string = TUTOR_3D_MODEL_URL
): Promise<ArrayBuffer> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const existing = inMemoryGlbBuffers.get(modelUrl);
  if (existing) {
    onProgress?.({
      loaded: existing.byteLength,
      total: existing.byteLength,
      percent: 100,
      fromCache: true,
    });
    return existing;
  }

  let listeners = inflightProgressListeners.get(modelUrl);
  if (!listeners) {
    listeners = new Set();
    inflightProgressListeners.set(modelUrl, listeners);
  }
  if (onProgress) {
    listeners.add(onProgress);
  }
  const cleanupListener = () => {
    if (onProgress) {
      listeners?.delete(onProgress);
    }
  };

  const emitProgress = (progress: ModelLoadProgress) => {
    listeners?.forEach((cb) => cb(progress));
  };

  let promise = inflightBufferPromises.get(modelUrl);
  if (!promise) {
    promise = (async () => {
      try {
        // 1. Check Cache API first so returning 3D users don't re-download 19 MB
        if (typeof caches !== 'undefined') {
          try {
            const cache = await caches.open(TUTOR_3D_CACHE_NAME);
            const cachedResponse = await cache.match(modelUrl);
            if (cachedResponse) {
              const buf = await cachedResponse.arrayBuffer();
              inMemoryGlbBuffers.set(modelUrl, buf);
              emitProgress({
                loaded: buf.byteLength,
                total: buf.byteLength,
                percent: 100,
                fromCache: true,
              });
              return buf;
            }
          } catch {
            // Cache Storage may be unavailable in restricted contexts; fall back to network fetch
          }
        }

        // 2. Network fetch with streaming progress (not tied to a single StrictMode mount's AbortSignal)
        const response = await fetch(modelUrl);
        if (!response.ok) {
          throw new Error(`Nie udało się pobrać modelu 3D (HTTP ${response.status})`);
        }

        const contentLengthHeader = response.headers.get('content-length');
        const total = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 20176320;

        if (!response.body) {
          const buf = await response.arrayBuffer();
          inMemoryGlbBuffers.set(modelUrl, buf);
          emitProgress({ loaded: buf.byteLength, total: buf.byteLength, percent: 100, fromCache: false });
          return buf;
        }

        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let loaded = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            loaded += value.byteLength;
            const percent = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 50;
            emitProgress({ loaded, total, percent, fromCache: false });
          }
        }

        const fullBuffer = new Uint8Array(loaded);
        let offset = 0;
        for (const chunk of chunks) {
          fullBuffer.set(chunk, offset);
          offset += chunk.byteLength;
        }

        const arrayBuffer = fullBuffer.buffer;
        inMemoryGlbBuffers.set(modelUrl, arrayBuffer);

        // Store in Cache API for future sessions
        if (typeof caches !== 'undefined') {
          try {
            const cache = await caches.open(TUTOR_3D_CACHE_NAME);
            await cache.put(
              modelUrl,
              new Response(arrayBuffer.slice(0), {
                headers: { 'Content-Type': 'model/gltf-binary' },
              })
            );
          } catch {
            // Non-fatal if cache quota exceeded
          }
        }

        emitProgress({
          loaded: arrayBuffer.byteLength,
          total: arrayBuffer.byteLength,
          percent: 100,
          fromCache: false,
        });

        return arrayBuffer;
      } finally {
        inflightBufferPromises.delete(modelUrl);
        inflightProgressListeners.delete(modelUrl);
      }
    })();

    inflightBufferPromises.set(modelUrl, promise);
  }

  return awaitWithSignal(promise, signal, cleanupListener);
}

/**
 * Parses the buffered GLB into a Three.js GLTF scene and applies non-destructive portrait preparation:
 * - hides lower-body meshes outside the shoulders-up frame
 * - disables frustum culling on skinned meshes so head turns never clip
 */
export async function parsePreparedTutor3dScene(
  buffer: ArrayBuffer,
  options?: { preserveFullBody?: boolean }
): Promise<GLTF> {
  const loader = new GLTFLoader();
  const gltf = await new Promise<GLTF>((resolve, reject) => {
    loader.parse(buffer.slice(0), '', resolve, reject);
  });

  const hiddenSet = options?.preserveFullBody
    ? null
    : new Set<string>(TUTOR_3D_HIDDEN_MESH_NAMES);
  gltf.scene.traverse((obj) => {
    if (hiddenSet?.has(obj.name)) {
      obj.visible = false;
    }
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    }
  });

  return gltf;
}
