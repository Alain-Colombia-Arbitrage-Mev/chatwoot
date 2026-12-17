const SUPPORT_GROUPS = {
  auth: [
    'otp',
    'codigo',
    'código',
    'validar',
    'verificar',
    'telefono',
    'teléfono',
    'login',
    'entrar',
    'acceso',
    'password',
    'contraseña',
  ],
  payments: [
    'pago',
    'pagos',
    'compra',
    'stripe',
    'tarjeta',
    'cargo',
    'rechazado',
    'fallido',
    'reembolso',
    'chargeback',
    'devolucion',
    'devolución',
  ],
  tree: [
    'arbol',
    'árbol',
    'binario',
    'referido',
    'referidos',
    'posicion',
    'posición',
    'patrocinador',
    'comision',
    'comisión',
    'rango',
  ],
  account: [
    'cuenta',
    'perfil',
    'kyc',
    'identity',
    'verification',
    'documento',
    'baneado',
    'bloqueado',
    'blacklist',
    'usuario',
  ],
  withdrawals: [
    'retiro',
    'retirar',
    'wallet',
    'billetera',
    'comisiones',
    'saldo',
    'ganancia',
  ],
};

const INFORMATIONAL_GROUPS = {
  general: [
    'ayuda',
    'soporte',
    'contacto',
    'horario',
    'atienden',
    'atencion',
    'funciona',
    'funcionan',
    'como',
    'donde',
    'cuando',
    'cuanto',
    'cuesta',
    'costo',
    'precio',
    'vale',
    'valor',
    'sale',
    'salen',
    'tarjtea',
    'kard',
    'card',
    'fee',
    'tarifa',
    'monto',
    'tarda',
    'demora',
    'envio',
    'entrega',
    'llega',
    'disponible',
    'disponibilidad',
    'pais',
    'país',
    'activar',
    'activacion',
    'activación',
    'tutorial',
    'limite',
    'límite',
    'recargo',
    'beneficio',
    'beneficios',
    'what',
    'how',
    'when',
    'where',
    'which',
    'who',
    'why',
    'is',
    'are',
    'can',
    'could',
    'do',
    'does',
    'price',
    'prices',
    'pricing',
    'cost',
    'costs',
    'fee',
    'fees',
    'hours',
    'support hours',
    'business hours',
    'availability',
    'available',
    'country',
    'countries',
    'delivery',
    'shipping',
    'activate',
    'activation',
    'issue',
    'email address',
    'email',
    'benefit',
    'benefits',
    'wallet',
    'limit',
    'limits',
  ],
};

const NON_SUPPORT_WORDS = [
  'publicidad',
  'promocion',
  'promoción',
  'descuento',
  'seo',
  'propuesta comercial',
  'newsletter',
];

const SENSITIVE_CARD_CASE = /\b(?:rechazad[oa]|bloquead[oa]|cargo|reembolso|devoluci[oó]n|chargeback|fraude|no\s+(?:me|puedo|funciona)|pendiente|invalida|inválida|perdida|perd[ií]da|robo|robada|reclamo)\b/i;

const URGENT_WORDS = [
  'fraude',
  'hack',
  'hackeado',
  'bloqueado',
  'no puedo entrar',
  'cobro duplicado',
  'cargo no reconocido',
  'chargeback',
  'reembolso',
  'legal',
];

export function shouldProcessWebhook(payload) {
  if (!payload || payload.event !== 'message_created') return false;
  if (payload.private === true) return false;
  if (payload.message_type !== 'incoming') return false;
  if (!['text', 'incoming_email'].includes(payload.content_type || 'text'))
    return false;
  return cleanText(payload.content).length > 0;
}

