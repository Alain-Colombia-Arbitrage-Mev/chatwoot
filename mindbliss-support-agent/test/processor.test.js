import assert from 'node:assert/strict';
import test from 'node:test';
import { WebhookProcessor } from '../src/processor.js';

test('creates private note with labels and memory for support messages', async () => {
  const calls = [];
  const chatwoot = {
    hasNoteMarker: async () => false,
    addLabels: async (...args) => calls.push(['labels', ...args]),
    setPriority: async (...args) => calls.push(['priority', ...args]),
    openConversation: async (...args) => calls.push(['open', ...args]),
    assignTeam: async (...args) => calls.push(['team', ...args]),
    createMessage: async (...args) => calls.push(['message', ...args]),
  };
  const memory = {
    related: async () => [
      { payload: { summary: 'Usuario tuvo OTP fallido antes' } },
    ],
    store: async (...args) => calls.push(['store', ...args]),
  };
  const supportBrain = {
    ask: async () => ({
      answer: 'Revisar validacion OTP y telefono.',
      escalate: true,
      sources: [],
    }),
  };
  const router = {
    route: async (...args) => {
      calls.push(['route', ...args]);
      return {
        enabled: true,
        status: 'routed',
        strategy: 'routing_rule',
        ruleName: 'auth-high',
        reason: 'matched_rule:auth-high',
        teamId: 8,
        assigneeId: 9,
        assigneeEmail: 'agent@example.com',
        confidence: 0.75,
      };
    },
    apply: async (...args) => calls.push(['routeApply', ...args]),
  };
  const processor = new WebhookProcessor(
    {
      tickets: { enabled: true, labelPrefix: 'mb_ticket' },
      chatwoot: {
        teamMap: { urgent: 9, high: 8 },
        publicReplies: false,
        openOnEscalate: true,
        labelPrefix: 'mb_ai',
      },
    },
    { chatwoot, memory, supportBrain, router }
  );

  const result = await processor.process(
    {
      event: 'message_created',
      id: 77,
      private: false,
      message_type: 'incoming',
      content_type: 'text',
      content: 'No llega el codigo OTP al telefono',
      account: { id: 2 },
      conversation: { id: 15 },
      sender: { email: 'cliente@example.com' },
    },
    'delivery-1'
  );

  assert.equal(result.status, 'private_note_created');
  assert.equal(result.ticketId, 15);
  assert.ok(calls.find(call => call[0] === 'labels')[3].includes('mb_ticket_escalated'));
  assert.equal(
    calls.some(
      call => call[0] === 'message' && call[3].privateMessage === true
    ),
    true
  );
  assert.equal(
    calls.some(call => call[0] === 'labels'),
    true
  );
  assert.equal(
    calls.some(call => call[0] === 'store'),
    true
  );
  assert.deepEqual(calls.find(call => call[0] === 'store')[3], { escalate: true });
  assert.equal(result.routing.teamId, 8);
  assert.equal(
    calls.some(call => call[0] === 'routeApply'),
    true
  );
  const messageCall = calls.find(call => call[0] === 'message');
  assert.match(messageCall[3].content, /Routing automatico/);
});

test('stores private kb command as account knowledge', async () => {
  const calls = [];
  const chatwoot = {
    hasNoteMarker: async () => false,
    addLabels: async (...args) => calls.push(['labels', ...args]),
    createMessage: async (...args) => calls.push(['message', ...args]),
  };
  const memory = {
    store: async (...args) => {
      calls.push(['store', ...args]);
      return true;
    },
  };
  const supportBrain = {
    ask: async () => {
      throw new Error('kb command should not call support brain');
    },
  };
  const processor = new WebhookProcessor(
    {
      chatwoot: { labelPrefix: 'mb_ai' },
      knowledge: { enabled: true, maxChars: 8000 },
    },
    { chatwoot, memory, supportBrain }
  );

  const result = await processor.process(
    {
      event: 'message_created',
      id: 88,
      private: true,
      message_type: 'outgoing',
      content_type: 'text',
      content:
        '#kb OTP SMS\nCategoria: auth\nEl codigo OTP puede solicitarse por SMS cuando falla el correo.',
      account: { id: 2 },
      conversation: { id: 15 },
      sender: { email: 'agent@example.com' },
    },
    'delivery-2'
  );

  const storeCall = calls.find(call => call[0] === 'store');
  const messageCall = calls.find(call => call[0] === 'message');
  assert.equal(result.status, 'knowledge_stored');
  assert.equal(storeCall[1].source, 'chatwoot_kb_note');
  assert.equal(storeCall[1].kb_scope, 'account');
  assert.equal(storeCall[2].category, 'auth');
  assert.equal(messageCall[3].privateMessage, true);
  assert.match(messageCall[3].content, /Documento guardado en memoria/);
});

