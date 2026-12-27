// Métricas simples da imagem: luminosidade média e nitidez (variância do Laplaciano).
// A parte pura (metricsFromPixels) é testável em Node; measureSource usa um canvas.

/**
 * @param {Uint8ClampedArray} data  pixels RGBA
 * @param {number} width
 * @param {number} height
 * @returns {{brightness:number, sharpness:number}} brightness 0..1, sharpness >= 0
 */
export function metricsFromPixels(data, width, height) {
  const n = width * height;
  if (n === 0 || data.length < n * 4) {
    throw new Error('Dados de imagem inválidos.');
  }
  const gray = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[i] = y;
    sum += y;
  }
  const brightness = sum / n / 255;

  // Laplaciano 3x3 (vizinhança de 4) sobre o interior da imagem
  let lapSum = 0;
  let lapSumSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const lap = gray[idx - 1] + gray[idx + 1] + gray[idx - width] + gray[idx + width] - 4 * gray[idx];
      lapSum += lap;
      lapSumSq += lap * lap;
      count++;
    }
  }
  let sharpness = 0;
  if (count > 0) {
    const mean = lapSum / count;
    sharpness = lapSumSq / count - mean * mean;
  }
  return { brightness, sharpness: Math.max(0, sharpness) };
}

const MAX_SIDE = 256;

/**
 * Desenha a fonte (imagem ou vídeo) num canvas reduzido e calcula as métricas.
 * @param {CanvasImageSource} source
 * @param {number} srcWidth
 * @param {number} srcHeight
 */
export function measureSource(source, srcWidth, srcHeight) {
  const scale = Math.min(1, MAX_SIDE / Math.max(srcWidth, srcHeight));
  const w = Math.max(1, Math.round(srcWidth * scale));
  const h = Math.max(1, Math.round(srcHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  return metricsFromPixels(data, w, h);
}
