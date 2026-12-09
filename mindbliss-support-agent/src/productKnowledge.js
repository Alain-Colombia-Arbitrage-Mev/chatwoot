import { cleanText } from './triage.js';

const PRODUCT = /\b(tarjetas?|cards?|wallets?|billeteras?)\b/;
const INFORMATION = /\b(cuesta|costo|precio|cost|price|beneficios?|benefits?|diferencia|compare|comparar|llega|entrega|delivery|que es|what is|como funciona|how does)\b/;
const PERSONAL_CASE = /\b(mi|mis|my|kyc|identidad|identity|fraude|fraud|bloquead[oa]|blocked|rechazad[oa]|declined|pago|payment|saldo|balance|retiro|withdrawal|error|no (?:me|puedo|funciona))\b/;
const SHIPPING_TIME = /\b(?:tiempo|demora|demoran|tarda|tardan|entrega|envio|envío|llega|shipping|delivery|when)\b/;

const CARD_FAQS = [
  {
    slug: '1796759347-cuanto-cuesta-la-tarjeta-virtual-0c9f61d4',
    title: '¿Cuánto cuesta la tarjeta virtual?',
    answer: 'El Centro de ayuda indica un costo de 10 USD para la tarjeta virtual. Confirma el precio vigente antes de solicitarla.'
  },
  {
    slug: '1796761657-en-cuanto-tiempo-llega-la-tarjeta-fisica-59f30349',
    title: '¿En cuánto tiempo llega la tarjeta física?',
    answer: 'La entrega de la tarjeta física se estima en 45 días hábiles desde el despacho. Es una estimación, no una fecha garantizada.'
  }
];

function normalizedText(content) {
  return cleanText(content).toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

export function isCardShippingQuestion(content) {
  const text = normalizedText(content);
  return /\b(tarjetas?|cards?)\b/.test(text) &&
    SHIPPING_TIME.test(text) &&
    !/\b(virtual|virtuales)\b/.test(text);
}

export function isProductInquiry(content) {
  const text = normalizedText(content);
  return PRODUCT.test(text) && INFORMATION.test(text) && !PERSONAL_CASE.test(text) && !isCardShippingQuestion(content);
}

export function cardKnowledge(content) {
  if (!/\b(tarjetas?|cards?)\b/i.test(cleanText(content))) return [];

  return CARD_FAQS.map(({ slug, title, answer }) => ({
    payload: {
      kb_language: 'es',
      kb_title: title,
      kb_answer: `${answer} [Centro de ayuda](https://ayuda.dracma.club/hc/user-guide/articles/${slug})`,
      content: `${title} ${answer}`
    }
  }));
}

export function salesFollowup(language) {
  return language === 'en'
    ? 'What matters most to you when choosing a card or wallet?'
    : '¿Qué te importa más al elegir una tarjeta o billetera?';
}