test('stores resolved conversations in memory without asking support brain', async () => {
  const calls = [];
  const chatwoot = {
    conversationMessages: async () => ({
      payload: [
        {
          id: 100,
          message_type: 'incoming',
          content_type: 'text',
          content: 'No llega el codigo OTP al telefono',
        },
        {
          id: 101,
          message_type: 'outgoing',
          content_type: 'text',
          content: 'Se valido el numero y el OTP fue reenviado por SMS.',
        },
      ],
    }),
    addLabels: async (...args) => calls.push(['labels', ...args]),
  };
  const memory = {
    store: async (...args) => {
      calls.push(['store', ...args]);
      return true;
    },
  };
  const supportBrain = {
    ask: async () => {
      throw new Error('resolved webhook should not call support brain');
    },
  };
  const processor = new WebhookProcessor(
    {
      chatwoot: { labelPrefix: 'mb_ai' },
      resolutionMemory: {
        enabled: true,
        includePrivate: false,
        maxMessages: 150,
        chunkMaxChars: 3500,
      },
    },
    { chatwoot, memory, supportBrain }
  );

  const result = await processor.process(
    {
      event: 'conversation_resolved',
      id: 15,
      account: { id: 2 },
      custom_attributes: {
        initial_problem_description: 'No llega el codigo OTP al telefono',
      },
      meta: { sender: { email: 'cliente@example.com' } },
    },
    'delivery-3'
  );

  const storeCall = calls.find(call => call[0] === 'store');
  assert.equal(result.status, 'resolution_memory_stored');
  assert.equal(result.stored, 1);
  assert.equal(storeCall[1].source, 'chatwoot_resolution');
  assert.equal(storeCall[2].support, true);
  assert.equal(
    calls.some(
      call => call[0] === 'labels' && call[3].includes('mb_ai_memory_trained')
    ),
    true
  );
});


