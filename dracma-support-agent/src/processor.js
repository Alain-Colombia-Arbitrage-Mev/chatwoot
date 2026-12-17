import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { ChatwootClient } from './chatwootClient.js';
import { EmailSupportProcessor, isEmailWebhook } from './emailSupport.js';
import {
  buildKnowledgeAck,
  buildKnowledgePayload,
  isKnowledgeCommandWebhook,
  parseKnowledgeCommand,
  tutorialUrl,
} from './knowledgeCommand.js';
import {
  cardKnowledge,
  detectLanguage,
  depositIncidentAnswer,
  isActivationIntent,
  isCardShippingQuestion,
  isDepositIncident,
  isPersonalCardShippingQuestion,
  isPriceQuestion,
  isProductInquiry,
  normalizeIntentText,
  priceAnswer,
  salesFollowup,
  shippingAnswer,
} from './productKnowledge.js';
import { matchPublicFaq, publicFaqKnowledge } from './publicFaqs.js';
import { MemoryStore } from './memoryStore.js';
import { buildUnansweredNote, shouldRecordUnanswered, unansweredLabel } from './answerLearning.js';
import { buildRoutingNote, ConversationRouter } from './conversationRouter.js';
import {
  buildResolutionMemoryChunks,
  fetchConversationMessages,
  getWebhookAccountId,
  getWebhookConversationId,
  isResolvedConversationWebhook,
  normalizeSupportTriage,
} from './resolutionMemory.js';
import { SupportBrain } from './supportBrain.js';
import { TicketManager } from './ticketManager.js';
import {
  buildNote,
  buildSupportPrompt,
  classifySupportText,
  cleanText,
  normalizeCustomerCopy,
  shouldProcessWebhook,
  redactPromptSensitiveText,
} from './triage.js';

const MEDIA_TYPES = new Map([['image', 'imagen'], ['audio', 'audio'], ['video', 'video']]);

function startedAt() {
  return performance.now();
}

function elapsedSince(start) {
  return Math.max(0, Math.round(performance.now() - start));
}


function incomingMediaTypes(payload) {
  if (payload?.event !== 'message_created' || payload.private === true || payload.message_type !== 'incoming') return [];
  if (!Array.isArray(payload.attachments)) return [];
  return Array.from(new Set(payload.attachments.map(attachment => MEDIA_TYPES.get(attachment?.file_type)).filter(Boolean)));
}

function isSensitiveTriage(triage) {
  return triage.priority === 'urgent' || ['auth', 'payments', 'tree', 'account', 'withdrawals'].includes(triage.category);
}

export function buildHandoffAcknowledgement(content, crmTicket, crmTicketError = '', triage = {}) {
  const language = detectLanguage(content);
  const ticketNumber = crmTicket?.displayId || crmTicket?.display_id || crmTicket?.id || '';
  if (triage.category === 'auth') {
    if (language === 'en') {
      return ticketNumber
        ? [
            'We received your access request. For your security, never share passwords or OTP codes; our team will never ask for them.',
            `We created urgent ticket **#${ticketNumber}** and will review your login or verification case.`,
            'Please keep this conversation open and share only the email or phone on the account, the approximate time and the error message.',
          ].join('\n\n')
        : [
            'We received your access request. For your security, never share passwords or OTP codes; our team will never ask for them.',
            'We registered your case for an urgent review and will contact you through this conversation.',
          ].join('\n\n');
    }
    return ticketNumber
      ? [
          'Recibimos tu solicitud de acceso. Por seguridad, no compartas contraseñas ni códigos OTP; nuestro equipo nunca te los pedirá.',
          `Creamos el ticket urgente **#${ticketNumber}** y revisaremos tu caso de login o verificación.`,
          'Mantén esta conversación abierta y comparte solo el correo o teléfono de la cuenta, la hora aproximada y el mensaje de error.',
        ].join('\n\n')
      : [
          'Recibimos tu solicitud de acceso. Por seguridad, no compartas contraseñas ni códigos OTP; nuestro equipo nunca te los pedirá.',
          'Registramos tu caso para revisión urgente y te contactaremos por esta misma conversación.',
        ].join('\n\n');
  }
  if (language === 'en') {
    if (ticketNumber) {
      return [
        `Thank you for contacting Dracma Support. We received your request and confirmed that it requires a personalized operational review.`,
        `We have sent your case to our specialized team and created ticket **#${ticketNumber}**.`,
        `We will contact you through this same conversation to request any additional details needed for a complete review.`,
      ].join('\n\n');
    }
    return [
      `Thank you for contacting Dracma Support. Your request requires a personalized review by our specialized team.`,
      `We have registered your case and will contact you through this same conversation as soon as the review begins.`,
    ].join('\n\n');
  }
  if (ticketNumber) {
    return [
      `Gracias por comunicarte con el equipo de soporte de Dracma. Recibimos tu solicitud y confirmamos que requiere una revisión operativa personalizada.`,
      `Hemos enviado tu caso a nuestro equipo especializado y generado el ticket **#${ticketNumber}**.`,
      `Continuaremos por esta misma conversación y te solicitaremos cualquier dato adicional necesario para completar una revisión adecuada.`,
    ].join('\n\n');
  }
  return [
    `Gracias por comunicarte con el equipo de soporte de Dracma. Tu solicitud requiere una revisión personalizada por parte de nuestro equipo especializado.`,
    `Hemos registrado tu caso. Continuaremos por esta misma conversación tan pronto como comience la revisión.`,
  ].join('\n\n');
}

