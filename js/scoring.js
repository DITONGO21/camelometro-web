// Lógica pura de análise e pontuação (sem DOM, testável em Node).
//
// Entrada: landmarks do MediaPipe Pose (33 pontos, coordenadas normalizadas 0..1)
// e métricas da imagem (luminosidade média e nitidez).
//
// Critérios usados (nenhum deles avalia peso, altura, idade, género, etnia ou saúde):
//   - enquadramento: o corpo inteiro está visível e centrado
//   - postura:       ombros nivelados, tronco vertical, cabeça alinhada
//   - simetria:      ângulos dos cotovelos e joelhos equilibrados entre os dois lados
//   - pose:          energia da pose (braços abertos ou levantados)
//   - iluminação:    luminosidade média da foto
//   - nitidez:       variância do Laplaciano (foco)

export const LANDMARK = Object.freeze({
  NOSE: 0,
  L_SHOULDER: 11,
  R_SHOULDER: 12,
  L_ELBOW: 13,
  R_ELBOW: 14,
  L_WRIST: 15,
  R_WRIST: 16,
  L_HIP: 23,
  R_HIP: 24,
  L_KNEE: 25,
  R_KNEE: 26,
  L_ANKLE: 27,
  R_ANKLE: 28,
});

// Pontos que têm de estar visíveis e dentro da imagem para considerar o corpo "inteiro".
export const REQUIRED_LANDMARKS = Object.freeze([
  LANDMARK.NOSE,
  LANDMARK.L_SHOULDER,
  LANDMARK.R_SHOULDER,
  LANDMARK.L_ELBOW,
  LANDMARK.R_ELBOW,
  LANDMARK.L_WRIST,
  LANDMARK.R_WRIST,
  LANDMARK.L_HIP,
  LANDMARK.R_HIP,
  LANDMARK.L_KNEE,
  LANDMARK.R_KNEE,
  LANDMARK.L_ANKLE,
  LANDMARK.R_ANKLE,
]);

export const MIN_VISIBILITY = 0.5;
const EDGE_MARGIN = 0.01;

export const WEIGHTS = Object.freeze({
  framing: 0.2,
  posture: 0.25,
  symmetry: 0.1,
  pose: 0.15,
  lighting: 0.1,
  sharpness: 0.2,
});

export const CAMELS_PER_POINT = 10; // 0 a 100 pontos => 0 a 1000 camelos

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const toDeg = (rad) => (rad * 180) / Math.PI;

/**
 * Verifica se o corpo inteiro (cabeça até aos tornozelos) está visível.
 * @param {Array<{x:number,y:number,visibility?:number}>} lms
 */
export function checkWholeBody(lms) {
  if (!Array.isArray(lms) || lms.length < 29) {
    return { ok: false, reason: 'no-person', missing: [], cropped: [] };
  }
  const missing = [];
  const cropped = [];
  for (const i of REQUIRED_LANDMARKS) {
    const p = lms[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || (p.visibility ?? 1) < MIN_VISIBILITY) {
      missing.push(i);
      continue;
    }
    if (p.x < EDGE_MARGIN || p.x > 1 - EDGE_MARGIN || p.y < EDGE_MARGIN || p.y > 1 - EDGE_MARGIN) {
      cropped.push(i);
    }
  }
  if (missing.length > 0) return { ok: false, reason: 'missing', missing, cropped };
  if (cropped.length > 0) return { ok: false, reason: 'cropped', missing, cropped };
  return { ok: true, reason: null, missing, cropped };
}

// Ângulo (graus) no vértice b formado por a-b-c.
function angleAt(a, b, c) {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const denom = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (denom === 0) return 0;
  return toDeg(Math.acos(clamp((v1.x * v2.x + v1.y * v2.y) / denom, -1, 1)));
}

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Extrai medidas a partir dos landmarks. Assume que a verificação de corpo inteiro já passou.
 * As coordenadas x são corrigidas pelo rácio da imagem para que os ângulos sejam reais.
 * @param {Array} lms
 * @param {{aspect:number}} opts  aspect = largura / altura da imagem
 */
