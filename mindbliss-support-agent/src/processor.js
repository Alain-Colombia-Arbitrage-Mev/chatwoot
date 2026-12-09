import { ChatwootClient } from './chatwootClient.js';
import { EmailSupportProcessor, isEmailWebhook } from './emailSupport.js';
import {
  buildKnowledgeAck,
  buildKnowledgePayload,
  isKnowledgeCommandWebhook,
  parseKnowledgeCommand,
  tutorialUrl,
} from './knowledgeCommand.js';
import { cardKnowledge, isActivationIntent, isCardShippingQuestion, isPriceQuestion, isProductInquiry, priceAnswer, salesFollowup } from './productKnowledge.js';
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

function detectLanguage(content) {
  const text = cleanText(content).toLowerCase();
  return /\b(?:how much|price|card|cost|virtual card|physical card|do you|can i|where|what|when)\b/.test(text) ? 'en' : 'es';
}

function incomingMediaTypes(payload) {
  if (payload?.event !== 'message_created' || payload.private === true || payload.message_type !== 'incoming') return [];
  if (!Array.isArray(payload.attachments)) return [];
  return Array.from(new Set(payload.attachments.map(attachment => MEDIA_TYPES.get(attachment?.file_type)).filter(Boolean)));
}

export class WebhookProcessor {
  constructor(config, deps = {}) {
    this.config = config;
    this.chatwoot = deps.chatwoot || new ChatwootClient(config.chatwoot);
    this.supportBrain = deps.supportBrain || new SupportBrain(config.support);
    this.memory = deps.memory || new MemoryStore(config.memory);
    this.emailSupport = deps.emailSupport || new EmailSupportProcessor(config.emailSupport, {
      chatwoot: this.chatwoot, memory: this.memory, supportBrain: this.supportBrain, tickets: config.tickets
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

    const cardShippingHumanReview = pilot && !media && isCardShippingQuestion(payload.content);
    const classified = classifySupportText(payload.content);
    if (!media && !classified.support && (!pilot || classified.reason === 'filtered_non_support')) {
      return { status: 'ignored', reason: classified.reason };
    }
    const triage = classified.support ? classified : { ...classified, support: true, category: 'general', priority: 'normal' };
    const priceQuestion = pilot && !media && !cardShippingHumanReview && triage.priority !== 'urgent' && isPriceQuestion(payload.content);
    const sales = pilot && !media && !cardShippingHumanReview && triage.priority !== 'urgent' && isProductInquiry(payload.content);
    if (cardShippingHumanReview) {
      triage.category = 'delivery';
      triage.priority = 'normal';
      triage.reason = 'card_shipping_requires_human';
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

    const relatedMemories = media ? [] : await this.memory.related(payload).catch(() => []);
    let supportResult;
    if (media) {
      supportResult = {
        answer: `Se recibió material adjunto (${mediaTypes.join(', ')}). Revisar los archivos en esta conversación.`,
        escalate: true,
        kind: 'media_review',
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
      supportResult = await this.groundedChatReply(payload, triage, relatedMemories);
    } else {
      supportResult = await this.supportBrain.ask(buildSupportPrompt(payload, triage, relatedMemories), payload.sender?.email);
    }
    const ticketId = supportResult.escalate && this.config.tickets?.enabled ? conversationId : undefined;
    const labels = this.labelsFor(triage, supportResult);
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
    supportResult = {
      ...supportResult,
      answer: normalizeCustomerCopy(supportResult.answer),
    };
    const note = buildNote({
      notePrefix: this.config.chatwoot.notePrefix,
      supportResult,
      triage,
      relatedMemories,
      idempotencyKey,
      routingNote: routing ? buildRoutingNote(routing) : '',
    });

    const shouldPublicReply =
      this.config.chatwoot.publicReplies && supportResult.escalate !== true;
    if (shouldPublicReply) {
      await this.chatwoot.createMessage(accountId, conversationId, {
        content: normalizeCustomerCopy(supportResult.answer),
        privateMessage: false,
        sourceId: `mb-ai-public-${payload.id}`,
      });
    } else {
      await this.chatwoot.createMessage(accountId, conversationId, {
        content: note,
        privateMessage: true,
        sourceId: `mb-ai-note-${payload.id}`,
      });
    }

    if (!media && supportResult.kind === 'unanswered' && shouldRecordUnanswered({ payload, supportResult, publicReply: shouldPublicReply })) {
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

    const memoryResult = shouldPublicReply ? supportResult : { escalate: supportResult.escalate };
    const memoryStored = !media
      ? await this.memory.store(payload, triage, memoryResult).catch(() => false)
      : false;
    return {
      status: shouldPublicReply
        ? 'public_reply_created'
        : 'private_note_created',
      triage,
      routing,
      memoryStored,
      ...(ticketId ? { ticketId } : {}),
    };
  }

  async groundedChatReply(payload, triage, history) {
    const escalation = { answer: 'No hay una respuesta aprobada para este caso; revisar manualmente.', escalate: true, sources: [], kind: 'unanswered' };
    if (triage.priority === 'urgent' || ['auth', 'payments', 'tree', 'account', 'withdrawals'].includes(triage.category)) return escalation;

    if (isPriceQuestion(payload.content)) {
      const answer = priceAnswer(payload.content, detectLanguage(payload.content));
      return answer
        ? { answer, escalate: false, sources: [{ title: 'Precios oficiales de tarjetas Dracma' }] }
        : escalation;
    }

    const publicFaq = matchPublicFaq(payload.content);
    if (publicFaq) {
      return {
        answer: publicFaq.answer,
        escalate: false,
        sources: [{ title: publicFaq.title }]
      };
    }

    const hits = await this.memory.approvedKnowledge(payload).catch(() => []);
    const candidates = hits.filter(hit =>
      ['es', 'en'].includes(hit.payload?.kb_language) && hit.payload.kb_answer &&
      Number.isFinite(hit.rerank_score) && hit.rerank_score >= this.config.knowledge.chatMinRelevance
    ).filter(hit => triage.category !== 'sales' || hit.payload.kb_tags?.includes('ventas'));
    if (triage.category === 'sales') candidates.push(...cardKnowledge(payload.content), ...publicFaqKnowledge(payload.content));
    const shortlist = candidates.slice(0, 5);
    if (!shortlist.length) return escalation;

    const selected = await this.supportBrain.selectChatKnowledge(payload.content, shortlist, history).catch(() => null);
    if (!shortlist.includes(selected)) return escalation;
    const { kb_answer, kb_video_key, kb_title, kb_language } = selected.payload;
    const answer = normalizeCustomerCopy(redactPromptSensitiveText(kb_answer)).slice(0, 3000);
    if (!answer) return escalation;

    const videoUrl = tutorialUrl(this.config.knowledge.tutorialOrigin, kb_video_key);
    const videoIntro = kb_language === 'en' ? 'Watch this' : 'Abre este';
    const response = videoUrl ? `${answer} ${videoIntro} [video tutorial](${videoUrl}).` : answer;
    const commercial = triage.category === 'sales' || isProductInquiry(payload.content);
    return {
      answer: commercial
        ? `${response}\n\n${salesFollowup(kb_language, {
            activation: isActivationIntent(payload.content),
          })}`
        : response,
      escalate: false,
      sources: kb_title ? [{ title: kb_title }] : []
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
