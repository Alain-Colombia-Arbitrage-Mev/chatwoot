import {
  cardKnowledge,
  isActivationIntent,
  isCardShippingQuestion,
  isPersonalCardShippingQuestion,
  isPriceQuestion,
  isProductInquiry,
  priceAnswer,
  salesFollowup,
  shippingAnswer,
} from './productKnowledge.js';
import { matchPublicFaq } from './publicFaqs.js';
import { classifySupportText, normalizeCustomerCopy, redactPromptSensitiveText } from './triage.js';

const ESCALATION = 'No hay una respuesta aprobada para este caso; revisar manualmente.';

export async function runStressCorpus({
  questions,
  accountId,
  inboxId,
  conversationId,
  contactId,
  runId,
  memory,
  supportBrain,
  minRelevance = 0.7,
  tutorialOrigin = '',
  concurrency = 2
}) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('questions must be a non-empty array');
  }
  const results = [];
  let cursor = 0;

  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= questions.length) return;
      const question = redactPromptSensitiveText(questions[index]).slice(0, 4000);
      const payload = {
        event: 'message_created',
        id: Number(`${Date.now()}${String(index).padStart(3, '0')}`),
        private: false,
        message_type: 'incoming',
        content_type: 'text',
        content: question,
        account: { id: accountId },
        inbox: { id: inboxId },
        conversation: { id: conversationId, inbox_id: inboxId },
        sender: {
          id: contactId,
          name: `Stress Test ${runId}`,
          type: 'contact'
        },
        source: 'stress_test',
        stress_test: true
      };

      try {
        const triage = classifySupportText(question);
        let answer = ESCALATION;
        let escalate = true;
        let sources = [];
        const sensitiveCategory = ['auth', 'payments', 'tree', 'account', 'withdrawals'].includes(triage.category);
        if (isCardShippingQuestion(question)) {
          if (isPersonalCardShippingQuestion(question)) {
            answer = 'La consulta sobre el tiempo de envío o entrega de la tarjeta requiere atención de una persona del equipo de soporte.';
          } else {
            answer = shippingAnswer('es');
            escalate = false;
            sources = [{ title: 'Información oficial de entrega Dracma' }];
          }
        } else if (isPriceQuestion(question)) {
          answer = priceAnswer(question, 'es');
          escalate = false;
          sources = [{ title: 'Precios oficiales de tarjetas Dracma' }];
        } else if (matchPublicFaq(question)) {
          const faq = matchPublicFaq(question);
          answer = normalizeCustomerCopy(faq.answer);
          escalate = false;
          sources = [{ title: faq.title }];
        } else if (triage.priority !== 'urgent' && !sensitiveCategory) {
          const hits = await memory.approvedKnowledge(payload).catch(() => []);
          const candidates = hits.filter(hit =>
            ['es', 'en'].includes(hit.payload?.kb_language) &&
            hit.payload.kb_answer &&
            Number.isFinite(hit.rerank_score) &&
            hit.rerank_score >= minRelevance
          );
          if (triage.category === 'sales') {
            candidates.push(...cardKnowledge(question));
          }
          const shortlist = candidates.slice(0, 5);
          const selected = shortlist.length
            ? await supportBrain.selectChatKnowledge(question, shortlist, []).catch(() => null)
            : null;
          if (selected && shortlist.includes(selected) && selected.payload.kb_answer) {
            const commercial = triage.category === 'sales' || isProductInquiry(question);
            const source = `${selected.payload.kb_answer}${selected.payload.kb_language && commercial
              ? `\n\n${salesFollowup(selected.payload.kb_language, {
                  activation: isActivationIntent(question),
                })}`
              : ''}`;
            answer = normalizeCustomerCopy(source).slice(0, 3000);
            escalate = false;
            sources = selected.payload.kb_title
              ? [{ title: selected.payload.kb_title }]
              : [];
          }
        }
        const supportResult = { answer, escalate, sources };
        const stored = await memory.store(payload, triage, supportResult).catch(() => false);
        results[index] = {
          question,
          support: triage.support,
          category: triage.category,
          priority: triage.priority,
          escalate,
          answered: !escalate,
          sourceCount: sources.length,
          memoryStored: stored === true,
          answerPreview: redactPromptSensitiveText(answer).slice(0, 600)
        };
      } catch (error) {
        results[index] = {
          question,
          support: false,
          escalate: true,
          answered: false,
          memoryStored: false,
          error: error.message
        };
      }
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.max(1, Math.min(Number(concurrency) || 1, 4)) },
      () => worker()
    )
  );

  return {
    runId,
    accountId,
    inboxId,
    syntheticConversationId: conversationId,
    requested: questions.length,
    processed: results.filter(result => result && !result.error).length,
    supportClassified: results.filter(result => result?.support).length,
    answeredFromApprovedKnowledge: results.filter(result => result?.answered).length,
    escalated: results.filter(result => result?.escalate).length,
    memoryStored: results.filter(result => result?.memoryStored).length,
    failures: results.filter(result => !result || result.error || !result.memoryStored),
    results
  };
}
