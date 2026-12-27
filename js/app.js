// Controlador principal: liga a interface aos módulos de câmara, pose, pontuação e cartão.

import { detectPose, PoseError } from './pose.js';
import { evaluate } from './scoring.js';
import { measureSource } from './image-metrics.js';
import { explain, closingLine, getTier, DISCLAIMER } from './humor.js';
import { renderCard, canvasToBlob } from './card.js';

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_SIDE = 1280;
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const SKELETON_EDGES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];

const $ = (id) => document.getElementById(id);
const views = ['home', 'camera', 'analyzing', 'error', 'result'];

const state = {
  photo: null, // HTMLCanvasElement com a fotografia (redimensionada)
  result: null, // último resultado válido
  stream: null,
  facingMode: 'user',
  source: null, // 'camera' | 'file'
  countFrame: null,
  cardUrl: null,
};

// ---------- Vistas e tema ----------

function showView(name) {
  for (const v of views) {
    $(`view-${v}`).hidden = v !== name;
  }
  if (name !== 'camera') stopCamera();
  window.scrollTo(0, 0);
}

function applyTheme(theme) {
  if (theme === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
    $('theme-icon').textContent = '☀️';
  } else {
    document.documentElement.setAttribute('data-theme', 'dark');
    $('theme-icon').textContent = '🌙';
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#fff8ec' : '#1b1038');
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem('camelometro-theme');
  } catch {
    // armazenamento indisponível (modo privado): usa o padrão
  }
  const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches;
  applyTheme(saved || (prefersLight ? 'light' : 'dark'));
  $('theme-toggle').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    applyTheme(next);
    try {
      localStorage.setItem('camelometro-theme', next);
    } catch {
      // ignorar
    }
  });
}

// ---------- Erros ----------

function showError(message) {
  $('error-message').textContent = message;
  showView('error');
}

const WHOLE_BODY_MESSAGES = {
  'no-person': 'Não encontrei nenhuma pessoa nesta fotografia. Tenta uma imagem com o corpo inteiro visível.',
  missing:
    'Não consigo ver o corpo todo. Certifica-te de que a cabeça, os ombros, os braços, as ancas, os joelhos e os tornozelos estão visíveis.',
  cropped: 'Parte do corpo está cortada pela borda da imagem. Recua um pouco ou afasta a câmara.',
};

function cameraErrorMessage(err) {
  if (!window.isSecureContext) {
    return 'A câmara só funciona em ligação segura (HTTPS ou localhost). Abre a app por HTTPS.';
  }
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Permissão da câmara negada. Permite o acesso à câmara nas definições do navegador e tenta de novo.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Não encontrei nenhuma câmara disponível.';
    case 'NotReadableError':
      return 'A câmara está a ser usada por outra aplicação. Fecha-a e tenta de novo.';
    default:
      return 'Não foi possível abrir a câmara. Podes carregar uma fotografia em alternativa.';
  }
}

// ---------- Imagem de entrada ----------

/** Redimensiona uma fonte de imagem para um canvas com lado máximo MAX_SIDE. */
function toPhotoCanvas(source, width, height) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function loadFile(file) {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    throw new Error('Formato não suportado. Usa JPG, PNG ou WebP.');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('A imagem é demasiado grande (máximo 15 MB).');
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Não consegui abrir esta imagem. Tenta outra fotografia.');
  }
  const canvas = toPhotoCanvas(bitmap, bitmap.width, bitmap.height);
  bitmap.close?.();
  return canvas;
}

// ---------- Câmara ----------

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    showView('home');
    showError(cameraErrorMessage({ name: 'NotFoundError' }));
    return;
  }
  stopCamera();
  $('camera-status').textContent = 'A abrir a câmara...';
  $('btn-capture').disabled = true;
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: state.facingMode, width: { ideal: 1280 }, height: { ideal: 1280 } },
      audio: false,
    });
    const video = $('camera-video');
    video.srcObject = state.stream;
    await video.play().catch(() => {});
    $('camera-status').textContent = 'Afasta-te até o corpo inteiro caber no quadro e tira a fotografia.';
    $('btn-capture').disabled = false;
  } catch (err) {
    stopCamera();
    showView('home');
    showError(cameraErrorMessage(err));
  }
}

