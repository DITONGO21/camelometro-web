// Deteção de pose (MediaPipe Pose Landmarker) que corre inteiramente no dispositivo.
// As imagens nunca saem do navegador; apenas o modelo e o runtime WASM são descarregados.

const TASKS_VERSION = '0.10.14';
const CDN_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VERSION}`;
const WASM_URL = `${CDN_BASE}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let landmarkerPromise = null;

export class PoseError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PoseError';
    this.code = code;
  }
}

async function createLandmarker() {
  let mod;
  try {
    mod = await import(`${CDN_BASE}/vision_bundle.mjs`);
  } catch (err) {
    throw new PoseError('load-runtime', 'Não foi possível carregar o motor de análise. Verifica a ligação à internet.');
  }
  const { FilesetResolver, PoseLandmarker } = mod;

  let vision;
  try {
    vision = await FilesetResolver.forVisionTasks(WASM_URL);
  } catch (err) {
    throw new PoseError('load-wasm', 'Falhou o arranque do motor de visão. Tenta recarregar a página.');
  }

  const base = { modelAssetPath: MODEL_URL };
  const options = { runningMode: 'IMAGE', numPoses: 1, minPoseDetectionConfidence: 0.5 };
  // GPU primeiro (mais rápido); se o dispositivo não suportar, usa CPU.
  for (const delegate of ['GPU', 'CPU']) {
    try {
      return await PoseLandmarker.createFromOptions(vision, { ...options, baseOptions: { ...base, delegate } });
    } catch (err) {
      if (delegate === 'CPU') {
        throw new PoseError('load-model', 'Não foi possível carregar o modelo de pose. Verifica a ligação à internet.');
      }
    }
  }
  throw new PoseError('load-model', 'Não foi possível carregar o modelo de pose.');
}

/** Carrega o modelo uma única vez (lazy). Em caso de erro, permite nova tentativa. */
export function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = createLandmarker().catch((err) => {
      landmarkerPromise = null;
      throw err;
    });
  }
  return landmarkerPromise;
}

/**
 * Detecta a pose numa imagem.
 * @param {HTMLImageElement|HTMLCanvasElement} image
 * @returns {Promise<Array<{x:number,y:number,visibility:number}>|null>} landmarks ou null se não houver pessoa
 */
export async function detectPose(image) {
  const landmarker = await getLandmarker();
  let result;
  try {
    result = landmarker.detect(image);
  } catch (err) {
    throw new PoseError('detect', 'Erro ao analisar a imagem. Tenta outra fotografia.');
  }
  const first = result?.landmarks?.[0];
  return first && first.length ? first : null;
}
