import crypto from 'node:crypto';
import { ChatwootClient } from './chatwootClient.js';
import { MemoryStore } from './memoryStore.js';
import { SupportBrain } from './supportBrain.js';
import { classifySupportText, cleanText, redactPromptSensitiveText } from './triage.js';
import {
  depositIncidentAnswer,
  isCardShippingQuestion,
  isDepositIncident,
  isPersonalCardIssue,
  isPersonalCardShippingQuestion,
  isProductInquiry,
  normalizeIntentText,
  productKnowledge,
  shippingAnswer,
} from './productKnowledge.js';

const MAX_CONTENT = 2000;
const MAX_MESSAGES = 200;
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_MESSAGES = 20;
const GREETING_REPLY =
  'Hola. Puedo ayudarte con información pública sobre tarjetas, billetera, países y verificación. ¿Qué necesitas revisar?';
const HOLD_REPLY =
  'Paso tu consulta al equipo de soporte para revisión. Si quieres seguimiento, escribe a soporte@dracma.club o abre un ticket en el Centro de ayuda.';

export const SITE_CHAT_QUESTIONS = [
  '¿Cuánto cuesta la tarjeta virtual?',
  '¿Cuánto tarda en llegar la tarjeta física?',
  '¿Qué límites tiene la Mastercard virtual?',
  '¿En qué países están disponibles las tarjetas?',
  '¿Cómo pido la tarjeta física?',
  '¿Cómo funciona la billetera Dracma?',
  '¿Qué hago si mi KYC está pendiente?',
];

const ESCALATION = {
  answer: HOLD_REPLY,
  escalate: true,
  sources: [],
};

export class SiteChat {
  constructor(config, deps = {}) {
    this.config = config.siteChat;
    this.chatwoot = deps.chatwoot || new ChatwootClient(config.chatwoot);
    this.memory = deps.memory || new MemoryStore(config.memory);
    this.supportBrain = deps.supportBrain || new SupportBrain(config.support);
    this.sessions = new Map();
    this.rate = new Map();
  }

  enabled() {
    const adminConfigured = this.config?.accountId && this.config?.inboxId;
    return Boolean(
      this.config?.enabled &&
      this.config?.proxySecret &&
      (this.config?.inboxIdentifier || adminConfigured)
    );
  }

  authorize(headers) {
    if (!this.enabled()) return { status: 503, error: 'El chat todavía no está configurado.' };
    const secret = String(headers['x-dracma-chat-proxy'] || '');
    if (!safeEqual(secret, this.config.proxySecret)) {
      return { status: 403, error: 'Origen no permitido.' };
    }
    return null;
  }

  questions() {
    return { status: 200, body: { questions: SITE_CHAT_QUESTIONS } };
  }

  async createSession(headers) {
    const unauthorized = this.authorize(headers);
    if (unauthorized) return unauthorized;
    const locale = normalizeLocale(headers['x-dracma-locale']);
    if (!locale) return { status: 400, error: 'Idioma no disponible.' };

    const sessionToken = crypto.randomBytes(24).toString('base64url');
    const sourceId = `site-chat-${sessionToken.slice(0, 18)}`;
    let conversationId;
    let publicSession = false;

    if (this.config.inboxIdentifier) {
      await this.chatwoot.createPublicInboxContact(this.config.inboxIdentifier, {
        sourceId,
        name: 'Visitante del sitio',
        identifier: sourceId,
      });
      const conversation = await this.chatwoot.createPublicConversation(
        this.config.inboxIdentifier,
        sourceId,
        { subject: 'Chat del sitio web', category: 'site_chat' }
      );
      conversationId = conversation?.id ?? conversation?.payload?.id;
      publicSession = true;
    } else {
      const contact = await this.chatwoot.createContact(this.config.accountId, {
        inboxId: this.config.inboxId,
        name: 'Visitante del sitio',
        identifier: sourceId,
        customAttributes: { site_chat_locale: locale },
      });
      const conversation = await this.chatwoot.createConversation(this.config.accountId, {
        inboxId: this.config.inboxId,
        sourceId,
        contactId: contact?.id,
        content: 'Conversación iniciada desde el asistente del sitio web de Dracma.',
        status: 'pending',
      });
      conversationId = conversation?.id ?? conversation?.payload?.id;
    }
    if (!conversationId) return { status: 502, error: 'No se pudo iniciar el chat.' };

    this.sessions.set(sessionToken, {
      conversationId,
      contactSourceId: sourceId,
      public: publicSession,
      locale,
      createdAt: Date.now(),
      seen: new Set(),
    });
    if (!publicSession) {
      await this.chatwoot.createMessage(this.config.accountId, conversationId, {
        content: 'Chat iniciado desde dracma.club.',
        privateMessage: true,
        sourceId: `site-chat-open-${sessionToken.slice(0, 18)}`,
      }).catch(() => null);
    }
    return { status: 200, body: { sessionToken, messages: [] } };
  }

