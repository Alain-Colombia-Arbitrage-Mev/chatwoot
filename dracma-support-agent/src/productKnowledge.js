import { cleanText } from './triage.js';

const PRODUCT = /\b(?:tarjetas?|tarjtea|tarjetaa|tarjetass?|cards?|card|kard|plasticos?|plastic|wallets?|billeteras?|wallet)\b/i;
const PAYMENT_WORDS = /\b(?:pago|payment|compra|purchase|cobro|charge|rechaz\w*|reject\w*|declin\w*|bloque\w*|block\w*|fraude|fraud|stolen|robad\w*|perdid\w*|refund|reembols\w*|devoluc\w*|chargeback|saldo|balance|kyc|identidad|identity|error|fall[oa]|no\s+(?:me|puedo|funciona)|pendiente|pending)\b/i;
const ACTIVATION = /\b(?:activ\w*|emit\w*|solicit\w*|obten\w*|pedir|request\w*|issu\w*|adquir\w*|comprar)\b/i;
const SHIPPING_TIME = /\b(?:tiempo|demora|demoran|tarda|tardan|entrega|envio|envío|llega|llegada|shipping|delivery|when|cuando)\b/i;
const VIRTUAL = /\b(?:virtual|virtuales|digitals?|en linea|online|inmediat)\b/i;
const PHYSICAL = /\b(?:fisic[ao]s?|plastic[ao]s?|physical|presencial|atm|cajero)\b/i;
const PRICE = /\b(?:cuanto|cuanta|cuantos|cuantas|qnto|cuanto\s+vale|vale|valor|sale|salen|cobra|cobran|precio|cost[oe]s?|price|pricing|tarifa|fee|monto|how\s+much)\b/i;
const DEPOSIT = /\b(?:deposit\w*|deposito|depósito|depositar|recarga\w*|recargar|recargu\w*|top ?up)\b/i;
const DEPOSIT_FEE = /\b(?:comision|comisión|fee|comisiones|cuesta|costo|precio|porcentaje|%)\b/i;
const DEPOSIT_FAILURE = /\b(?:no\s+(?:me\s+)?(?:ha\s+)?llegad[oa]|no\s+llego|no\s+se\s+(?:ha\s+)?reflej\w*|no\s+recib\w*|pendiente|fallid[ao]|fall[oó]|rechaz\w*|perdid[ao]|extraviad[ao]|failed|not\s+(?:received|arrived|credited)|missing|stuck|declined)\b/i;

export const PRODUCT_CATEGORY = 'sales';

export const CARD_FACTS = {
  virtualPriceUsd: 10,
  physicalPriceUsd: 55,
  physicalDeliveryBusinessDays: 45,
  helpCenterSlug: '1796759347-cuanto-cuesta-la-tarjeta-virtual-0c9f61d4',
  physicalHelpCenterSlug: 'cuanto-cuesta-la-tarjeta-fisica'
};

export const SHIPPING_ANSWER =
  'La tarjeta física se entrega en 45 días laborables desde el despacho. Estamos optimizando la operación para que, en Q1 de 2027, el envío se complete en menos de 100 horas. Mientras tanto, puedes solicitar tu tarjeta virtual sin costo y usarla de inmediato. ¿Te ayudo a activarla?';

export const SHIPPING_ANSWER_EN =
  'The physical card is delivered in 45 business days from dispatch confirmation. We are optimizing operations so that, in Q1 2027, delivery completes in under 100 hours. In the meantime, you can request your virtual card at no cost and use it immediately. Would you like me to help you activate it?';