// ---------- Temporizador ----------

let countdownTimer = null;

function selectedTimer() {
  const checked = document.querySelector('input[name="timer"]:checked');
  return Number(checked?.value ?? 0);
}

function takePhoto() {
  const frame = captureFrame();
  if (!frame) return;
  stopCamera();
  state.source = 'camera';
  analyze(frame);
}

function cancelCountdown(message = '') {
  clearInterval(countdownTimer);
  countdownTimer = null;
  $('countdown').hidden = true;
  $('btn-cancel-countdown').hidden = true;
  $('btn-capture').disabled = false;
  if (message) $('camera-status').textContent = message;
}

function startCountdown(seconds) {
  cancelCountdown();
  let remaining = seconds;
  $('btn-capture').disabled = true;
  $('btn-cancel-countdown').hidden = false;
  $('countdown').hidden = false;
  $('countdown-number').textContent = String(remaining);
  $('camera-status').textContent = `A foto será tirada em ${remaining} s. Posa e fica parado.`;

  countdownTimer = setInterval(() => {
    remaining -= 1;
    if (remaining > 0) {
      $('countdown-number').textContent = String(remaining);
      $('camera-status').textContent = `A foto será tirada em ${remaining} s. Posa e fica parado.`;
      return;
    }
    cancelCountdown();
    takePhoto();
  }, 1000);
}

function stopCamera() {
  cancelCountdown();
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  const video = $('camera-video');
  if (video) video.srcObject = null;
}

function captureFrame() {
  const video = $('camera-video');
  if (!video.videoWidth || !video.videoHeight) {
    $('camera-status').textContent = 'A câmara ainda está a iniciar. Tenta de novo em instantes.';
    return null;
  }
  return toPhotoCanvas(video, video.videoWidth, video.videoHeight);
}

// ---------- Análise ----------

const ANALYZE_STEPS = [
  'A preparar o motor de análise',
  'A procurar o corpo',
  'A verificar cabeça, ombros, braços, ancas e pernas',
  'A medir postura, simetria e pose',
  'A calcular os camelos',
];

async function analyze(photo) {
  state.photo = photo;
  const canvas = $('analyzing-canvas');
  canvas.width = photo.width;
  canvas.height = photo.height;
  canvas.getContext('2d').drawImage(photo, 0, 0);
  showView('analyzing');

  const status = $('analyzing-status');
  status.textContent = ANALYZE_STEPS[0];
  let step = 0;
  const ticker = setInterval(() => {
    step = Math.min(step + 1, ANALYZE_STEPS.length - 1);
    status.textContent = ANALYZE_STEPS[step];
  }, 1100);

  try {
    const lms = await detectPose(photo);
    clearInterval(ticker);
    if (!lms) {
      showError(WHOLE_BODY_MESSAGES['no-person']);
      return;
    }
    const metrics = measureSource(photo, photo.width, photo.height);
    const result = evaluate(lms, {
      aspect: photo.width / photo.height,
      brightness: metrics.brightness,
      sharpness: metrics.sharpness,
    });
    if (!result.ok) {
      showError(WHOLE_BODY_MESSAGES[result.reason] ?? WHOLE_BODY_MESSAGES.missing);
      return;
    }
    state.result = { ...result, landmarks: lms };
    renderResult();
  } catch (err) {
    clearInterval(ticker);
    if (err instanceof PoseError) {
      showError(err.message);
    } else {
      showError('Ocorreu um erro inesperado durante a análise. Tenta outra vez.');
      console.error(err);
    }
  }
}

// ---------- Resultado ----------