  async listMessages(headers) {
    const unauthorized = this.authorize(headers);
    if (unauthorized) return unauthorized;
    const session = this.session(headers.authorization);
    if (!session) return { status: 401, error: 'Sesión no válida.' };

    const rows = session.public
      ? await this.chatwoot.publicConversationMessages(
          this.config.inboxIdentifier,
          session.contactSourceId,
          session.conversationId
        )
      : (await this.chatwoot.conversationMessages(this.config.accountId, session.conversationId)).payload;
    return { status: 200, body: { messages: publicMessages(rows).slice(-MAX_MESSAGES) } };
  }

  async postMessage(headers, body) {
    const unauthorized = this.authorize(headers);
    if (unauthorized) return unauthorized;
    const session = this.session(headers.authorization);
    if (!session) return { status: 401, error: 'Sesión no válida.' };
    if (this.rateLimited(headers['x-dracma-client-ip'] || session.conversationId)) {
      return { status: 429, error: 'Demasiados mensajes. Inténtalo más tarde.' };
    }

    const content = cleanText(body?.content).slice(0, MAX_CONTENT);
    if (!content) return { status: 400, error: 'Escribe una pregunta.' };

    if (session.public) {
      await this.chatwoot.createPublicMessage(
        this.config.inboxIdentifier,
        session.contactSourceId,
        session.conversationId,
        content
      );
    } else {
      await this.chatwoot.createMessage(this.config.accountId, session.conversationId, {
        content,
        privateMessage: false,
        sourceId: `site-chat-in-${hash(content + session.conversationId)}`,
      });
    }

    const reply = await this.answer(content, session).catch(() => ESCALATION);
    const published = await this.publish(session, reply);
    const rows = session.public
      ? await this.chatwoot.publicConversationMessages(
          this.config.inboxIdentifier,
          session.contactSourceId,
          session.conversationId
        )
      : (await this.chatwoot.conversationMessages(this.config.accountId, session.conversationId)).payload;
    return { status: 200, body: { messages: publicMessages(rows).slice(-MAX_MESSAGES), reply: published } };
  }

