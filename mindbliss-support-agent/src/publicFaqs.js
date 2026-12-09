import { normalizeIntentText } from './productKnowledge.js';

const HELP_CENTER = 'https://ayuda.dracma.club/hc/user-guide';

const KYC_PENDING_MATCH = /\b(?:que pasa si|que ocurre si|que significa|cuanto demora|cuanto tarda|cuanto tiempo demora|cuanto tiempo tarda)\b.*\bkyc\b.*\bpendiente\b|\b(?:mi )?kyc (?:dice|aparece|sale) pendiente\b/;

const FAQS = [
  {
    id: 'card-overview',
    title: 'Tarjetas Dracma: opciones y precios',
    match: /\b(?:tarjeta|tarjetas|card|cards|virtual o fisica|diferencia entre|beneficios? de la tarjeta)\b.*\b(?:cuanto|precio|vale|sale|cobra|cost[oe]|price)\b|\b(?:cuanto|precio|vale|sale|cobra|cost[oe]|price)\b.*\b(?:tarjeta|tarjetas|card|cards)\b/,
    answer: 'La **tarjeta virtual Dracma cuesta 10 USD** y se emite y activa desde la plataforma. La **tarjeta física cuesta 55 USD**, sirve para compras presenciales y retiros en cajeros compatibles. La virtual no permite retiros en cajeros. La entrega física es de 45 días laborables desde el despacho.',
    followup: '¿Buscas la tarjeta virtual o la tarjeta física?'
  },
  {
    id: 'card-activation',
    title: 'Cómo activar o emitir una tarjeta',
    match: /\b(?:activar|activo|activacion|emitir|emito|solicitar|solicito|pedir|obtener|obtengo)\b.*\b(?:tarjeta|card)\b|\b(?:tarjeta|card)\b.*\b(?:activar|activacion|emitir|solicitar|pedir|obtener)\b/,
    answer: 'Puedes emitir y activar la tarjeta directamente desde la plataforma Dracma. Entra al producto de tarjetas, revisa el costo y las condiciones antes de confirmar y completa la activación desde la misma interfaz.',
    followup: 'Te acompaño a emitirla y activarla. ¿Deseas continuar ahora desde la plataforma?'
  },
  {
    id: 'card-benefits',
    title: 'Beneficios y uso de las tarjetas',
    match: /\b(?:beneficios?|ventajas?|para que sirve|como funciona|diferencia|comparar)\b.*\b(?:tarjeta|tarjetas|card)\b|\b(?:tarjeta|tarjetas|card)\b.*\b(?:beneficios?|ventajas?|para que sirve|como funciona|diferencia|comparar)\b/,
    answer: 'La tarjeta virtual permite pagos en línea y compras digitales. La tarjeta física añade compras presenciales y retiros en cajeros compatibles; la virtual no permite retiros en cajeros. Confirma las condiciones y límites que muestra la plataforma antes de usarla.',
    followup: '¿La necesitas para compras digitales o también para retirar en cajeros?'
  },
  {
    id: 'wallet-overview',
    title: 'Qué es la billetera Dracma',
    match: /\b(?:que es|what is|como funciona|para que sirve)\b.*\b(?:wallet|billetera)\b|\b(?:wallet|billetera)\b.*\b(?:que es|como funciona|para que sirve)\b/,
    answer: 'La billetera Dracma sirve para cargar y gestionar saldo dentro de la plataforma. Puedes consultar los métodos de recarga habilitados y sus condiciones antes de confirmar una operación.',
    followup: `Guía completa: [Billetera Dracma](${HELP_CENTER}/articles/como-funciona-la-billetera-dracma).`
  },
  {
    id: 'wallet-recharge',
    title: 'Recarga de la billetera',
    match: /\b(?:recargar|recargo|recarga|cargar saldo|meter plata|depositar)\b.*\b(?:wallet|billetera|saldo)\b|\b(?:wallet|billetera|saldo)\b.*\b(?:recargar|recargo|recarga|cargar|meter|depositar)\b/,
    answer: 'Puedes cargar saldo a la billetera Dracma desde los métodos habilitados en tu cuenta, como pasarelas locales, tarjeta de crédito o débito, transferencia bancaria o una wallet Web3 compatible. Revisa el método, sus condiciones y el saldo antes de confirmar.',
    followup: `Guía completa: [Billetera Dracma](${HELP_CENTER}/articles/como-funciona-la-billetera-dracma). No compartas claves, códigos ni datos completos de tarjetas.`
  },
  {
    id: 'gasless',
    title: 'Transferencias sin gas',
    match: /\b(?:gasless|sin gas|gas|bNB|usdt|usdc)\b.*\b(?:transferencia|wallet|billetera|red|comision|fee)\b|\b(?:transferencia|wallet|billetera)\b.*\b(?:gasless|sin gas|gas)\b/,
    answer: 'En las transferencias de BNB, USDT y USDC que Dracma indique como patrocinadas, Dracma cubre la tarifa de red. No necesitas mantener el activo nativo solo para pagar ese gas. Otras operaciones pueden tener condiciones o comisiones distintas.',
    followup: `Consulta [transferencias sin gas](${HELP_CENTER}/articles/transferencias-sin-gas).`
  },
  {
    id: 'card-limits',
    title: 'Límites y recargos',
    match: /\b(?:limite|limites|recargo|recargos|apple pay|google pay|comision|cajero|atm)\b/,
    answer: 'Los límites dependen del producto y la red de la tarjeta. Las tarjetas virtuales no permiten retiros ATM; para retiros necesitas una tarjeta física compatible. Revisa el límite y la comisión exactos que muestra la plataforma antes de operar.',
    followup: '¿Tu consulta es sobre una tarjeta virtual, física o un retiro en cajero?'
  },
  {
    id: 'card-countries',
    title: 'Disponibilidad por país',
    match: /\b(?:pais|paises|colombia|venezuela|estados unidos|permitido|disponible|disponibilidad)\b/,
    answer: 'La disponibilidad depende del producto y del país de residencia. Colombia figura entre los países permitidos para Visa; Venezuela y Estados Unidos tienen restricciones. Revisa la lista completa y las excepciones en el Centro de ayuda.',
    followup: `Consulta la [disponibilidad de Visa](${HELP_CENTER}/articles/disponibilidad-de-tarjetas-por-pais) y [Mastercard](${HELP_CENTER}/articles/disponibilidad-mastercard-y-billetera).`
  },
  {
    id: 'kyc-pending',
    title: 'KYC pendiente: tiempo de validación',
    match: KYC_PENDING_MATCH,
    answer: 'Normalmente, el KYC puede demorar hasta **48 horas** una vez se complete el pago y la validación de la identidad. Si ya pasó ese tiempo, genera un ticket de soporte o escríbenos a **soporte@dracma.club**.',
  },
  {
    id: 'support-contact',
    title: 'Contacto y soporte',
    match: /\b(?:soporte|contacto|contactar|hablar con una persona|abrir un ticket|crear ticket|ayuda)\b/,
    answer: 'Puedes escribir a **soporte@dracma.club** o abrir un ticket desde el Centro de ayuda. Incluye una descripción breve del problema y el texto del error sin datos sensibles.',
    followup: `[Crear un ticket](${HELP_CENTER}/articles/crear-un-ticket). Nunca envíes contraseñas, códigos de verificación, CVV ni fotos de documentos por chat o correo.`
  },
  {
    id: 'support-hours',
    title: 'Horario de atención',
    match: /\b(?:horario|atienden|atencion|en que horario)\b/,
    answer: 'Atendemos de lunes a viernes. Puedes dejar tu consulta en el chat o abrir un ticket y el equipo de soporte la revisará.',
    followup: 'Si es urgente, abre un ticket con una descripción del problema y evita enviar datos sensibles.'
  },
  {
    id: 'delivery',
    title: 'Entrega de la tarjeta física',
    match: /\b(?:cuanto demora|cuanto tarda|en cuanto tiempo|cuando llega|entrega|envio|llega)\b.*\b(?:tarjeta|card)\b|\b(?:tarjeta|card)\b.*\b(?:demora|tarda|llega|entrega|envio)\b/,
    answer: 'La entrega de la tarjeta física es de 45 días laborables desde el despacho.'
  }
];