export function measureBody(lms, { aspect = 1 } = {}) {
  const P = (i) => ({ x: lms[i].x * aspect, y: lms[i].y });
  const L = {
    nose: P(LANDMARK.NOSE),
    ls: P(LANDMARK.L_SHOULDER),
    rs: P(LANDMARK.R_SHOULDER),
    le: P(LANDMARK.L_ELBOW),
    re: P(LANDMARK.R_ELBOW),
    lw: P(LANDMARK.L_WRIST),
    rw: P(LANDMARK.R_WRIST),
    lh: P(LANDMARK.L_HIP),
    rh: P(LANDMARK.R_HIP),
    lk: P(LANDMARK.L_KNEE),
    rk: P(LANDMARK.R_KNEE),
    la: P(LANDMARK.L_ANKLE),
    ra: P(LANDMARK.R_ANKLE),
  };

  const shoulderMid = mid(L.ls, L.rs);
  const hipMid = mid(L.lh, L.rh);
  const shoulderWidth = dist(L.ls, L.rs) || 1e-6;
  const torsoLength = dist(shoulderMid, hipMid) || 1e-6;

  const ys = [L.nose.y, L.ls.y, L.rs.y, L.la.y, L.ra.y];
  const xs = [L.ls.x, L.rs.x, L.lh.x, L.rh.x, L.la.x, L.ra.x];
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const heightFraction = bottom - top; // fração da altura da imagem
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2 / aspect; // normalizado 0..1

  // Ângulos em graus (0 = perfeitamente nivelado/vertical)
  const shoulderTilt = toDeg(Math.atan2(Math.abs(L.ls.y - L.rs.y), Math.abs(L.ls.x - L.rs.x) || 1e-6));
  const torsoLean = toDeg(Math.atan2(Math.abs(shoulderMid.x - hipMid.x), Math.abs(shoulderMid.y - hipMid.y) || 1e-6));
  const headOffset = toDeg(Math.atan2(Math.abs(L.nose.x - shoulderMid.x), Math.abs(L.nose.y - shoulderMid.y) || 1e-6));

  const elbowL = angleAt(L.ls, L.le, L.lw);
  const elbowR = angleAt(L.rs, L.re, L.rw);
  const kneeL = angleAt(L.lh, L.lk, L.la);
  const kneeR = angleAt(L.rh, L.rk, L.ra);

  const wristSpread = dist(L.lw, L.rw) / shoulderWidth;
  const wristsRaised = (L.lw.y < L.nose.y ? 1 : 0) + (L.rw.y < L.nose.y ? 1 : 0);

  return {
    heightFraction,
    centerX,
    shoulderTilt,
    torsoLean,
    headOffset,
    elbowDiff: Math.abs(elbowL - elbowR),
    kneeDiff: Math.abs(kneeL - kneeR),
    wristSpread,
    wristsRaised,
    torsoLength,
  };
}

/**
 * Converte medidas em pontuações 0..1 por critério.
 * @param {ReturnType<typeof measureBody>} m
 * @param {{brightness:number, sharpness:number}} img  brightness 0..1, sharpness = variância do Laplaciano
 */
export function scoreCriteria(m, img) {
  const framingHeight = 1 - Math.abs(m.heightFraction - 0.8) / 0.5;
  const framingCenter = 1 - Math.abs(m.centerX - 0.5) / 0.25;
  const framing = clamp(0.6 * framingHeight + 0.4 * framingCenter);

  const posturePenalty = m.shoulderTilt / 12 + m.torsoLean / 10 + m.headOffset / 12;
  const posture = clamp(1 - posturePenalty / 2.5);

  const symmetry = clamp(1 - (m.elbowDiff + m.kneeDiff) / 120);

  const openness = clamp((m.wristSpread - 0.5) / 1.5);
  const pose = clamp(0.5 * openness + 0.5 * (m.wristsRaised / 2));

  const lighting = clamp(1 - Math.abs(img.brightness - 0.55) / 0.45);

  const sharpness = clamp((Math.log10(Math.max(img.sharpness, 0) + 1) - 1.5) / 2);

  return { framing, posture, symmetry, pose, lighting, sharpness };
}

/**
 * Pontuação final: média ponderada 0..100 e camelos 0..1000.
 * @param {Record<string, number>} scores  pontuações 0..1 por critério
 */
export function computeTotal(scores) {
  let weighted = 0;
  for (const [key, weight] of Object.entries(WEIGHTS)) {
    weighted += (scores[key] ?? 0) * weight;
  }
  const points = Math.round(clamp(weighted, 0, 1) * 100);
  return { points, camels: points * CAMELS_PER_POINT };
}

/**
 * Pipeline completo a partir de landmarks + métricas da imagem.
 * Devolve { ok:false, reason } se o corpo não estiver completo.
 */
export function evaluate(lms, { aspect = 1, brightness, sharpness }) {
  const check = checkWholeBody(lms);
  if (!check.ok) return { ok: false, reason: check.reason, check };
  const measures = measureBody(lms, { aspect });
  const scores = scoreCriteria(measures, { brightness, sharpness });
  const { points, camels } = computeTotal(scores);
  return { ok: true, measures, scores, points, camels };
}