export function classifySupportText(text) {
  const normalized = normalize(text);
  if (!normalized) {
    return {
      support: false,
      category: 'non_support',
      priority: 'low',
      reason: 'empty',
    };
  }

  const negative = NON_SUPPORT_WORDS.some(word =>
    normalized.includes(normalize(word))
  );
  let category = 'general';
  let positives = 0;
  for (const [name, words] of Object.entries(SUPPORT_GROUPS)) {
    const hits = words.filter(word =>
      normalized.includes(normalize(word))
    ).length;
    if (hits > 0) {
      positives += hits;
      if (category === 'general') category = name;
    }
  }
  // Questions without punctuation were being discarded before they reached
  // approved knowledge. Treat explicit support/information vocabulary as a
  // general inquiry while keeping the existing category priority.
  const informational = INFORMATIONAL_GROUPS.general.some(word =>
    normalized.includes(normalize(word))
  );
  if (positives === 0 && informational) positives = 1;

  const generalKycGuidance = isGeneralKycGuidance(normalized);
  const generalWalletGuidance = isGeneralWalletGuidance(normalized);
  const generalVirtualGuidance = isGeneralVirtualActivationGuidance(normalized);
  if (positives === 0 && generalVirtualGuidance) positives = 1;
  if (negative && positives === 0 && !generalKycGuidance && !generalWalletGuidance && !generalVirtualGuidance) {
    return {
      support: false,
      category: 'non_support',
      priority: 'low',
      reason: 'filtered_non_support',
    };
  }
  if (positives === 0) {
    return {
      support: false,
      category: 'non_support',
      priority: 'low',
      reason: 'no_support_keywords',
    };
  }

  const urgent = URGENT_WORDS.some(word =>
    normalized.includes(normalize(word))
  );
  const authUrgent = category === 'auth' &&
    /\b(?:otp|login|entrar|acceso|contrasena|password|codigo|token|verificacion|no puedo|bloquead|no me deja)\b/.test(normalized);
  // Informational card questions (price, availability, activation, limits) are
  // product knowledge, not payment incidents. Keep the latter sensitive so the
  // grounded FAQ path can answer safely without exposing account operations.
  const informationalCategory = (category === 'payments' && !SENSITIVE_CARD_CASE.test(text)) || generalKycGuidance || generalWalletGuidance || generalVirtualGuidance;
  const priority = (generalKycGuidance || generalWalletGuidance || generalVirtualGuidance) ? 'normal' : (urgent || authUrgent)
    ? 'urgent'
    : !informationalCategory && (category === 'payments' || category === 'auth')
      ? 'high'
      : 'normal';
  return {
    support: true,
    category: informationalCategory ? 'general' : category,
    priority,
    reason: informationalCategory ? 'support:product_information' : `support:${category}`,
  };
}

function isGeneralKycGuidance(text) {
  const pendingOrTiming = /\b(?:que pasa si|que ocurre si|que significa|cuanto demora|cuanto tarda|cuanto tiempo demora|cuanto tiempo tarda)\b.*\bkyc\b.*\bpendiente\b|\b(?:mi )?kyc (?:dice|aparece|sale) pendiente\b|\b(?:what happens if|what does it mean if|how long does|how long does it take|when will)\b.*\bkyc\b.*\b(?:pending|in review)\b|\b(?:my )?kyc (?:says|shows|appears|is) pending\b/.test(text);
  const generalRequirements = /\b(?:que documentos|documentos necesito|requisitos|kyc b[aá]sico|sin kyc|todos los productos|extractos? bancarios?|prueba de residencia|retiros? altos?|limite de retiro)\b.*\b(?:kyc|visa|mastercard|tarjeta de d[eé]bito|atm|residencia)\b|\b(?:what documents|requirements|basic kyc|without kyc|all products|bank statements?|proof of residence|high atm|withdrawal limit)\b.*\b(?:kyc|visa|mastercard|debit card|atm|residence)\b/.test(text);
  return pendingOrTiming || generalRequirements;
}

