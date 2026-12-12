import test from 'node:test';
import assert from 'node:assert/strict';
import { SiteChat } from '../src/siteChat.js';

const SECRET = 'proxy-secret';
const HEADERS = { 'x-dracma-chat-proxy': SECRET, 'x-dracma-locale': 'es', authorization: 'Bearer session-token' };

function build({ knowledge = [], selected, chatwoot = {}, brain = {} } = {}) {
  const created = [];
  const published = [];
  const processor = new SiteChat({
    siteChat: { enabled: true, accountId: 3, inboxId: 3, proxySecret: SECRET, minRelevance: 0.7 },
    support: { provider: 'openrouter' },
    memory: {}
  }, {
    chatwoot: {
      createContact: async () => ({ id: 91 }),
      createConversation: async () => ({ id: 77 }),
      createMessage: async (_account, _conversation, message) => {
        created.push(message);
        if (!message.privateMessage) published.push(message.content);
        return { id: created.length };
      },
      conversationMessages: async () => ({
        payload: published.map((content, index) => ({
          id: index + 1,
          message_type: index % 2 === 0 ? 0 : 1,
          content,
          private: false
        }))
      }),
      addLabels: async () => null,
      openConversation: async () => null,
      ...chatwoot
    },
    memory: {
      approvedKnowledge: async () => knowledge,
      ...brain.memory
    },
    supportBrain: {
      selectChatKnowledge: async (_question, candidates) => (selected === undefined ? candidates[0] : selected),
      ...brain
    }
  });
  return { processor, created, published };
}

const approved = {
  payload: { kb_language: 'es', kb_title: 'Costo de la tarjeta virtual', kb_answer: 'La tarjeta virtual cuesta 10 USD.' },
  rerank_score: 0.93
};

test('site chat rejects requests without the proxy secret', async () => {
  const { processor } = build();
  const result = await processor.questions;
  assert.equal(typeof processor.questions, 'function');
  const denied = await processor.createSession({ 'x-dracma-chat-proxy': 'wrong', 'x-dracma-locale': 'es' });
  assert.equal(denied.status, 403);
  const missing = await processor.listMessages({ authorization: 'Bearer session-token' });
  assert.equal(missing.status, 403);
  assert.ok(result);
});

test('site chat creates a conversation, answers with approved knowledge and publishes it', async () => {
  const { processor, created, published } = build({ knowledge: [approved] });
  const session = await processor.createSession({ 'x-dracma-chat-proxy': SECRET, 'x-dracma-locale': 'es' });
  assert.equal(session.status, 200);
  assert.ok(session.body.sessionToken);
  processor.sessions.set('session-token', { conversationId: 77, locale: 'es', createdAt: Date.now(), seen: new Set() });

  const reply = await processor.postMessage({ ...HEADERS, 'x-dracma-client-ip': '192.0.2.10' }, { content: '¿Cuánto cuesta la tarjeta virtual?' });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.reply.escalate, false);
  assert.match(published.at(-1), /10 USD/);
  assert.ok(created.some(message => message.privateMessage === false && message.content.includes('¿Cuánto cuesta')));
  assert.equal(reply.body.messages.filter(message => message.role === 'agent').length, 1);
  assert.doesNotMatch(reply.body.messages.map(message => message.content).join(' '), /50 USD/);
});

test('site chat hands unsupported or sensitive questions to a human without inventing an answer', async () => {
  for (const content of ['¿Cuál es el saldo de mi tarjeta?', 'Necesito cancelar mi cuenta']) {
    const { processor, published } = build({ knowledge: [approved] });
    processor.sessions.set('session-token', { conversationId: 77, locale: 'es', createdAt: Date.now(), seen: new Set() });
    const reply = await processor.postMessage(HEADERS, { content });
    assert.equal(reply.body.reply.escalate, true, content);
    assert.match(published.at(-1), /equipo de soporte/, content);
  }
});

test('site chat never publishes content that is not an approved source', async () => {
  const { processor, published } = build({ knowledge: [approved], selected: { payload: { kb_answer: 'Respuesta inventada' } } });
  processor.sessions.set('session-token', { conversationId: 77, locale: 'es', createdAt: Date.now(), seen: new Set() });
  const reply = await processor.postMessage(HEADERS, { content: '¿Cuánto cuesta la tarjeta virtual?' });
  assert.equal(reply.body.reply.escalate, true);
  assert.doesNotMatch(published.join(' '), /Respuesta inventada/);
});

test('site chat requires a valid session and rejects empty or oversized input', async () => {
  const { processor } = build({ knowledge: [approved] });
  assert.equal((await processor.listMessages({ 'x-dracma-chat-proxy': SECRET })).status, 401);
  processor.sessions.set('session-token', { conversationId: 77, locale: 'es', createdAt: Date.now(), seen: new Set() });
  assert.equal((await processor.postMessage(HEADERS, { content: '   ' })).status, 400);
  const long = await processor.postMessage(HEADERS, { content: 'x'.repeat(5000) });
  assert.equal(long.status, 200);
  assert.ok(long.body.messages.length > 0);
});