function tutorialVideoCopy(language, title = '') {
  const fallback = language === 'en'
    ? 'Tutorial: Dracma card and wallet'
    : 'Tutorial: tarjeta y billetera Dracma';
  return {
    video_title: title || fallback,
    video_hint: language === 'en'
      ? 'Press play to watch the step-by-step guide.'
      : 'Presiona play para ver el paso a paso.'
  };
}

function deterministicReply(payload, triage) {
  if (isSensitiveTriage(triage)) return null;

  let reply = null;
  if (isCardShippingQuestion(payload.content)) {
    const language = detectLanguage(payload.content);
    reply = {
      answer: shippingAnswer(language),
      escalate: false,
      sources: [{ title: language === 'en' ? 'Official Dracma delivery guidance' : 'Información oficial de entrega Dracma' }]
    };
  } else if (isPriceQuestion(payload.content)) {
    const answer = priceAnswer(payload.content, detectLanguage(payload.content));
    reply = answer
      ? { answer, escalate: false, sources: [{ title: detectLanguage(payload.content) === 'en' ? 'Official Dracma card pricing' : 'Precios oficiales de tarjetas Dracma' }] }
      : null;
  } else {
    const publicFaq = matchPublicFaq(payload.content);
    if (publicFaq) {
      reply = {
        answer: publicFaq.answer,
        escalate: false,
        sources: [{ title: publicFaq.title }],
        ...(publicFaq.video ? {
          video_url: publicFaq.video,
          ...tutorialVideoCopy(publicFaq.language, publicFaq.title)
        } : {})
      };
    }
  }

  return reply && { ...reply, direct: true };
}

export class WebhookProcessor {
  constructor(config, deps = {}) {
    this.config = config;
    this.chatwoot = deps.chatwoot || new ChatwootClient(config.chatwoot);
    this.supportBrain = deps.supportBrain || new SupportBrain(config.support);
    this.memory = deps.memory || new MemoryStore(config.memory);
    this.tickets = deps.tickets || new TicketManager(config, { chatwoot: this.chatwoot });
    this.emailReadChatwoot =
      deps.emailReadChatwoot ||
      new ChatwootClient({
        ...config.chatwoot,
        apiAccessToken:
          config.chatwoot.supportApiAccessToken || config.chatwoot.apiAccessToken,
      });
    this.emailSupport = deps.emailSupport || new EmailSupportProcessor(config.emailSupport, {
      chatwoot: this.chatwoot,
      readChatwoot: this.emailReadChatwoot,
      memory: this.memory,
      supportBrain: this.supportBrain,
      tickets: config.tickets
    });
    this.router =
      deps.router ||
      new ConversationRouter(
        {
          ...(config.routing || {}),
          priorityTeamMap:
            config.routing?.priorityTeamMap || config.chatwoot?.teamMap || {},
        },
        { chatwoot: this.chatwoot }
      );
  }

