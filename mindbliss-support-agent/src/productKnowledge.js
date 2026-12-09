import { cleanText } from './triage.js';

const PRODUCT = /\b(tarjetas?|cards?|wallets?|billeteras?)\b/;
const INFORMATION = /\b(cuesta|costo|precio|cost|price|beneficios?|benefits?|diferencia|compare|comparar|llega|entrega|delivery|que es|what is|como funciona|how does|activo|activar|activacion|emito|emitir|solicito|solicitar|obtengo|obtener)\b/;
const PERSONAL_CASE = /\b(mi|mis|my|kyc|identidad|identity|fraude|fraud|bloquead[oa]|blocked|rechazad[oa]|declined|pago|payment|saldo|balance|retiro|withdrawal|error|no (?:me|puedo|funciona))\b/;
const SHIPPING_TIME = /\b(?:tiempo|demora|demoran|tarda|tardan|entrega|envio|envío|llega|shipping|delivery|when)\b/;

const CARD_FAQS = [
  {
    slug: '1796759347-cuanto-cuesta-la-tarjeta-virtual-0c9f61d4',
    title: '¿Cuánto cuesta la tarjeta virtual?',
    answer: 'La tarjeta virtual Dracma cuesta 10 USD. Puedes emitirla y activarla desde la plataforma.'
  },
  {
    slug: '1796761657-en-cuanto-tiempo-llega-la-tarjeta-fisica-59f30349',
    title: '¿En cuánto tiempo llega la tarjeta física?',
    answer: 'La entrega de la tarjeta física es de 45 días laborables desde el despacho.'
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
  // “Mi tarjeta” in an activation or issuance question is still a product
  // journey, not an account incident. Rejected, blocked, charged, stolen, or
  // otherwise failed cards remain personal cases.
  const activationIntent = /\b(activ|emit|solicit|obten)/.test(text);
  const personalCase = PERSONAL_CASE.test(text) && !activationIntent;
  return PRODUCT.test(text) && INFORMATION.test(text) && !personalCase && !isCardShippingQuestion(content);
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

export function salesFollowup(language, { activation = false } = {}) {
  if (language === 'en') {
    return activation
      ? 'I can guide you through issuing and activating it. Are you ready to continue in the platform?'
      : 'I can help you choose the right card. Do you need the virtual card or the physical card?';
  }
  return activation
    ? 'Te acompaño a emitirla y activarla. ¿Deseas continuar ahora desde la plataforma?'
    : 'Te ayudo a elegir la tarjeta adecuada. ¿Buscas la tarjeta virtual o la tarjeta física?';
}

export function isActivationIntent(content) {
  return /\b(activ|emit|solicit|obten)/.test(normalizedText(content));
}