test('pilot rejects other inboxes and includes only relevant approved knowledge in the draft', async () => {
  const selections = [];
  const replies = [];
  const handoffs = [];
  const assignments = [];
  const lookups = [];
  const processor = new WebhookProcessor({
    chatwoot: { pilotAccountId: 3, pilotInboxId: 10, notePrefix: 'Dracma', labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    knowledge: { chatMinRelevance: 0.7, tutorialOrigin: 'https://tutoriales.example.com' },
    routing: {}
  }, {
    chatwoot: {
      getConversation: async () => ({ inbox_id: 10, meta: { assignee_type: 'AgentBot', assignee: { id: 1 } } }),
      listAssignableAgents: async (...args) => {
        lookups.push(args);
        return [{ id: 7, role: 'agent', confirmed: true, availability_status: 'online' }];
      },
      assignConversation: async (...args) => assignments.push(args),
      hasNoteMarker: async () => false,
      addLabels: async () => {}, setPriority: async () => {}, openConversation: async (...args) => handoffs.push(args),
      createMessage: async (_account, _conversation, message) => replies.push(message)
    },
    memory: {
      related: async () => [{ payload: { summary: 'Historial privado de este chat' } }],
      approvedKnowledge: async () => [
        { payload: { content: 'Pregunta: ¿Cuál es el horario?', kb_language: 'es', kb_answer: 'Atendemos de lunes a viernes', kb_video_key: 'horario.mp4' }, rerank_score: 0.91 },
        { payload: { content: 'Fuente irrelevante' }, rerank_score: 0.4 }
      ],
      store: async () => true
    },
    supportBrain: { selectChatKnowledge: async (question, candidates, history) => {
      selections.push({ question, candidates, history });
      return candidates[0];
    }, ask: async () => assert.fail('pilot must not request model-authored text') }
  });
  const payload = {
    event: 'message_created', message_type: 'incoming', id: 48, content: '¿En qué horario atienden?',
    account: { id: 3 }, conversation: { id: 55, inbox_id: 10 }, inbox: { id: 10 }
  };
  assert.deepEqual(await processor.process({ ...payload, account: { id: 4 } }), { status: 'ignored', reason: 'outside_pilot_inbox' });
  assert.deepEqual(await processor.process({ ...payload, inbox: { id: 11 } }), { status: 'ignored', reason: 'outside_pilot_inbox' });
  assert.equal((await processor.process(payload)).status, 'private_note_created');
  assert.equal(replies.length, 1);
  assert.equal(replies[0].privateMessage, true);
  assert.equal(handoffs.length, 0);
  assert.deepEqual(lookups, []);
  assert.deepEqual(assignments, []);
  assert.equal(selections[0].question, payload.content);
  assert.equal(selections[0].candidates.length, 1);
  assert.match(selections[0].history[0].payload.summary, /Historial privado/);
  assert.match(replies[0].content, /^\*\*Dracma\*\*/);
  assert.match(replies[0].content, /Atendemos de lunes a viernes/);
  assert.match(replies[0].content, /https:\/\/tutoriales\.example\.com\/horario\.mp4/);
  assert.doesNotMatch(replies[0].content, /Pregunta: ¿Cuál es el horario/);

  const approvedKnowledge = processor.memory.approvedKnowledge;
  processor.memory.approvedKnowledge = async () => { throw new Error('Qdrant unavailable'); };
  assert.equal((await processor.process({ ...payload, id: 49 })).status, 'private_note_created');
  assert.equal(selections.length, 1);
  assert.match(replies[1].content, /revisar manualmente/);
  assert.deepEqual(handoffs, [[3, 55]]);
  assert.deepEqual(lookups, [[3, 10]]);
  assert.deepEqual(assignments, [[3, 55, { assigneeId: 7 }]]);

  processor.memory.approvedKnowledge = approvedKnowledge;
  processor.supportBrain.selectChatKnowledge = async () => ({ payload: { content: 'Respuesta inventada' } });
  await processor.process({ ...payload, id: 50 });
  assert.doesNotMatch(replies[2].content, /Respuesta inventada/);
  assert.deepEqual(handoffs, [[3, 55], [3, 55]]);

  processor.supportBrain.selectChatKnowledge = async () => { throw new Error('OpenRouter unavailable'); };
  await processor.process({ ...payload, id: 51 });
  assert.match(replies[3].content, /revisar manualmente/);
  assert.equal(handoffs.length, 3);

  const privateBotNote = { ...payload, private: true, message_type: 'outgoing', content: '#kb Test document', sender: { type: 'agent_bot' } };
  assert.deepEqual(await processor.process(privateBotNote), { status: 'ignored', reason: 'pilot_knowledge_requires_agent' });
});

test('pilot hands incoming images, audio and video to a human without sending media to AI or memory', async () => {
  const notes = [];
  const handoffs = [];
  const labels = [];
  const processor = new WebhookProcessor({
    chatwoot: { pilotAccountId: 3, pilotInboxId: 10, labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: { enabled: true, labelPrefix: 'mb_ticket' },
    routing: { enabled: false }
  }, {
    chatwoot: {
      hasNoteMarker: async (_account, _conversation, marker) => notes.some(note => note.content.includes(marker)),
      addLabels: async (_account, _conversation, values) => labels.push(values),
      setPriority: async () => {},
      openConversation: async (...args) => handoffs.push(args),
      createMessage: async (_account, _conversation, note) => notes.push(note)
    },
    supportBrain: { ask: async () => assert.fail('must not call model'), selectChatKnowledge: async () => assert.fail('must not select a FAQ') },
    memory: { related: async () => assert.fail('must not read history'), store: async () => assert.fail('must not store media') }
  });
  const base = { event: 'message_created', message_type: 'incoming', account: { id: 3 }, inbox: { id: 10 }, conversation: { id: 55 } };
  for (const [index, file_type] of ['image', 'audio', 'video'].entries()) {
    const payload = { ...base, id: index + 1, content: index === 2 ? '¿En qué horario atienden?' : null,
      attachments: [{ file_type, data_url: 'https://example.com/private-media' }] };
    assert.equal((await processor.process(payload, 'first-delivery')).ticketId, 55);
    assert.equal((await processor.process(payload, 'second-delivery')).status, 'duplicate');
  }
  assert.deepEqual(await processor.process({ ...base, private: true, attachments: [{ file_type: 'image' }] }), { status: 'ignored' });
  assert.deepEqual(await processor.process({ ...base, inbox: { id: 11 }, attachments: [{ file_type: 'image' }] }), { status: 'ignored', reason: 'outside_pilot_inbox' });
  assert.equal(notes.length, 3);
  assert.deepEqual(handoffs, [[3, 55], [3, 55], [3, 55]]);
  assert.ok(labels.every(values => values.includes('mb_ticket_escalated')));
  assert.ok(notes.every(note => note.privateMessage && !note.content.includes('private-media')));
  assert.match(notes[0].content, /imagen/);
  assert.match(notes[1].content, /audio/);
  assert.match(notes[2].content, /video/);
});