  async process(payload, deliveryId = '') {
    const started = startedAt();
    const timings = {};
    if (this.supportBrain) {
      this.supportBrain.lastSelection = null;
      this.supportBrain.lastSelectionFailure = '';
    }
    if (this.memory) this.memory.lastReadFailure = null;
    const { pilotAccountId, pilotInboxIds = [] } = this.config.chatwoot;
    const pilot = pilotInboxIds.length > 0;
    if (isEmailWebhook(payload)) return this.emailSupport.process(payload);
    if (pilot) {
      const inboxId = payload?.inbox?.id ?? payload?.conversation?.inbox_id ?? payload?.inbox_id;
      if (getWebhookAccountId(payload) !== pilotAccountId || !pilotInboxIds.includes(Number(inboxId))) {
        return { status: 'ignored', reason: 'outside_pilot_inbox' };
      }
      if (isKnowledgeCommandWebhook(payload) && (payload.sender?.type !== 'user' || payload.message_type !== 'outgoing')) {
        return { status: 'ignored', reason: 'pilot_knowledge_requires_agent' };
      }
    }
    if (isKnowledgeCommandWebhook(payload))
      return this.processKnowledgeCommand(payload, deliveryId);
    if (isResolvedConversationWebhook(payload))
      return this.processResolvedConversation(payload, deliveryId);
    const mediaTypes = pilot ? incomingMediaTypes(payload) : [];
    const media = mediaTypes.length > 0;
    if (!media && !shouldProcessWebhook(payload)) return { status: 'ignored' };

    const depositIncident = pilot && !media && isDepositIncident(payload.content);
    const cardShippingQuestion = pilot && !media && isCardShippingQuestion(payload.content);
    const cardShippingHumanReview =
      cardShippingQuestion && isPersonalCardShippingQuestion(payload.content);
    const cardShippingAnswer = cardShippingQuestion && !cardShippingHumanReview;
    const classified = classifySupportText(payload.content);
    if (!media && !classified.support && (!pilot || classified.reason === 'filtered_non_support')) {
      return { status: 'ignored', reason: classified.reason };
    }
    const triage = classified.support ? classified : { ...classified, support: true, category: 'general', priority: 'normal' };
    const priceQuestion = pilot && !media && !depositIncident && !cardShippingQuestion && triage.priority !== 'urgent' && isPriceQuestion(payload.content);
    const sales = pilot && !media && !depositIncident && !cardShippingQuestion && triage.priority !== 'urgent' && isProductInquiry(payload.content);
    if (depositIncident) {
      triage.category = 'payments';
      triage.priority = 'urgent';
      triage.reason = 'deposit_incident';
    } else if (cardShippingHumanReview) {
      triage.category = 'delivery';
      triage.priority = 'normal';
      triage.reason = 'card_shipping_requires_human';
    } else if (cardShippingAnswer) {
      triage.category = 'delivery';
      triage.priority = 'normal';
      triage.reason = 'card_shipping_answer';
    } else if (priceQuestion) {
      triage.category = 'sales';
      triage.priority = 'normal';
      triage.reason = 'card_price_inquiry';
    } else if (sales) {
      triage.category = 'sales';
      triage.priority = 'normal';
      triage.reason = 'product_inquiry';
    }

    const accountId = payload.account?.id;
    const conversationId = payload.conversation?.id;
    if (!accountId || !conversationId) {
      return { status: 'ignored', reason: 'missing_chatwoot_context' };
    }

    if (media && !payload.id) return { status: 'ignored', reason: 'missing_message_id' };
    const idempotencyKey = media
      ? `${payload.event}:${payload.id}:media`
      : `${payload.event}:${payload.id || ''}:${deliveryId || 'no-delivery'}`;
    const marker = `MB-AI-ID: ${idempotencyKey}`;
    if (
      await this.chatwoot
        .hasNoteMarker(accountId, conversationId, marker)
        .catch(() => false)
    ) {
      return { status: 'duplicate' };
    }

    let relatedMemories = [];
    let supportResult;
    if (media) {
      supportResult = {
        answer: `Se recibió material adjunto (${mediaTypes.join(', ')}). Revisar los archivos en esta conversación.`,
        escalate: true,
        kind: 'media_review',
        sources: []
      };
    } else if (depositIncident) {
      supportResult = {
        answer: depositIncidentAnswer(detectLanguage(payload.content)),
        escalate: true,
        kind: 'deposit_incident',
        sources: []
      };
    } else if (cardShippingHumanReview) {
      supportResult = {
        answer: 'La consulta sobre el tiempo de envío o entrega de la tarjeta requiere atención de una persona del equipo de soporte.',
        escalate: true,
        kind: 'delivery_review',
        sources: []
      };
    } else if (pilot) {
      const replyStart = startedAt();
      supportResult = deterministicReply(payload, triage);
      if (!supportResult && isSensitiveTriage(triage)) {
        supportResult = await this.groundedChatReply(payload, triage, []);
      } else if (!supportResult) {
        const memoryStart = startedAt();
        const [memoriesResult, approvedResult] = await Promise.allSettled([
          this.memory.related(payload),
          this.memory.approvedKnowledge(payload),
        ]);
        relatedMemories = memoriesResult.status === 'fulfilled' ? memoriesResult.value : [];
        const approved = approvedResult.status === 'fulfilled' ? approvedResult.value : [];
        if (memoriesResult.status === 'rejected') {
          console.warn(JSON.stringify({
            level: 'warn',
            msg: 'support_chat_memory_read_failed',
            conversationId,
            messageId: payload.id,
            error: memoriesResult.reason?.message || 'unknown_error',
          }));
        }
        if (approvedResult.status === 'rejected') {
          this.memory.lastReadFailure = {
            reason: 'qdrant_read_failed',
            error: approvedResult.reason?.message || 'unknown_error',
          };
          console.warn(JSON.stringify({
            level: 'warn',
            msg: 'support_memory_read_failed',
            conversationId,
            messageId: payload.id,
            ...this.memory.lastReadFailure,
          }));
        }
        timings.memory_lookup_ms = elapsedSince(memoryStart);
        supportResult = this.directShortlistReply(payload, triage, approved, relatedMemories)
          || await this.groundedChatReply(payload, triage, relatedMemories, approved);
      }
      timings.reply_selection_ms = elapsedSince(replyStart);
    } else {
      const relatedMemoriesStart = startedAt();
      relatedMemories = await this.memory.related(payload).catch(() => []);
      timings.memory_lookup_ms = elapsedSince(relatedMemoriesStart);
      supportResult = await this.supportBrain.ask(buildSupportPrompt(payload, triage, relatedMemories), payload.sender?.email);
    }
    const unanswered = supportResult.kind === 'unanswered';
    const ticketId = supportResult.escalate && this.config.tickets?.enabled ? conversationId : undefined;
    const labels = this.labelsFor(triage, supportResult);
    supportResult = {
      ...supportResult,
      answer: normalizeCustomerCopy(supportResult.answer),
    };
    const shouldPublicReply =
      this.config.chatwoot.publicReplies &&
      (supportResult.escalate !== true || supportResult.kind === 'deposit_incident');
    let crmTicket = null;
    let crmTicketError = '';
    if (unanswered) {
      try {
        crmTicket = await this.createUnansweredCrmTicket({ payload, triage, supportResult, idempotencyKey });
      } catch (error) {
        crmTicketError = error.message;
        console.warn(JSON.stringify({
          level: 'warn',
          msg: 'support_crm_ticket_failed',
          conversationId,
          messageId: payload.id,
          error: error.message,
        }));
      }
    }
    const handoffAcknowledgement = unanswered
      ? buildHandoffAcknowledgement(payload.content, crmTicket, crmTicketError, triage)
      : null;
    const shouldSendHandoffAcknowledgement =
      Boolean(handoffAcknowledgement) && this.config.chatwoot.publicReplies;
    if (shouldPublicReply && supportResult.direct === true) {
      const replyStart = startedAt();
      await this.sendPublicReply(accountId, conversationId, payload, supportResult);
      timings.public_reply_ms = elapsedSince(replyStart);
      timings.total_ms = elapsedSince(started);
      this.logTiming(payload, timings, 'fast_public_reply');
      this.finishAfterPublicReply({
        accountId,
        conversationId,
        payload,
        triage,
        supportResult,
        labels,
      });
      return {
        status: 'public_reply_created',
        triage,
        routing: null,
        memoryStored: 'queued',
        timing: timings,
        ...(ticketId ? { ticketId } : {}),
      };
    }
    if (ticketId) {
      const prefix = this.config.tickets.labelPrefix;
      labels.push(prefix, `${prefix}_escalated`);
      await this.chatwoot.addLabels(accountId, conversationId, labels);
    } else {
      await this.chatwoot.addLabels(accountId, conversationId, labels).catch(() => null);
    }
    await this.chatwoot
      .setPriority(accountId, conversationId, triage.priority)
      .catch(() => null);
    if (supportResult.escalate && this.config.chatwoot.openOnEscalate) {
      await this.chatwoot
        .openConversation(accountId, conversationId)
        .catch(() => null);
    }
    const routing = !pilot || supportResult.escalate
      ? await this.routeConversation({ accountId, conversationId, payload, triage, supportResult, labels })
      : null;
    const note = buildNote({
      notePrefix: this.config.chatwoot.notePrefix,
      supportResult,
      triage,
      relatedMemories,
      idempotencyKey,
      routingNote: [
        routing ? buildRoutingNote(routing) : '',
        crmTicket ? `Ticket CRM: #${crmTicket.displayId} (conversación ${crmTicket.id})` : '',
        crmTicketError ? `Ticket CRM no creado: ${crmTicketError}` : '',
      ].filter(Boolean).join('\n'),
    });

    if (shouldPublicReply) {
      await this.sendPublicReply(accountId, conversationId, payload, supportResult);
    } else if (shouldSendHandoffAcknowledgement) {
      await this.chatwoot.createMessage(accountId, conversationId, {
        content: handoffAcknowledgement,
        privateMessage: false,
        sourceId: `mb-ai-handoff-${payload.id}`,
      });
    }

    await this.chatwoot.createMessage(accountId, conversationId, {
      content: note,
      privateMessage: true,
      sourceId: `mb-ai-note-${payload.id}`,
    });

    if (!media && supportResult.kind === 'unanswered' && shouldRecordUnanswered({ payload, supportResult, publicReply: false })) {
      await this.chatwoot
        .addLabels(accountId, conversationId, [unansweredLabel(this.config.chatwoot.labelPrefix)])
        .catch(() => null);
      await this.chatwoot
        .createMessage(accountId, conversationId, {
          content: buildUnansweredNote({
            payload,
            supportResult,
            conversationId,
            notePrefix: this.config.chatwoot.notePrefix,
          }),
          privateMessage: true,
          sourceId: `mb-ai-unanswered-${payload.id}`,
        })
        .catch(() => null);
    }

    const publicReplyCreated = shouldPublicReply || shouldSendHandoffAcknowledgement;
    const memoryResult = publicReplyCreated ? supportResult : { escalate: supportResult.escalate };
    const memoryStoreStart = startedAt();
    const memoryStored = !media
      ? await this.memory.store(payload, triage, memoryResult).catch(() => false)
      : false;
    timings.memory_store_ms = elapsedSince(memoryStoreStart);
    timings.total_ms = elapsedSince(started);
    this.logTiming(payload, timings, publicReplyCreated ? 'public_reply' : 'private_note');
    return {
      status: publicReplyCreated
        ? 'public_reply_created'
        : 'private_note_created',
      ...(shouldSendHandoffAcknowledgement ? { publicAcknowledgement: true } : {}),
      triage,
      routing,
      memoryStored,
      timing: timings,
      ...(supportResult.diagnostics ? { diagnostics: supportResult.diagnostics } : {}),
      ...(ticketId ? { ticketId } : {}),
      ...(crmTicket ? { crmTicket } : {}),
      ...(crmTicketError ? { crmTicketError } : {}),
    };
  }

