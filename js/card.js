// Cartão de resultados partilhável, desenhado em canvas (1080x1350).
// Não inclui a fotografia: só o resultado, para proteger a privacidade de quem avalia.

import { CRITERIA_INFO, DISCLAIMER, getTier } from './humor.js';

const W = 1080;
const H = 1350;

function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * @param {{camels:number, points:number, scores:Record<string,number>}} result
 * @returns {HTMLCanvasElement}
 */
export function renderCard({ camels, points, scores }) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const tier = getTier(camels);

  // Fundo em gradiente (deserto ao pôr do sol)
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1b1038');
  bg.addColorStop(0.55, '#5b2a4a');
  bg.addColorStop(1, '#f59e0b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Sol
  ctx.beginPath();
  ctx.arc(W / 2, 520, 230, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(253, 230, 138, 0.35)';
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff7ed';

  ctx.font = '600 44px system-ui, Segoe UI, Arial, sans-serif';
  ctx.fillText('O MEU CAMELÓMETRO', W / 2, 110);

  ctx.font = '150px system-ui, Segoe UI Emoji, Apple Color Emoji, sans-serif';
  ctx.fillText('🐪', W / 2, 470);

  ctx.font = '800 150px system-ui, Segoe UI, Arial, sans-serif';
  ctx.fillText(camels.toLocaleString('pt-PT'), W / 2, 640);
  ctx.font = '500 48px system-ui, Segoe UI, Arial, sans-serif';
  ctx.fillText(`camelos · ${points}/100 pontos`, W / 2, 700);

  ctx.font = '700 54px system-ui, Segoe UI, Arial, sans-serif';
  ctx.fillText(tier.title, W / 2, 780);

  // Barras dos critérios
  const barX = 150;
  const barW = W - 300;
  let y = 830;
  ctx.textAlign = 'left';
  for (const key of Object.keys(CRITERIA_INFO)) {
    const pct = Math.round((scores[key] ?? 0) * 100);
    ctx.font = '500 34px system-ui, Segoe UI, Arial, sans-serif';
    ctx.fillStyle = '#fff7ed';
    ctx.fillText(CRITERIA_INFO[key].label, barX, y);
    ctx.textAlign = 'right';
    ctx.fillText(`${pct}%`, barX + barW, y);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(barX, y + 14, barW, 18);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(barX, y + 14, (barW * pct) / 100, 18);
    y += 66;
  }

  // Aviso de entretenimento (por baixo das barras, sem sobreposição)
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,247,237,0.85)';
  ctx.font = 'italic 30px system-ui, Segoe UI, Arial, sans-serif';
  const disclaimerLines = wrapText(ctx, DISCLAIMER, W - 220);
  let dy = H - 90 - (disclaimerLines.length - 1) * 38;
  for (const line of disclaimerLines) {
    ctx.fillText(line, W / 2, dy);
    dy += 38;
  }

  return canvas;
}

/** Converte o canvas num Blob PNG. */
export function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Não foi possível gerar a imagem.'))), 'image/png');
  });
}