  async answer(content, session) {
    if (isGreeting(content)) return { answer: GREETING_REPLY, escalate: false, sources: [] };

    if (isCardShippingQuestion(content)) {
      if (isPersonalCardShippingQuestion(content)) return ESCALATION;
      return {
        answer: shippingAnswer(session.locale === 'en' ? 'en' : 'es'),
        escalate: false,
        sources: [{ title: session.locale === 'en' ? 'Official Dracma delivery guidance' : 'Información oficial de entrega Dracma' }]
      };
    }

    if (isDepositIncident(content)) {
      return {
        answer: depositIncidentAnswer(session.locale === 'en' ? 'en' : 'es'),
        escalate: true,
        sources: []
      };
    }

    const triage = classifySupportText(content);
    const payload = {
      content,
      account: { id: this.config.accountId },
      conversation: { id: session.conversationId },
      sender: { identifier: `site-chat:${session.conversationId}` },
    };

    const sales = triage.priority !== 'urgent' && isProductInquiry(content);
    const sensitive = triage.priority === 'urgent' || isPersonalCardIssue(content) || ['auth', 'payments', 'withdrawals', 'account', 'tree'].includes(triage.category);
    if (!sales && sensitive) {
      return ESCALATION;
    }

    const exact = productKnowledge(content);
    const hits = exact.length ? exact : await this.memory.approvedKnowledge(payload).catch(() => []);
    const shortlist = hits
      .filter(hit =>
        ['es', 'en'].includes(hit.payload?.kb_language) &&
        hit.payload?.kb_answer &&
        (exact.length || (Number.isFinite(hit.rerank_score) && hit.rerank_score >= this.config.minRelevance))
      )
      .slice(0, 5);
    if (!shortlist.length) return ESCALATION;

    const question = session.locale === 'en' ? `${content}\n\nReply in English.` : content;
    const selected = await this.supportBrain.selectChatKnowledge(question, shortlist, []).catch(() => null);
    if (!shortlist.includes(selected)) return ESCALATION;

    const language = selected.payload.kb_language || (session.locale === 'en' ? 'en' : 'es');
    const composed = typeof this.supportBrain.composeKnowledgeAnswer === 'function'
      ? await this.supportBrain.composeKnowledgeAnswer(
          { question: content, history: [], sales, preferPhysical: !/\b(?:virtual|virtuales|online|en linea|inmediat|rapido|hoy)\b/.test(normalizeIntentText(content)) },
          shortlist,
          { language, minConfidence: 0.7 }
        ).catch(() => null)
      : null;
    if (composed?.answer) {
      return {
        answer: redactPromptSensitiveText(composed.answer).slice(0, 3000),
        escalate: false,
        sources: composed.sources,
      };
    }
    const answer = redactPromptSensitiveText(selected.payload.kb_answer).slice(0, 3000);
    if (!answer) return ESCALATION;
    return {
      answer,
      escalate: false,
      sources: selected.payload.kb_title ? [{ title: selected.payload.kb_title }] : [],
    };
  }

  async publish(session, reply) {
    const sourceId = `site-chat-out-${hash(session.conversationId + reply.answer)}`;
    await this.chatwoot.createMessage(this.config.accountId, session.conversationId, {
      content: reply.answer,
      privateMessage: false,
      sourceId,
    });
    if (reply.escalate) {
      await this.chatwoot.addLabels(this.config.accountId, session.conversationId, ['site_chat_escalated']).catch(() => null);
      await this.chatwoot.openConversation(this.config.accountId, session.conversationId).catch(() => null);
    }
    if (reply.sources?.length) {
      await this.chatwoot.createMessage(this.config.accountId, session.conversationId, {
        content: `Fuentes: ${reply.sources.map(source => source.title).join(' | ')}`,
        privateMessage: true,
        sourceId: `${sourceId}-note`,
      }).catch(() => null);
    }
    return reply;
  }

  session(authorization) {
    const token = String(authorization || '').replace(/^Bearer\s+/i, '').trim();
    const session = this.sessions.get(token);
    if (!session) return null;
    if (Date.now() - session.createdAt > SESSION_TTL_SECONDS * 1000) {
      this.sessions.delete(token);
      return null;
    }
    return session;
  }

  rateLimited(key) {
    const now = Date.now();
    const recent = (this.rate.get(key) || []).filter(at => now - at < RATE_WINDOW_MS);
    recent.push(now);
    this.rate.set(key, recent);
    return recent.length > RATE_MAX_MESSAGES;
  }
}

function publicMessages(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter(row => !row.private && textMessage(row) && cleanText(row.content))
    .map(row => ({
      id: row.id,
      role: row.message_type === 0 ? 'user' : 'agent',
      content: cleanText(row.content),
      created_at: row.created_at,
    }));
}

function textMessage(row) {
  return row.content_type === undefined || row.content_type === 'text' || row.content_type === 0;
}

function normalizeLocale(value) {
  const locale = String(value || 'es').toLowerCase().split('-')[0];
  return ['es', 'en', 'ar', 'zh', 'ru', 'it'].includes(locale) ? locale : null;
}

function isGreeting(content) {
  return /^(hola|hello|hi|hey|buenas|buen[oa]s (dias|tardes|noches)|saludos|que tal)[\s!.,¿?]*$/i.test(cleanText(content));
}

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 20);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}