export function normalizeIntentText(content) {
  const value = cleanText(content)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[¿¡?!.,;:()[\]{}"'`´]/g, ' ')
    .replace(/\bq\s+(?:cuanto|precio|cuesta|vale)\b/g, 'cuanto')
    .replace(/\bqnto\b/g, 'cuanto')
    .replace(/\bcnto\b/g, 'cuanto')
    .replace(/\bcuanto\s+(?:es|esta|sale|salen|vale|valen|cuesta|cuentan|cobran)\b/g, 'cuanto')
    .replace(/\bprecio\s+(?:es|de|del|por)\b/g, 'precio')
    .replace(/\b(?:tarjtea|tarjta|tarjera|tajeta|tarjet|tarjets|tarjetaa|tajertas?|tarjetas?)\b/g, match => match.startsWith('tarjetas') ? 'tarjetas' : 'tarjeta')
    .replace(/\b(?:crédito|credito|débito|debito)\s+card\b/g, 'tarjeta')
    .replace(/\b(?:paga|pago)\s+cuanto\b/g, 'cuanto')
    .replace(/\b(?:más|mas)\s+barat[ao]\b/g, 'barata')
    .replace(/\s+/g, ' ')
    .trim();
  return value;
}

export function detectLanguage(content) {
  const text = normalizeIntentText(content);
  const spanish = /[¿¡áéíóúñ]|\b(?:que|como|cuanto|cuando|donde|cual|puedo|puede|quiero|necesito|soporte|tarjeta|tarjetas|billetera|recargo|envio|entrega|demora|tarda|cuenta|hola|gracias|por|para|mi|mis|una|un|el|la|los|las|de|en|es|son|hay|del)\b/.test(text);
  if (spanish) return 'es';
  return /\b(?:what|how|when|where|which|who|why|is|are|can|could|do|does|my|card|cards|wallet|support|price|prices|pricing|cost|costs|fee|fees|delivery|pending|available|availability|limits?|benefits?|activate|activation|issue|rejected|declined|blocked|identity|kyc|personalized|review|business|company|profile|international|specialist|specialized|otp|login|password|forgot|recover|receiving|receive|account|verification|code)\b/.test(text) ? 'en' : 'es';
}

export function isPriceQuestion(content) {
  const text = normalizeIntentText(content);
  return PRODUCT.test(text) && PRICE.test(text) && !isPersonalCardIssue(content);
}

export function isProductInquiry(content) {
  const text = normalizeIntentText(content);
  if (!PRODUCT.test(text) || isCardShippingQuestion(content) || isPersonalCardIssue(content)) return false;
  return PRICE.test(text) || ACTIVATION.test(text) || /\b(?:beneficio|beneficios|benefit|ventaja|diferencia|compare|comparar|que es|what is|como funciona|how does|disponible|pais|limite|limit|recargo)\b/.test(text);
}

export const DEPOSIT_INCIDENT_ANSWER =
  'Lamento el problema con tu depósito o recarga. Para revisarlo, envíanos por este mismo chat el monto, la fecha y hora aproximada, el método de pago, el comprobante o ID de la transacción y los últimos 4 dígitos de la tarjeta. No compartas el número completo de la tarjeta, el CVV, contraseñas ni códigos de verificación. No vuelvas a intentar el pago hasta que lo validemos. Ya escalé tu caso como prioritario al equipo de pagos; te responderemos por este medio. Si el cargo aparece en tu banco, envíanos el comprobante para conciliarlo antes de iniciar un reclamo.';

export const DEPOSIT_INCIDENT_ANSWER_EN =
  'I am sorry about the deposit or top-up issue. To review it, send us in this chat the amount, approximate date and time, payment method, receipt or transaction ID, and the last 4 digits of the card. Do not share the full card number, CVV, passwords or verification codes. Do not retry the payment until we validate it. I have escalated your case as a priority to the payments team; we will reply here. If the charge appears at your bank, send the receipt so we can reconcile it before you open a dispute.';

export const DEPOSIT_TITLE = '¿Cuánto cuesta depositar en la billetera Dracma?';
export const DEPOSIT_ANSWER = 'El depósito en la billetera Dracma tiene una comisión del 1 %. Revisa en la plataforma el monto total antes de confirmar, porque pueden aplicarse otras condiciones del método de pago que elijas.';
export const DEPOSIT_SLUG = 'comision-por-deposito';

export function isDepositFeeQuestion(content) {
  const text = normalizeIntentText(content);
  return DEPOSIT.test(text) && DEPOSIT_FEE.test(text);
}

export function isDepositIncident(content) {
  const text = normalizeIntentText(content);
  return DEPOSIT.test(text) && DEPOSIT_FAILURE.test(text);
}

export function depositIncidentAnswer(language = 'es') {
  return language === 'en' ? DEPOSIT_INCIDENT_ANSWER_EN : DEPOSIT_INCIDENT_ANSWER;
}

export function isCardShippingQuestion(content) {
  const text = normalizeIntentText(content);
  return /\b(?:tarjeta|tarjetas|card|cards)\b/.test(text) && SHIPPING_TIME.test(text) && !VIRTUAL.test(text);
}

export function isPersonalCardShippingQuestion(content) {
  const text = normalizeIntentText(content);
  return isCardShippingQuestion(content) && /\b(?:mi|mis|my|mi pedido|my order)\b/.test(text);
}

export function shippingAnswer(language = 'es') {
  return language === 'en' ? SHIPPING_ANSWER_EN : SHIPPING_ANSWER;
}

export function isPersonalCardIssue(content) {
  const text = normalizeIntentText(content);
  return (PAYMENT_WORDS.test(text) && !ACTIVATION.test(text)) ||
    (/\b(?:mi|mis|my)\b/.test(text) && /\b(?:beneficio|beneficios|benefit|balance|saldo|cuenta|account)\b/.test(text));
}

export function priceAnswer(content, language = 'es') {
  if (!isPriceQuestion(content)) return null;
  const text = normalizeIntentText(content);
  if (PHYSICAL.test(text) && !VIRTUAL.test(text)) {
    return language === 'en'
      ? `The Dracma physical card costs **${CARD_FACTS.physicalPriceUsd} USD**. It is designed for in-person purchases and eligible ATM withdrawals. The virtual card does not support ATM withdrawals. Delivery takes ${CARD_FACTS.physicalDeliveryBusinessDays} business days from dispatch.`
      : `La tarjeta física Dracma cuesta **${CARD_FACTS.physicalPriceUsd} USD**. Está diseñada para compras presenciales y retiros en cajeros compatibles. La tarjeta virtual no permite retiros en cajeros. La entrega es de ${CARD_FACTS.physicalDeliveryBusinessDays} días laborables desde el despacho.`;
  }
  if (VIRTUAL.test(text) && !PHYSICAL.test(text)) {
    return language === 'en'
      ? `The Dracma virtual card costs **${CARD_FACTS.virtualPriceUsd} USD**. You can issue and activate it from the platform.`
      : `La tarjeta virtual Dracma cuesta **${CARD_FACTS.virtualPriceUsd} USD**. Puedes emitirla y activarla desde la plataforma. [Centro de ayuda](https://ayuda.dracma.club/hc/user-guide/articles/${CARD_FACTS.helpCenterSlug}) ¿Buscas la tarjeta virtual o la tarjeta física?`;
  }
  return language === 'en'
    ? `The Dracma virtual card costs **${CARD_FACTS.virtualPriceUsd} USD**. The physical card costs **${CARD_FACTS.physicalPriceUsd} USD** and takes ${CARD_FACTS.physicalDeliveryBusinessDays} business days from dispatch. Do you want the virtual card or the physical card?`
    : `La tarjeta virtual Dracma cuesta **${CARD_FACTS.virtualPriceUsd} USD** y la tarjeta física cuesta **${CARD_FACTS.physicalPriceUsd} USD**. La entrega física es de ${CARD_FACTS.physicalDeliveryBusinessDays} días laborables desde el despacho. ¿Buscas la tarjeta virtual o la tarjeta física?`;
}

export function depositKnowledge(content) {
  if (!isDepositFeeQuestion(content)) return [];
  return [{
    payload: {
      source: 'dracma_product_faq',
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
  const text = normalizeIntentText(content);
  if (!/\b(?:tarjeta|tarjetas|tarjtea|card|cards|kard)\b/.test(text)) return [];
  const virtualDocs = [
    {
      payload: {
        source: 'dracma_product_faq',
        kb_language: 'es',
        kb_title: 'Precio de la tarjeta virtual Dracma',
        kb_answer: `La tarjeta virtual Dracma cuesta **${CARD_FACTS.virtualPriceUsd} USD**. Puedes emitirla y activarla desde la plataforma. [Centro de ayuda](https://ayuda.dracma.club/hc/user-guide/articles/${CARD_FACTS.helpCenterSlug})`,
        content: `Tarjeta virtual Dracma ${CARD_FACTS.virtualPriceUsd} USD emisión activación plataforma`
      }
    },
    {
      payload: {
        source: 'dracma_product_faq',
        kb_language: 'en',
        kb_title: 'Dracma virtual card price',
        kb_answer: `The Dracma virtual card costs **${CARD_FACTS.virtualPriceUsd} USD**. You can issue and activate it from the platform. [Help Center](https://ayuda.dracma.club/hc/user-guide/articles/${CARD_FACTS.helpCenterSlug})`,
        content: `Dracma virtual card ${CARD_FACTS.virtualPriceUsd} USD issue activation platform`
      }
    }
  ];
  const physicalDocs = [
    {
      payload: {
        source: 'dracma_product_faq',
        kb_language: 'es',
        kb_title: 'Precio de la tarjeta física Dracma',
        kb_answer: `La tarjeta física Dracma cuesta **${CARD_FACTS.physicalPriceUsd} USD**. Está diseñada para compras presenciales y retiros en cajeros compatibles. La entrega es de ${CARD_FACTS.physicalDeliveryBusinessDays} días laborables desde el despacho. [Centro de ayuda](https://ayuda.dracma.club/hc/user-guide/articles/${CARD_FACTS.physicalHelpCenterSlug})`,
        content: `Tarjeta física Dracma ${CARD_FACTS.physicalPriceUsd} USD compras presenciales cajeros entrega ${CARD_FACTS.physicalDeliveryBusinessDays} días`
      }
    },
    {
      payload: {
        source: 'dracma_product_faq',
        kb_language: 'en',
        kb_title: 'Dracma physical card price',
        kb_answer: `The Dracma physical card costs **${CARD_FACTS.physicalPriceUsd} USD**. It supports in-person purchases and eligible ATM withdrawals. Delivery takes ${CARD_FACTS.physicalDeliveryBusinessDays} business days from dispatch. [Help Center](https://ayuda.dracma.club/hc/user-guide/articles/${CARD_FACTS.physicalHelpCenterSlug})`,
        content: `Dracma physical card ${CARD_FACTS.physicalPriceUsd} USD in-person purchases ATM delivery ${CARD_FACTS.physicalDeliveryBusinessDays} business days`
      }
    }
  ];
  return [...virtualDocs, ...physicalDocs];
}

export function salesFollowup(language, { activation = false, product = 'virtual' } = {}) {
  if (product === 'physical') {
    return language === 'en'
      ? 'The physical card is the complete option: in-person purchases, eligible ATM withdrawals and online use. Delivery takes 45 business days from dispatch. **Request your physical card here:** [app.dracma.club](https://app.dracma.club) → Cards → Request cards. I can guide you step by step and help you leave the application ready.'
      : 'La tarjeta física es la opción completa: compras presenciales, retiros en cajeros compatibles y también uso online. La entrega es de 45 días laborables desde el despacho. **Solicita tu tarjeta física aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas → Solicitar tarjetas. Te acompaño paso a paso para dejar tu solicitud lista.';
  }
  if (language === 'en') {
    return activation
      ? 'I can guide you to issue and activate it from the platform, with the cost and terms clear before you confirm. **Start here:** [app.dracma.club](https://app.dracma.club) → Cards.'
      : 'The virtual card gives you speed for online purchases; the physical card opens in-person purchases and eligible ATM withdrawals. **Start here:** [app.dracma.club](https://app.dracma.club) → Cards.';
  }
  return activation
    ? 'Te guío para emitirla y activarla desde la plataforma, con el costo y las condiciones claras antes de confirmar. **Empieza aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas.'
    : 'La virtual te da inmediatez para compras online; la física te abre compras presenciales y retiros en cajeros compatibles. **Empieza aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas.';
}

export function isActivationIntent(content) {
  return ACTIVATION.test(normalizeIntentText(content));
}
