import { cleanText } from './triage.js';

const PRODUCT = /\b(tarjetas?|cards?|wallets?|billeteras?)\b/;
const INFORMATION = /\b(cuesta|costo|precio|cost|price|comision|comisión|fee|beneficios?|benefits?|diferencia|compare|comparar|llega|entrega|delivery|que es|what is|como funciona|how does)\b/;
const DEPOSIT = /\b(deposit|deposito|depósito|depositar|recarga|recargas|recargar|top ?up)\b/;
const FEE = /\b(comision|comisión|fee|comisiones|cuesta|costo|precio|porcentaje|%)\b/;
const PERSONAL_CASE = /\b(mi|mis|my|kyc|identidad|identity|fraude|fraud|bloquead[oa]|blocked|rechazad[oa]|declined|pago|payment|saldo|balance|retiro|withdrawal|error|no (?:me|puedo|funciona))\b/;
const SHIPPING_TIME = /\b(?:tiempo|demora|demoran|tarda|tardan|entrega|envio|envío|llega|shipping|delivery|when)\b/;

const DEPOSIT_SLUG = 'comision-por-deposito';
const DEPOSIT_TITLE = '¿Cuánto cuesta depositar en la billetera Dracma?';
const DEPOSIT_ANSWER = 'El depósito en la billetera Dracma tiene una comisión del 1 %. Revisa en la plataforma el monto total antes de confirmar, porque pueden aplicarse otras condiciones del método de pago que elijas.';

const CARD_FAQS = [
  {
    slug: '1796759347-cuanto-cuesta-la-tarjeta-virtual-0c9f61d4',
    title: '¿Cuánto cuesta la tarjeta virtual?',
    answer: 'El Centro de ayuda indica un costo de 10 USD para la tarjeta virtual. Confirma el precio vigente antes de solicitarla.'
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

export function isDepositFeeQuestion(content) {
  const text = normalizedText(content);
  return DEPOSIT.test(text) && FEE.test(text);
}

export function isProductInquiry(content) {
  const text = normalizedText(content);
  return PRODUCT.test(text) && INFORMATION.test(text) && !PERSONAL_CASE.test(text) && !isCardShippingQuestion(content);
}

export function depositKnowledge(content) {
  if (!isDepositFeeQuestion(content)) return [];
  return [{
    payload: {
      kb_language: 'es',
      kb_title: DEPOSIT_TITLE,
      kb_answer: `${DEPOSIT_ANSWER} [Centro de ayuda](https://ayuda.dracma.club/hc/user-guide/articles/${DEPOSIT_SLUG})`,
      kb_tags: ['ventas', 'billetera', 'deposito', 'comision'],
      content: `${DEPOSIT_TITLE} ${DEPOSIT_ANSWER}`
    }
  }];
}

export function productKnowledge(content) {
  return [...depositKnowledge(content), ...cardKnowledge(content)];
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
