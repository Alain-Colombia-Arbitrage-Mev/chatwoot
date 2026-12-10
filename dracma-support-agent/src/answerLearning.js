import crypto from 'node:crypto';
import { cleanText } from './triage.js';
import { normalizeIntentText } from './productKnowledge.js';

export function unansweredQuestionKey(content) {
  const normalized = normalizeIntentText(content)
    .replace(/\b(?:hola|buenas|buenos|dias|tardes|noches|por|favor|gracias|amig[oa]|hermano|parcero|disculpa|oye)\b/g, ' ')
    .replace(/[*#|/\\-]+/g, ' ')
    .replace(/\b\d{4,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
}

export function isLikelyCustomerQuestion(content) {
  const text = normalizeIntentText(content);
  if (!text || text.length < 6 || text.length > 1000) return false;
  return /\?|\b(?:como|donde|cuando|cuanto|cuánto|cual|que|qué|por que|porque|puedo|sirve|tiene|hay|cuesta|vale|precio|ayuda|necesito|quiero|hola|buenas|no puedo|no me|error|tarifa|limite|beneficio|kyc|verificacion|revision|pendiente|rechazad[oa]|saldo|activar|activacion|recarga|retiro|deposito)\b/.test(text);
}

export function unansweredLabel(prefix = 'dracma_ai') {
  return `${prefix}_unanswered`;
}

export function shouldRecordUnanswered({ payload, supportResult, publicReply }) {
  return publicReply !== true &&
    supportResult?.escalate === true &&
    payload?.private !== true &&
    cleanText(payload?.content).length > 0 &&
    isLikelyCustomerQuestion(payload.content);
}

export function buildUnansweredNote({ payload, supportResult, conversationId, notePrefix = 'Dracma' }) {
  const question = cleanText(payload.content).slice(0, 900);
  const reason = cleanText(supportResult?.answer || 'sin respuesta aprobada').slice(0, 500);
  return [
    `**${notePrefix} - pregunta sin respuesta**`,
    '',
    'Revisar y añadir al Centro de ayuda o a la base de conocimiento:',
    `Pregunta: ${question}`,
    `Conversacion: ${conversationId}`,
    `Motivo: ${reason}`,
    `Clave: ${unansweredQuestionKey(question)}`,
    '',
    'MB-UNANSWERED: 1'
  ].join('\n');
}
