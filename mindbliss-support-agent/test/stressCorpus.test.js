import assert from 'node:assert/strict';
import test from 'node:test';
import { runStressCorpus } from '../src/stressCorpus.js';

test('runs a punctuation-free corpus and records every processed question', async () => {
  const stored = [];
  const memory = {
    approvedKnowledge: async payload => payload.content.includes('horario')
      ? [{ payload: { kb_language: 'es', kb_answer: 'Atendemos de lunes a viernes', kb_title: 'Horario' }, rerank_score: 0.95 }]
      : [],
    store: async payload => {
      stored.push(payload.content);
      return true;
    }
  };
  const supportBrain = {
    selectChatKnowledge: async (_question, candidates) => candidates[0] || null
  };

  const summary = await runStressCorpus({
    questions: ['horario de atencion', 'cuanto demora el envio de la tarjeta'],
    accountId: 3,
    inboxId: 3,
    conversationId: 990000000,
    contactId: 990000001,
    runId: 'test-run',
    memory,
    supportBrain,
    minRelevance: 0.7,
    concurrency: 1
  });

  assert.equal(summary.processed, 2);
  assert.equal(summary.answeredFromApprovedKnowledge, 1);
  assert.equal(summary.results[1].escalate, true);
  assert.match(summary.results[0].answerPreview, /Atendemos de lunes a viernes/);
  assert.doesNotMatch(summary.results[1].answerPreview, /45 días/);
  assert.equal(summary.escalated, 1);
  assert.equal(summary.memoryStored, 2);
  assert.deepEqual(stored.sort(), ['cuanto demora el envio de la tarjeta', 'horario de atencion']);
});
