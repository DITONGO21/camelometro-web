// Textos humorísticos e escalões. Tudo é entretenimento: não representa o valor de ninguém.

export const DISCLAIMER =
  'Resultado apenas para entretenimento. Os camelos são fictícios e não medem o valor, a aparência ou a dignidade de ninguém.';

export const CRITERIA_INFO = Object.freeze({
  framing: { label: 'Enquadramento', hint: 'Corpo inteiro visível e centrado' },
  posture: { label: 'Postura', hint: 'Ombros nivelados e tronco direito' },
  symmetry: { label: 'Simetria', hint: 'Os dois lados da pose em equilíbrio' },
  pose: { label: 'Energia da pose', hint: 'Braços abertos ou levantados' },
  lighting: { label: 'Iluminação', hint: 'Luz equilibrada na foto' },
  sharpness: { label: 'Nitidez', hint: 'Foco e detalhe' },
});

// Frases por critério: [fraca, média, forte]
const LINES = {
  framing: [
    'O enquadramento foi à procura de si próprio. Recua e centra-te no ecrã.',
    'Está quase lá: um pouco mais de espaço ou um centro mais preciso e fica perfeito.',
    'Enquadramento de cinema: o corpo inteiro está lá, centrado e com espaço para respirar.',
  ],
  posture: [
    'Postura de quem ainda não acordou para o dia. Os ombros estão em negociações.',
    'Postura razoável, com um ligeiro ar de quem procura o Wi-Fi.',
    'Postura de cerimónia oficial: ombros alinhados e coluna no sítio.',
  ],
  symmetry: [
    'Assimetria artística: um braço e uma perna estão a ter opiniões diferentes.',
    'Quase simétrico, como um quadro bem pendurado com um lado mais entusiasta.',
    'Simetria impecável: os dois lados trabalham em equipa.',
  ],
  pose: [
    'Pose de estátua de museu em horário de descanso.',
    'Pose tranquila de quem está a ponderar um lanche.',
    'Pose de herói de banda desenhada: energia máxima e espaço para a capa.',
  ],
  lighting: [
    'Iluminação de cave misteriosa. Dá drama, mas pouco detalhe.',
    'Luz aceitável, talvez com um bocadinho de sol na janela.',
    'Luz de estúdio fotográfico: ninguém se esconde no escuro.',
  ],
  sharpness: [
    'Foto desfocada, como se estivesse a correr para o autocarro.',
    'Nitidez suficiente para uma selfie no elevador.',
    'Foco de águia: cada detalhe está nítido.',
  ],
};

export const TIERS = Object.freeze([
  { min: 900, title: 'Lendário do deserto', emoji: '🐪👑', blurb: 'As dunas inteiras pedem a tua autografia.' },
  { min: 700, title: 'Caravana VIP', emoji: '🐪✨', blurb: 'Tens escolta, mapa e bebedouro privado.' },
  { min: 500, title: 'Dromedário de respeito', emoji: '🐪', blurb: 'Carregas o peso da caravana com elegância.' },
  { min: 300, title: 'Dromedário de fim de semana', emoji: '🐫', blurb: 'Com um bom descanso, chegas longe.' },
  { min: 0, title: 'Camelo bebé', emoji: '🐣', blurb: 'O deserto é grande, mas há muito para descobrir.' },
]);

export function getTier(camels) {
  return TIERS.find((t) => camels >= t.min) ?? TIERS[TIERS.length - 1];
}

/** Escolhe a faixa de um critério a partir da pontuação 0..1. */
export function bandFor(score) {
  if (score < 0.4) return 0;
  if (score < 0.75) return 1;
  return 2;
}

/**
 * Gera a explicação transparente: uma linha por critério, com a pontuação.
 * @param {Record<string, number>} scores 0..1
 */
export function explain(scores) {
  return Object.keys(CRITERIA_INFO).map((key) => {
    const score = scores[key] ?? 0;
    return {
      key,
      label: CRITERIA_INFO[key].label,
      hint: CRITERIA_INFO[key].hint,
      percent: Math.round(score * 100),
      comment: LINES[key][bandFor(score)],
    };
  });
}

/** Frase final, estável para a mesma pontuação. */
export function closingLine(camels) {
  const tier = getTier(camels);
  return `${tier.emoji} ${tier.title}: ${tier.blurb}`;
}