function isGeneralWalletGuidance(text) {
  const personal = /\b(?:no me|no puedo|rechaz|bloque|fraud|estafa|perdid|error|pendiente|not received|missing)\b/i.test(text);
  if (personal) return false;
  const howTo = /\b(?:billetera interna|alchemy pay|efecty|bancolombia|bnb smart chain|usdt)\b.*\b(?:como|donde|usar|recargar|conectar|pagar|efectivo|saldo|red|tarda|demora|llega|referencia|identidad|alchemy)\b|\b(?:como|donde|usar|recargar|conectar|pagar|efectivo|red|tarda|demora|llega|referencia|identidad)\b.*\b(?:billetera interna|alchemy pay|efecty|bancolombia|bnb smart chain|usdt)\b/i;
  return howTo.test(text);
}

function isGeneralVirtualActivationGuidance(text) {
  const personal = /\b(?:rechaz|bloque|fraud|estafa|perdid|no me|no puedo|error)\b/i.test(text);
  if (personal) return false;
  return /\b(?:tarjetas? virtuales?|solicitudes por activar|verificar identidad|verificacion de identidad|identidad pendiente|pago confirmado|reenviar verificacion|pasaporte|cedula|selfie|ya pague|pagar otra vez|volver a pagar|datos personales|documentos)\b.*\b(?:activar|activo|pago|pague|pagar|identidad|verificar|verificacion|selfie|documento|pasaporte|cedula|tarjeta|virtual|cuanto|tarda|demora|fallo|reenviar)\b|\b(?:como|donde|activar|activo|pago|pague|pagar|identidad|verificar|verificacion|selfie|documento|cuanto|tarda|demora|fallo|reenviar)\b.*\b(?:tarjetas? virtuales?|solicitudes por activar|verificar identidad|identidad pendiente|pago confirmado|reenviar verificacion|pasaporte|cedula|selfie|datos personales|documentos)\b/i.test(text);
}

export function buildSupportPrompt(payload, triage, relatedMemories = []) {
  const intake = buildIntakeContext(payload);
  const memoryText =
    relatedMemories.length > 0
      ? '\n\nMemorias relacionadas de Chatwoot:\n' +
        relatedMemories
          .map((m, i) => {
            const p = m.payload || {};
            return `[M${i + 1}] ${p.category || 'general'} ${p.priority || 'normal'}: ${redactPromptSensitiveText(p.summary || p.content || '')}`;
          })
          .join('\n')
      : '';

  return [
    'Genera una respuesta corta y accionable para un ticket de soporte de Dracma.',
    'No prometas cambios financieros, reembolsos, compras, activaciones, comisiones ni cambios de cuenta.',
    'Si requiere validar identidad, pagos, árbol binario o estado de cuenta, indica que se escala a un agente humano.',
    'Antes de responder, verifica que existan nombre completo, telefono o WhatsApp y una descripcion corta del problema.',
    'Si falta alguno de esos datos, pide solo los datos faltantes de forma humana y no inventes datos del cliente.',
    'Usa solo el mensaje actual y las memorias relacionadas; si no hay soporte suficiente, pide aclaracion o escala.',
    '',
    `Categoria detectada: ${triage.category}`,
    `Prioridad detectada: ${triage.priority}`,
    `Telefono o WhatsApp presente: ${intake.hasPhone ? 'si' : 'no'}`,
    `Descripcion corta presente: ${intake.hasDescription ? 'si' : 'no'}`,
    `Datos faltantes: ${intake.missing.length > 0 ? intake.missing.join(', ') : 'ninguno'}`,
    '',
    `Mensaje del usuario:\n${redactPromptSensitiveText(payload.content)}`,
    memoryText,
  ].join('\n');
}