function drawSkeleton(canvas, photo, lms) {
  canvas.width = photo.width;
  canvas.height = photo.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(photo, 0, 0);
  const w = canvas.width;
  const h = canvas.height;
  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue('--accent').trim() || '#f59e0b';
  const accent2 = styles.getPropertyValue('--accent-2').trim() || '#fb7185';

  ctx.lineWidth = Math.max(3, w / 160);
  ctx.lineCap = 'round';
  ctx.strokeStyle = accent;
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 6;
  for (const [a, b] of SKELETON_EDGES) {
    const p = lms[a];
    const q = lms[b];
    ctx.beginPath();
    ctx.moveTo(p.x * w, p.y * h);
    ctx.lineTo(q.x * w, q.y * h);
    ctx.stroke();
  }
  ctx.fillStyle = accent2;
  for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    const p = lms[i];
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, Math.max(4, w / 110), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
}

function animateCount(target) {
  cancelAnimationFrame(state.countFrame);
  const el = $('camel-count');
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduce || target === 0) {
    el.textContent = target.toLocaleString('pt-PT');
    return;
  }
  const duration = 1800;
  const start = performance.now();
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const frame = (now) => {
    const t = Math.min(1, (now - start) / duration);
    el.textContent = Math.round(target * easeOutCubic(t)).toLocaleString('pt-PT');
    if (t < 1) state.countFrame = requestAnimationFrame(frame);
  };
  state.countFrame = requestAnimationFrame(frame);
}

function renderResult() {
  const { camels, points, scores, landmarks } = state.result;
  const tier = getTier(camels);

  drawSkeleton($('result-canvas'), state.photo, landmarks);
  $('tier-title').textContent = `${tier.emoji} ${tier.title}`;
  $('closing-line').textContent = closingLine(camels);
  $('points').textContent = String(points);
  $('disclaimer').textContent = DISCLAIMER;
  $('result-status').textContent = '';

  const list = $('criteria');
  list.replaceChildren();
  const explanations = explain(scores);
  for (const item of explanations) {
    const li = document.createElement('li');

    const head = document.createElement('div');
    head.className = 'criteria-head';
    const title = document.createElement('span');
    title.textContent = item.label;
    const small = document.createElement('small');
    small.textContent = item.hint;
    title.appendChild(small);
    const pct = document.createElement('span');
    pct.className = 'criteria-pct';
    pct.textContent = `${item.percent}%`;
    head.append(title, pct);

    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', `${item.label}: ${item.percent}%`);
    const fill = document.createElement('span');
    fill.dataset.width = `${item.percent}%`;
    bar.appendChild(fill);

    const comment = document.createElement('p');
    comment.textContent = item.comment;

    li.append(head, bar, comment);
    list.appendChild(li);
  }

  showView('result');
  animateCount(camels);
  // Pequeno atraso para a transição das barras ser visível
  requestAnimationFrame(() =>
    setTimeout(() => {
      for (const fill of list.querySelectorAll('.bar span')) {
        fill.style.width = fill.dataset.width;
      }
    }, 300),
  );
}

// ---------- Cartão partilhável ----------

function setResultStatus(text) {
  $('result-status').textContent = text;
}

function downloadBlob(blob) {
  if (state.cardUrl) URL.revokeObjectURL(state.cardUrl);
  state.cardUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = state.cardUrl;
  a.download = 'camelometro.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function buildCardBlob() {
  const { camels, points, scores } = state.result;
  return canvasToBlob(renderCard({ camels, points, scores }));
}

/** Endereço público da app (preencher quando existir uma página ou a loja). Vazio = não é incluído. */
const APP_URL = 'https://ditongo21.github.io/camelometro-web/';