const PERSONAL = /\b(?:kyc|identidad|rechaz\w*|declin\w*|bloque\w*|fraude|fraud|stolen|robad\w*|perdid\w*|refund|reembols\w*|devoluc\w*|chargeback|saldo|balance|pendiente|error codigo|no me llega|no puedo|no aparece)\b/i;

export function matchPublicFaq(content) {
  const text = normalizeIntentText(content);
  const safeKycStatusQuestion = KYC_PENDING_MATCH.test(text);
  if (!text) return null;
  if (PERSONAL.test(text) && !safeKycStatusQuestion) return null;
  const genericHours = /\b(?:horario|atienden|atencion|en que horario)\b/.test(text) &&
    !/\b(?:mi|mis|cuenta|caso|error|revision)\b/.test(text);
  const normalizedPattern = (pattern) => new RegExp(pattern.source, pattern.flags.replace('g', ''));
  const faq = genericHours
    ? FAQS.find(item => item.id === 'support-hours')
    : FAQS.find(item => item.match.test(text));
  if (!faq) return null;
  return {
    id: faq.id,
    title: faq.title,
    answer: faq.followup ? `${faq.answer}\n\n${faq.followup}` : faq.answer
  };
}

export function publicFaqKnowledge(content) {
  const faq = matchPublicFaq(content);
  if (!faq) return [];
  return [{
    payload: {
      source: 'dracma_public_faq',
      kb_language: 'es',
      kb_title: faq.title,
      kb_answer: faq.answer,
      content: `${faq.title} ${faq.answer}`
    }
  }];
}