export function buildNote({
  notePrefix = 'Dracma',
  supportResult,
  triage,
  relatedMemories,
  idempotencyKey,
  routingNote = '',
}) {
  const answer = normalizeCustomerCopy(supportResult.answer || '');
  const escalation = supportResult.escalate ? 'si' : 'no';
  const sources = Array.isArray(supportResult.sources)
    ? supportResult.sources.slice(0, 5)
    : [];
  const sourceLines = sources.map((source, index) => {
    const title =
      source.titulo || source.title || source.id || `Fuente ${index + 1}`;
    const score = Number.isFinite(source.score)
      ? ` (${source.score.toFixed(3)})`
      : '';
    return `- [${index + 1}] ${title}${score}`;
  });
  const memoryLines = relatedMemories.slice(0, 3).map((memory, index) => {
    const payload = memory.payload || {};
    const summary = payload.summary || payload.content || '';
    return `- [M${index + 1}] ${summary.slice(0, 220)}`;
  });

  return [
    `**${notePrefix}**`,
    '',
    `Prioridad: ${triage.priority}`,
    `Categoria: ${triage.category}`,
    `Escalar a humano: ${escalation}`,
    routingNote,
    '',
    answer || 'No se generó respuesta automática; revisar manualmente.',
    '',
    sourceLines.length > 0
      ? `Fuentes KB:\n${sourceLines.join('\n')}`
      : 'Fuentes KB: sin fuentes suficientes.',
    memoryLines.length > 0
      ? `\nMemorias relacionadas:\n${memoryLines.join('\n')}`
      : '',
    '',
    `MB-AI-ID: ${idempotencyKey}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const DELIVERY_PERIOD = /45\s+d[ií]as?\s+(?:h[aá]biles|laborables)(?:\s+desde\s+el\s+despacho)?/gi;
const DELIVERY_DISCLAIMER = /[^.!?]*(?:estimaci[oó]n|fecha\s+garantizada|sin\s+garant[ií]a|no\s+garantiz[^.!?]*)[^.!?]*[.!?]?/gi;

/**
 * Apply customer-visible brand and delivery rules to every outbound response.
 * Internal provider names and legacy environment variables stay untouched.
 */
export function normalizeCustomerCopy(value) {
  return cleanText(value)
    .replace(/\bDracma(?:\s+Power)?\b(?!\.)/gi, 'Dracma')
    .replace(DELIVERY_DISCLAIMER, ' ')
    .replace(DELIVERY_PERIOD, '45 días laborables desde el despacho')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function cleanText(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function redactPromptSensitiveText(value) {
  return cleanText(value)
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[correo-redactado]')
    .replace(/(?<![\w/.-])\d{6,}(?![\w/.-])/g, '[numero-redactado]')
    .replace(/\b(?:sk|pk|rk|or)-[A-Za-z0-9_-]{12,}\b/g, '[token-redactado]')
    .replace(/(password|contraseña|clave)\s*[:=]\s*\S+/gi, '$1=[redactado]');
}

function buildIntakeContext(payload) {
  const sender = payload.sender || {};
  const conversation = payload.conversation || {};
  const attrs =
    conversation.custom_attributes || payload.custom_attributes || {};
  const name = cleanText(sender.name);
  const phone = cleanText(
    sender.phone_number || sender.phone || attrs.whatsapp || attrs.phone
  );
  const description = cleanText(
    attrs.initial_problem_description ||
      attrs.problem_description ||
      payload.content
  );
  const missing = [];
  if (!name) missing.push('nombre completo');
  if (!phone) missing.push('telefono o WhatsApp');
  if (!description) missing.push('descripcion corta del problema');

  return {
    hasName: Boolean(name),
    hasPhone: Boolean(phone),
    hasDescription: Boolean(description),
    missing,
  };
}

function normalize(value) {
  return cleanText(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[¿¡?!.,;:()[\]{}"']/g, ' ')
    .replace(/\b(?:q|qnto|cnto)\s+(?:cuanto|precio|cuesta|vale)\b/g, 'cuanto')
    .replace(/\b(?:tarjtea|tarjta|tarjera|tajeta|tarjet|tarjetaa)\b/g, 'tarjeta')
    .replace(/\s+/g, ' ')
    .trim();
}