function shareText() {
  const camels = state.result.camels.toLocaleString('pt-PT');
  const link = APP_URL ? `\n${APP_URL}` : '';
  return `Tenho ${camels} camelos no Camelómetro! 🐪 (apenas entretenimento)${link}`;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function isNative() {
  return Boolean(window.Capacitor?.isNativePlatform?.());
}

async function shareResult() {
  if (!state.result) return;
  setResultStatus('A preparar a partilha...');
  try {
    const blob = await buildCardBlob();
    const text = shareText();
    const title = 'Camelómetro';

    if (isNative()) {
      const { Filesystem, Share } = window.Capacitor.Plugins;
      if (!Filesystem || !Share) {
        throw new Error('Plugins de partilha em falta na app.');
      }
      // O Android só partilha ficheiros a partir de um URI: grava o cartão na cache e partilha esse URI.
      const saved = await Filesystem.writeFile({
        path: 'camelometro-resultado.png',
        data: await blobToBase64(blob),
        directory: 'CACHE',
        recursive: true,
      });
      await Share.share({ title, text, files: [saved.uri], dialogTitle: 'Partilhar resultado' });
      setResultStatus('');
      return;
    }

    const file = new File([blob], 'camelometro.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title, text });
      setResultStatus('Resultado partilhado.');
    } else if (navigator.share) {
      await navigator.share({ title, text });
      setResultStatus('Partilhado sem imagem (este navegador não envia ficheiros).');
    } else {
      downloadBlob(blob);
      setResultStatus('Partilha não suportada neste navegador: o cartão foi guardado.');
    }
  } catch (err) {
    if (err?.name === 'AbortError' || /cancel/i.test(String(err?.message))) {
      setResultStatus('');
    } else {
      setResultStatus('Não foi possível partilhar. Tenta guardar o cartão.');
      console.error(err);
    }
  }
}

async function saveCard() {
  if (!state.result) return;
  setResultStatus('A preparar o cartão...');
  try {
    downloadBlob(await buildCardBlob());
    setResultStatus('Cartão guardado.');
  } catch (err) {
    setResultStatus('Não foi possível gerar o cartão.');
    console.error(err);
  }
}

// ---------- Ligações dos botões ----------

function bindEvents() {
  $('file-input').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const photo = await loadFile(file);
      state.source = 'file';
      await analyze(photo);
    } catch (err) {
      showView('home');
      showError(err.message);
    }
  });

  $('btn-camera').addEventListener('click', () => {
    showView('camera');
    startCamera();
  });

  $('btn-capture').addEventListener('click', () => {
    const seconds = selectedTimer();
    if (seconds === 0) {
      takePhoto();
      return;
    }
    startCountdown(seconds);
  });

  $('btn-cancel-countdown').addEventListener('click', () => {
    cancelCountdown('Contagem cancelada. Carrega em "Tirar fotografia" quando quiseres.');
  });

  $('btn-switch').addEventListener('click', () => {
    state.facingMode = state.facingMode === 'user' ? 'environment' : 'user';
    startCamera();
  });

  $('btn-camera-cancel').addEventListener('click', () => showView('home'));

  $('btn-retry').addEventListener('click', () => {
    // Repetir a mesma fotografia daria sempre o mesmo erro: volta-se a tirar/escolher uma nova.
    if (state.source === 'camera') {
      showView('camera');
      startCamera();
    } else {
      showView('home');
    }
  });
  $('btn-error-home').addEventListener('click', () => showView('home'));

  $('btn-share').addEventListener('click', shareResult);
  $('btn-download').addEventListener('click', saveCard);
  $('btn-repeat').addEventListener('click', () => {
    state.result = null;
    state.photo = null;
    setResultStatus('');
    showView('home');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopCamera();
  });
  window.addEventListener('pagehide', stopCamera);
}

function registerServiceWorker() {
  // Nas apps nativas (Capacitor) os ficheiros já vêm no pacote; um service worker
  // poderia servir versões antigas depois de atualizar a app.
  if (window.Capacitor?.isNativePlatform?.()) return;
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker não registado:', err));
  }
}

function init() {
  initTheme();
  bindEvents();
  showView('home');
  registerServiceWorker();
}

init();
