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
    questions: ['horario de atencion', 'cuanto demora el envio de la tarjeta', 'cuanto cuestan las tarjetas'],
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

  assert.equal(summary.processed, 3);
  assert.equal(summary.answeredFromApprovedKnowledge, 3);
  assert.equal(summary.results[1].escalate, false);
  assert.match(summary.results[0].answerPreview, /Atendemos de lunes a viernes/);
  assert.match(summary.results[1].answerPreview, /45 días laborables/);
  assert.match(summary.results[1].answerPreview, /Q1 de 2027/);
  assert.match(summary.results[1].answerPreview, /menos de 100 horas/);
  assert.match(summary.results[2].answerPreview, /10 USD/);
  assert.match(summary.results[2].answerPreview, /55 USD/);
  assert.equal(summary.escalated, 0);
  assert.equal(summary.memoryStored, 3);
  assert.deepEqual(stored.sort(), ['cuanto cuestan las tarjetas', 'cuanto demora el envio de la tarjeta', 'horario de atencion']);
});