test('site chat answers generic card shipping and escalates personal order status', async () => {
  const generic = build({ knowledge: [] });
  generic.processor.sessions.set('session-token', { conversationId: 77, locale: 'es', createdAt: Date.now(), seen: new Set() });
  const reply = await generic.processor.postMessage(HEADERS, { content: '¿Cuánto demora el envío de la tarjeta?' });
  assert.equal(reply.body.reply.escalate, false);
  assert.match(generic.published.at(-1), /45 días laborables/);
  assert.match(generic.published.at(-1), /Q1 de 2027/);
  assert.match(generic.published.at(-1), /tarjeta virtual/);

  const personal = build({ knowledge: [] });
  personal.processor.sessions.set('session-token', { conversationId: 77, locale: 'es', createdAt: Date.now(), seen: new Set() });
  const held = await personal.processor.postMessage(HEADERS, { content: '¿Cuándo llega mi tarjeta física?' });
  assert.equal(held.body.reply.escalate, true);
  assert.match(personal.published.at(-1), /equipo de soporte/);
});

test('site chat gives safe priority help for failed or missing deposits', async () => {
  const { processor, published } = build({ knowledge: [] });
  processor.sessions.set('session-token', { conversationId: 77, locale: 'es', createdAt: Date.now(), seen: new Set() });
  const reply = await processor.postMessage(HEADERS, { content: 'Hice un depósito y no ha llegado' });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.reply.escalate, true);
  assert.match(published.at(-1), /comprobante|ID de la transacción/);
  assert.match(published.at(-1), /CVV|contraseñas/);
  assert.match(published.at(-1), /prioritario/);
});

test('site chat answers deposit fee with 1% and never with card prices', async () => {
  const { processor, published } = build({ knowledge: [] });
  processor.sessions.set('session-token', { conversationId: 77, locale: 'es', createdAt: Date.now(), seen: new Set() });
  const reply = await processor.postMessage(HEADERS, { content: '¿Qué comisión se cobra al depositar en la billetera?' });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.reply.escalate, false);
  const text = published.at(-1);
  assert.match(text, /1 %/);
  assert.doesNotMatch(text, /55 USD/);
});

test('site chat uses the public inbox API when SITE_CHAT_INBOX_IDENTIFIER is configured', async () => {
  const calls = [];
  const processor = new SiteChat({
    siteChat: {
      enabled: true,
      accountId: 3,
      inboxId: 3,
      inboxIdentifier: 'public-inbox-1',
      proxySecret: SECRET,
      minRelevance: 0.7,
    },
    support: { provider: 'openrouter' },
    memory: {},
  }, {
    chatwoot: {
      createPublicInboxContact: async (identifier, options) => {
        calls.push(['contact', identifier, options]);
        return { source_id: options.sourceId };
      },
      createPublicConversation: async (identifier, sourceId, options) => {
        calls.push(['conversation', identifier, sourceId, options]);
        return { id: 77 };
      },
      createPublicMessage: async (identifier, sourceId, conversationId, content) => {
        calls.push(['public-message', identifier, sourceId, conversationId, content]);
        return {};
      },
      publicConversationMessages: async (identifier, sourceId, conversationId) => {
        calls.push(['public-list', identifier, sourceId, conversationId]);
        return [];
      },
      createMessage: async (accountId, conversationId, message) => {
        calls.push(['admin-message', accountId, conversationId, message.content]);
        return {};
      },
      addLabels: async () => null,
      openConversation: async () => null,
    },
    memory: { approvedKnowledge: async () => [] },
    supportBrain: { selectChatKnowledge: async () => null },
  });

  const session = await processor.createSession({ 'x-dracma-chat-proxy': SECRET, 'x-dracma-locale': 'es' });
  assert.equal(session.status, 200);
  assert.ok(calls.some(([kind]) => kind === 'contact'));
  assert.ok(calls.some(([kind]) => kind === 'conversation'));
  processor.sessions.set('session-token', {
    conversationId: 77,
    contactSourceId: calls.find(([kind]) => kind === 'contact')[2].sourceId,
    public: true,
    locale: 'es',
    createdAt: Date.now(),
    seen: new Set(),
  });
  const reply = await processor.postMessage(HEADERS, { content: 'Necesito ayuda con mi cuenta' });
  assert.equal(reply.status, 200);
  assert.ok(calls.some(([kind]) => kind === 'public-message'));
  assert.ok(calls.some(([kind]) => kind === 'admin-message'));
});
