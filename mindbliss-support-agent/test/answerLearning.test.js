import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildUnansweredNote,
  isLikelyCustomerQuestion,
  shouldRecordUnanswered,
  unansweredQuestionKey
} from '../src/answerLearning.js';
import { UnansweredQuestionCollector } from '../src/unansweredQuestions.js';

test('recognizes natural customer questions with slang and missing punctuation', () => {
  for (const text of [
    'cuanto cuestan las tarjetas',
    'q precio tienen las cards',
    'no me aparece mi saldo',
    'hola necesito saber si la tarjeta sirve en colombia',
    'mi kyc sigue en revision',
    'quiero saber como activo la tarjeta'
  ]) {
    assert.equal(isLikelyCustomerQuestion(text), true, text);
  }
  assert.equal(isLikelyCustomerQuestion('gracias'), false);
});

test('builds a deduplicable unanswered note without customer secrets', () => {
  const payload = { id: 9, content: 'No me aparece mi saldo **** **** 1234' };
  const note = buildUnansweredNote({ payload, supportResult: { answer: 'sin respuesta' }, conversationId: 55 });
  assert.match(note, /MB-UNANSWERED: 1/);
  assert.match(note, /Pregunta: No me aparece mi saldo/);
  assert.equal(unansweredQuestionKey(payload.content), unansweredQuestionKey('No me aparece mi saldo **** ****'));
});

test('records only escalated public customer questions', () => {
  const payload = { id: 9, private: false, content: 'cuanto cuestan las tarjetas' };
  assert.equal(shouldRecordUnanswered({ payload, supportResult: { escalate: true }, publicReply: false }), true);
  assert.equal(shouldRecordUnanswered({ payload, supportResult: { escalate: false }, publicReply: false }), false);
  assert.equal(shouldRecordUnanswered({ payload: { ...payload, private: true }, supportResult: { escalate: true }, publicReply: false }), false);
});

test('collects and groups unanswered questions from labeled conversations', async () => {
  const collector = new UnansweredQuestionCollector(
    { chatwoot: {} },
    {
      chatwoot: {
        listConversationsByLabel: async () => [{ id: 1 }, { id: 2 }],
        conversationMessages: async (_accountId, conversationId) => ({
          payload: [{
            private: true,
            content: buildUnansweredNote({
              payload: { id: conversationId, content: 'cuanto cuesta la tarjeta virtual' },
              supportResult: { answer: 'sin respuesta' },
              conversationId
            }),
            created_at: '2026-12-09'
          }]
        })
      }
    }
  );

  const questions = await collector.list({ accountId: 3 });
  assert.equal(questions.length, 1);
  assert.equal(questions[0].count, 2);
  assert.equal(questions[0].question, 'cuanto cuesta la tarjeta virtual');
});


test('unanswered question inventory uses the administrator API token', () => {
  const collector = new UnansweredQuestionCollector({
    chatwoot: {
      baseUrl: 'http://chatwoot.internal:3000',
      apiAccessToken: 'bot-token',
      supportApiAccessToken: 'administrator-token',
      timeoutMs: 1000,
      forwardedProto: 'https'
    }
  });

  assert.equal(collector.chatwoot.token, 'administrator-token');
});