  ticketLedgerPath() {
    return this.config.tickets?.ledgerFile || this.config.chatwoot?.ticketLedgerFile || '/app/data/crm-tickets.json';
  }

  readTicketLedger() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.ticketLedgerPath(), 'utf8'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  ticketLedgerKey(payload, idempotencyKey) {
    return `${payload.account?.id || ''}:${idempotencyKey}`;
  }

  writeTicketLedger(ledger) {
    const target = this.ticketLedgerPath();
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    const temp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(ledger, null, 2), { mode: 0o600 });
    fs.renameSync(temp, target);
  }

  async createUnansweredCrmTicket({ payload, triage, supportResult, idempotencyKey }) {
    const ticketConfig = this.config.tickets || {};
    if (!ticketConfig.enabled || !ticketConfig.autoCreate) return null;
    if (!ticketConfig.accountId || !ticketConfig.inboxId) {
      throw new Error('automatic CRM ticket requires SUPPORT_TICKET_ACCOUNT_ID and SUPPORT_TICKET_INBOX_ID');
    }
    const sender = payload.sender || payload.conversation?.meta?.sender || {};
    const conversationId = payload.conversation?.id;
    const question = normalizeCustomerCopy(payload.content).slice(0, this.config.tickets.maxContentChars || 8000);
    const subject = `Consulta sin respuesta #${conversationId}`;
    const sourceId = `mb-auto-ticket-${payload.account?.id || ''}-${payload.id || ''}`;
    const ledger = this.readTicketLedger();
    const ledgerKey = this.ticketLedgerKey(payload, idempotencyKey);
    if (ledger[ledgerKey]?.id && (!ticketConfig.emailRecipient || ledger[ledgerKey].emailSentAt)) {
      return {
        id: Number(ledger[ledgerKey].id),
        displayId: ledger[ledgerKey].displayId || ledger[ledgerKey].id,
        emailRecipient: ledger[ledgerKey].emailRecipient || ticketConfig.emailRecipient || '',
        emailSent: Boolean(ledger[ledgerKey].emailSentAt),
        existing: true,
      };
    }
    const result = ledger[ledgerKey]?.id
      ? { ticket: { id: ledger[ledgerKey].id, display_id: ledger[ledgerKey].displayId || ledger[ledgerKey].id } }
      : await this.tickets.create({
      account_id: ticketConfig.accountId,
      inbox_id: ticketConfig.inboxId,
      publicInboxIdentifier: ticketConfig.publicInboxIdentifier,
      source_id: sourceId,
      source_conversation_id: conversationId,
      contact: {
        name: sender.name || sender.email || sender.phone_number || `Visitante ${sender.id || ''}`,
        email: sender.email,
        phone_number: sender.phone_number,
        identifier: sender.identifier || sender.id,
        custom_attributes: sender.custom_attributes,
      },
      subject,
      content: question,
      category: ticketConfig.defaultCategory || 'sin_respuesta',
      priority: triage.priority === 'urgent' ? 'urgent' : (ticketConfig.defaultPriority || 'high'),
      labels: [
        `${ticketConfig.labelPrefix || 'dracma_ticket'}_unanswered`,
        `${ticketConfig.labelPrefix || 'dracma_ticket'}_ai_handoff`,
      ],
      note: [
        `Ticket creado automaticamente porque el agente no encontro una respuesta aprobada.`,
        `Conversacion origen: ${conversationId}`,
        `Mensaje origen: ${payload.id}`,
        `Categoria detectada: ${triage.category}`,
        `Prioridad detectada: ${triage.priority}`,
        `Clave de mensaje: ${idempotencyKey}`,
        `MB-CRM-TICKET: ${idempotencyKey}`,
      ].join('\n'),
    });
    const createdId = Number(result?.ticket?.id);
    if (!createdId) throw new Error('automatic CRM ticket returned without an id');
    ledger[ledgerKey] = {
      id: createdId,
      displayId: result.ticket.display_id || createdId,
      sourceConversationId: conversationId,
      sourceMessageId: payload.id,
      createdAt: new Date().toISOString(),
    };
    this.writeTicketLedger(ledger);

    let emailSent = false;
    let emailError = '';
    if (ticketConfig.emailRecipient) {
      try {
        await this.chatwoot.sendTranscript(ticketConfig.accountId, createdId, ticketConfig.emailRecipient);
        ledger[ledgerKey].emailRecipient = ticketConfig.emailRecipient;
        ledger[ledgerKey].emailSentAt = new Date().toISOString();
        this.writeTicketLedger(ledger);
        emailSent = true;
      } catch (error) {
        emailError = error.message;
        console.warn(JSON.stringify({
          level: 'warn',
          msg: 'support_crm_ticket_email_failed',
          conversationId,
          ticketConversationId: createdId,
          email: ticketConfig.emailRecipient,
          error: error.message,
        }));
      }
    }

    await Promise.allSettled([
      this.chatwoot.createMessage(payload.account.id, conversationId, {
        content: [
          `**Ticket CRM creado automáticamente: #${result.ticket.display_id || createdId}**`,
          `Conversación del ticket: ${createdId}`,
          `Motivo: no había respuesta aprobada para la consulta.`,
          emailSent ? `Notificación enviada a ${ticketConfig.emailRecipient}.` : emailError ? `No se envió el correo: ${emailError}` : '',
          `MB-CRM-TICKET: ${idempotencyKey}`,
        ].join('\n'),
        privateMessage: true,
        sourceId: `mb-ai-crm-ticket-${payload.id}`,
      }),
      this.chatwoot.updateConversationCustomAttributes(payload.account.id, conversationId, {
        support_crm_ticket_id: createdId,
        support_crm_ticket_display_id: result.ticket.display_id || createdId,
        support_crm_ticket_created_at: new Date().toISOString(),
        support_crm_ticket_reason: supportResult.answer,
        support_crm_ticket_email: ticketConfig.emailRecipient || '',
        support_crm_ticket_email_sent: emailSent,
        support_crm_ticket_email_error: emailError || null,
      }),
    ]);
    return {
      id: createdId,
      displayId: result.ticket.display_id || createdId,
      emailRecipient: ticketConfig.emailRecipient || '',
      emailSent,
      ...(emailError ? { emailError } : {}),
    };
  }

  finishAfterPublicReply(context) {
    this.enrichAfterPublicReply(context).catch(() => {});
  }

  async enrichAfterPublicReply({
    accountId,
    conversationId,
    payload,
    triage,
    supportResult,
    labels,
  }) {
    const backgroundStart = startedAt();
    const results = await Promise.allSettled([
      this.chatwoot.addLabels(accountId, conversationId, labels),
      this.chatwoot.setPriority(accountId, conversationId, triage.priority),
      this.memory.store(payload, triage, supportResult),
    ]);
    this.logTiming(payload, {
      background_enrichment_ms: elapsedSince(backgroundStart),
      background_failures: results.filter(result => result.status === 'rejected').length,
    }, 'background_enrichment');
  }

  logTiming(payload, timings, outcome) {
    if (String(this.config.env || '').toLowerCase() === 'test') return;
    console.log(JSON.stringify({
      level: 'info',
      msg: 'support_message_timing',
      outcome,
      messageId: payload?.id,
      conversationId: payload?.conversation?.id,
      ...timings,
    }));
  }

  directShortlistReply(payload, triage, hits, history) {
    const candidates = hits.filter(hit =>
      ['es', 'en'].includes(hit.payload?.kb_language) && hit.payload.kb_answer &&
      Number.isFinite(hit.rerank_score) && hit.rerank_score >= this.config.knowledge.chatMinRelevance
    ).filter(hit => triage.category !== 'sales' || hit.payload.kb_tags?.includes('ventas'));
    const shortlist = candidates.slice(0, 5);
    const match = shortlist.length === 1
      ? shortlist[0]
      : shortlist.find(hit => hit.payload.kb_title && history.some(memory =>
          String(memory.payload?.summary || memory.payload?.content || '').includes(hit.payload.kb_title)
        ));
    return match ? this.replyFromKnowledge(match, payload, triage) : null;
  }

  replyFromKnowledge(selected, payload, triage) {
    const { kb_answer, kb_video_key, kb_video_url, kb_title, kb_language } = selected.payload;
    const answer = normalizeCustomerCopy(kb_answer).slice(0, 3000);
    if (!answer) return null;

    const videoUrl = kb_video_url || tutorialUrl(this.config.knowledge.tutorialOrigin, kb_video_key);
    const videoIntro = kb_language === 'en' ? 'Watch this' : 'Abre este';
    const response = videoUrl ? `${answer} ${videoIntro} [video tutorial](${videoUrl}).` : answer;
    const commercial = triage.category === 'sales' || isProductInquiry(payload.content);
    const product = /físic|physical|atm|cajero|presencial/i.test(`${kb_title} ${kb_answer}`) ? 'physical' : 'virtual';
    const hasCta = /app\.dracma\.club/i.test(response);
    return {
      answer: commercial && !hasCta
        ? `${response}\n\n${salesFollowup(kb_language, {
            activation: isActivationIntent(payload.content),
            product,
          })}`
        : response,
      escalate: false,
      direct: true,
      video_url: videoUrl || null,
      ...(videoUrl ? tutorialVideoCopy(kb_language, kb_title) : {}),
      sources: kb_title ? [{ title: kb_title }] : []
    };
  }

  async videoAttachments(videoUrl) {
    if (!videoUrl) return [];
    if (String(this.config.env || '').toLowerCase() === 'test') return [];
    let parsed;
    try { parsed = new URL(videoUrl); } catch { return []; }
    const tutorialOrigin = this.config.knowledge?.tutorialOrigin;
    const allowedHost = parsed.hostname === 'tutorial.dracma.club'
      || (tutorialOrigin && parsed.origin === new URL(tutorialOrigin).origin);
    if (!allowedHost) return [];
    if (this.videoAttachmentCache?.url === videoUrl) return [this.videoAttachmentCache];

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(videoUrl, { signal: controller.signal });
      if (!response.ok) throw new Error(`video download failed: ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      const filename = decodeURIComponent(new URL(videoUrl).pathname.split('/').pop() || 'video.mp4');
      this.videoAttachmentCache = {
        url: videoUrl,
        filename,
        contentType: response.headers.get('content-type') || 'video/mp4',
        data
      };
      return [this.videoAttachmentCache];
    } catch (error) {
      console.warn(JSON.stringify({
        level: 'warn',
        msg: 'support_video_attachment_failed',
        error: error.message,
      }));
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  async sendPublicReply(accountId, conversationId, payload, supportResult) {
    let attachments = await this.videoAttachments(supportResult.video_url);
    const videoAttributes = supportResult.video_url
      ? {
          autoplay_video: true,
          video_url: supportResult.video_url,
          ...(supportResult.video_title ? { video_title: supportResult.video_title } : {}),
          ...(supportResult.video_hint ? { video_hint: supportResult.video_hint } : {})
        }
      : undefined;

    if (attachments.length) {
      try {
        await this.chatwoot.createMessage(accountId, conversationId, {
          content: '',
          privateMessage: false,
          sourceId: `mb-ai-video-${payload.id}`,
          contentAttributes: videoAttributes,
          attachments
        });
      } catch (error) {
        console.warn(JSON.stringify({
          level: 'warn',
          msg: 'support_video_message_failed',
          conversationId,
          messageId: payload.id,
          error: error.message,
        }));
        attachments = [];
      }
    }

    return this.chatwoot.createMessage(accountId, conversationId, {
      content: normalizeCustomerCopy(supportResult.answer),
      privateMessage: false,
      sourceId: `mb-ai-public-${payload.id}`,
      contentAttributes: attachments.length ? undefined : videoAttributes
    });
  }

  async groundedChatReply(payload, triage, history, approvedHits = null) {
    if (triage.priority === 'urgent' || ['auth', 'payments', 'tree', 'account', 'withdrawals'].includes(triage.category)) return this.escalation('sensitive_category');

    // Card request answers carry the official tutorial video. Return them
    // directly so the customer gets the video even when the LLM selector would
    // otherwise choose a generic memory or an older FAQ.
    const videoFaq = publicFaqKnowledge(payload.content)
      .find(hit => hit.payload?.kb_video_key);
    if (videoFaq) {
      return this.replyFromKnowledge(videoFaq, payload, triage)
        || this.escalation('approved_knowledge_empty');
    }

    let hits = approvedHits;
    if (!hits) {
      try {
        hits = await this.memory.approvedKnowledge(payload);
      } catch (error) {
        const memoryReadFailure = { reason: 'qdrant_read_failed', error: error.message };
        this.memory.lastReadFailure = memoryReadFailure;
        console.warn(JSON.stringify({ level: 'warn', msg: 'support_memory_read_failed', conversationId: payload?.conversation?.id, messageId: payload?.id, ...memoryReadFailure }));
        hits = [];
      }
    }
    const candidates = hits.filter(hit =>
      ['es', 'en'].includes(hit.payload?.kb_language) && hit.payload.kb_answer &&
      Number.isFinite(hit.rerank_score) && hit.rerank_score >= this.config.knowledge.chatMinRelevance
    ).filter(hit => triage.category !== 'sales' || hit.payload.kb_tags?.includes('ventas'));
    if (triage.category === 'sales') candidates.push(...cardKnowledge(payload.content), ...publicFaqKnowledge(payload.content));
    const shortlist = candidates.slice(0, 5);
    if (!shortlist.length) return this.escalation('approved_knowledge_not_found');

    const selected = await this.supportBrain.selectChatKnowledge(payload.content, shortlist, history).catch(error => {
      console.warn(JSON.stringify({ level: 'warn', msg: 'support_memory_selection_failed', conversationId: payload?.conversation?.id, messageId: payload?.id, error: error.message }));
      return null;
    });
    if (!shortlist.includes(selected)) return this.escalation(this.supportBrain.lastSelectionFailure || 'approved_knowledge_not_selected');
    const salesIntent = triage.category === 'sales' || isProductInquiry(payload.content);
    const prefersVirtual = /\b(?:virtual|virtuales|online|en linea|inmediat|rapido|hoy)\b/.test(normalizeIntentText(payload.content));
    const composed = this.config.knowledge.composeEnabled !== false && typeof this.supportBrain.composeKnowledgeAnswer === 'function'
      ? await this.supportBrain.composeKnowledgeAnswer(
          { question: payload.content, history, sales: salesIntent, preferPhysical: !prefersVirtual },
          shortlist,
          { language: selected.payload.kb_language, minConfidence: this.config.knowledge.composeMinConfidence }
        ).catch(error => {
          console.warn(JSON.stringify({ level: 'warn', msg: 'support_compose_failed', conversationId: payload?.conversation?.id, messageId: payload?.id, error: error.message }));
          return null;
        })
      : null;
    if (composed && composed.answer) return this.replyFromComposition(composed, payload, triage);
    return this.replyFromKnowledge(selected, payload, triage) || this.escalation('approved_knowledge_empty');
  }

  replyFromComposition(composed, payload, triage) {
    const commercial = triage.category === 'sales' || isProductInquiry(payload.content);
    const hasCta = /app\.dracma\.club/i.test(composed.answer);
    const answer = commercial && !hasCta
      ? `${composed.answer}\n\n${salesFollowup(composed.language, {
          activation: isActivationIntent(payload.content),
          product: composed.recommendedProduct || 'physical'
        })}`
      : composed.answer;
    return {
      answer: normalizeCustomerCopy(answer),
      escalate: false,
      direct: true,
      sources: composed.sources
    };
  }

  escalation(reason) {
    const memoryRead = this.memory.lastReadFailure || null;
    const effectiveReason = reason !== 'sensitive_category' && memoryRead?.reason
      ? memoryRead.reason
      : reason;
    return {
      answer: 'No hay una respuesta aprobada para este caso; revisar manualmente.',
      escalate: true,
      sources: [],
      kind: 'unanswered',
      reason: effectiveReason,
      diagnostics: {
        reason: effectiveReason,
        ...(memoryRead ? { memory_read: memoryRead } : {}),
        ...(this.supportBrain.lastSelection ? { selection: this.supportBrain.lastSelection } : {})
      }
    };
  }

  async routeConversation({
    accountId,
    conversationId,
    payload,
    triage,
    supportResult,
    labels,
  }) {
    if (!this.router) return null;
    const routing = await this.router
      .route({
        accountId,
        conversationId,
        payload,
        triage,
        supportResult,
        labels,
      })
      .catch(error => {
        console.warn(JSON.stringify({
          level: 'warn',
          msg: 'support_route_failed',
          conversationId,
          error: error.message,
        }));
        return null;
      });

    if (routing) {
      await this.router
        .apply(accountId, conversationId, routing, { triage, supportResult })
        .catch(error => {
          console.warn(JSON.stringify({
            level: 'warn',
            msg: 'support_route_apply_failed',
            conversationId,
            error: error.message,
          }));
        });
    }

    return routing;
  }

  async processResolvedConversation(payload, deliveryId = '') {
    if (this.config.resolutionMemory?.enabled === false)
      return { status: 'ignored', reason: 'resolution_memory_disabled' };

    const accountId = getWebhookAccountId(payload);
    const conversationId = getWebhookConversationId(payload);
    if (!accountId || !conversationId) {
      return { status: 'ignored', reason: 'missing_chatwoot_context' };
    }

    const maxMessages = this.config.resolutionMemory?.maxMessages || 150;
    const fetchedMessages = await fetchConversationMessages(
      this.chatwoot,
      accountId,
      conversationId,
      maxMessages
    ).catch(() => []);
    const chunks = buildResolutionMemoryChunks({
      payload,
      accountId,
      conversationId,
      messages: fetchedMessages,
      opts: {
        includePrivate: this.config.resolutionMemory?.includePrivate === true,
        chunkMaxChars: this.config.resolutionMemory?.chunkMaxChars || 3500,
      },
    });
    if (chunks.length === 0)
      return { status: 'ignored', reason: 'empty_resolution' };

    let stored = 0;
    for (const chunk of chunks) {
      const triage = normalizeSupportTriage(classifySupportText(chunk.content));
      const ok = await this.memory
        .store(chunk.payload, triage, {
          answer: chunk.summary,
          escalate: false,
          sources: [],
        })
        .catch(() => false);
      if (ok) stored += 1;
    }

    if (stored > 0) {
      await this.chatwoot
        .addLabels(accountId, conversationId, [
          `${this.config.chatwoot.labelPrefix}_memory_trained`,
        ])
        .catch(() => null);
    }

    return {
      status:
        stored > 0 ? 'resolution_memory_stored' : 'resolution_memory_failed',
      chunks: chunks.length,
      stored,
      delivery_id: deliveryId || undefined,
    };
  }

  async processKnowledgeCommand(payload, deliveryId = '') {
    if (this.config.knowledge?.enabled === false)
      return { status: 'ignored', reason: 'knowledge_commands_disabled' };

    const accountId = payload.account?.id;
    const conversationId = payload.conversation?.id;
    if (!accountId || !conversationId) {
      return { status: 'ignored', reason: 'missing_chatwoot_context' };
    }

    const idempotencyKey = `kb:${payload.id || deliveryId || 'no-message-id'}`;
    const marker = `MB-KB-ID: ${idempotencyKey}`;
    if (
      await this.chatwoot
        .hasNoteMarker(accountId, conversationId, marker)
        .catch(() => false)
    ) {
      return { status: 'duplicate' };
    }

    const command = parseKnowledgeCommand(payload.content, {
      maxChars: this.config.knowledge?.maxChars || 8000,
    });

    let stored = false;
    let error = '';
    if (command.valid) {
      const triage = {
        support: true,
        category: command.category,
        priority: 'normal',
        reason: 'knowledge_base',
      };
      const memoryPayload = buildKnowledgePayload(
        payload,
        command,
        idempotencyKey
      );
      try {
        stored = await this.memory.store(memoryPayload, triage, {
          answer: command.summary,
          escalate: false,
          sources: [],
        });
      } catch (err) {
        error = err.message;
      }

      await this.chatwoot
        .addLabels(
          accountId,
          conversationId,
          this.knowledgeLabels(command, stored)
        )
        .catch(() => null);
    }

    await this.chatwoot.createMessage(accountId, conversationId, {
      content: buildKnowledgeAck({ command, stored, idempotencyKey, error, notePrefix: this.config.chatwoot.notePrefix }),
      privateMessage: true,
      sourceId: `mb-kb-note-${payload.id || deliveryId || Date.now()}`,
    });

    return {
      status: stored ? 'knowledge_stored' : 'knowledge_rejected',
      reason: command.valid ? undefined : command.reason,
      knowledge: command.valid
        ? {
            title: command.title,
            category: command.category,
            tags: command.tags,
          }
        : undefined,
    };
  }

  labelsFor(triage, supportResult) {
    const prefix = this.config.chatwoot.labelPrefix;
    return [
      `${prefix}_support`,
      `${prefix}_${triage.priority}`,
      `${prefix}_${triage.category}`,
      ...(supportResult.kind === 'deposit_incident'
        ? [`${prefix}_deposit_incident`]
        : []),
      supportResult.escalate ? `${prefix}_escalate` : `${prefix}_answered`,
    ];
  }

  knowledgeLabels(command, stored) {
    const prefix = this.config.chatwoot.labelPrefix;
    return [
      `${prefix}_kb`,
      `${prefix}_${command.category}`,
      stored ? `${prefix}_kb_stored` : `${prefix}_kb_failed`,
    ];
  }
}
