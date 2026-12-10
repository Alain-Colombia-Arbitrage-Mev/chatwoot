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
  assert.equal((await processor.process(payload)).status, 'public_reply_created');
  assert.equal(replies.length, 2);
  assert.equal(replies[0].privateMessage, false);
  assert.equal(replies[1].privateMessage, true);
  assert.equal(handoffs.length, 0);
  assert.deepEqual(lookups, []);
  assert.deepEqual(assignments, []);
  assert.equal(selections[0].question, payload.content);
  assert.equal(selections[0].candidates.length, 1);
  assert.match(selections[0].history[0].payload.summary, /Historial privado/);
  assert.match(replies[1].content, /^\*\*Dracma\*\*/);
  assert.match(replies[0].content, /Atendemos de lunes a viernes/);
  assert.match(replies[0].content, /https:\/\/tutoriales\.example\.com\/horario\.mp4/);
  assert.doesNotMatch(replies[1].content, /Pregunta: ¿Cuál es el horario/);

  const approvedKnowledge = processor.memory.approvedKnowledge;
  let mark = replies.length;
  processor.memory.approvedKnowledge = async () => { throw new Error('Qdrant unavailable'); };
  assert.equal((await processor.process({ ...payload, id: 49 })).status, 'public_reply_created');
  assert.equal(selections.length, 1);
  assert.equal(replies[mark].privateMessage, false);
  assert.match(replies[mark].content, /pasé tu consulta al equipo de soporte/);
  assert.match(replies[mark + 1].content, /revisar manualmente/);
  assert.deepEqual(handoffs, [[3, 55]]);
  assert.deepEqual(lookups, [[3, 10]]);
  assert.deepEqual(assignments, [[3, 55, { assigneeId: 7 }]]);

  mark = replies.length;
  processor.memory.approvedKnowledge = approvedKnowledge;
  processor.supportBrain.selectChatKnowledge = async () => ({ payload: { content: 'Respuesta inventada' } });
  await processor.process({ ...payload, id: 50 });
  assert.doesNotMatch(replies[mark].content, /Respuesta inventada/);
  assert.deepEqual(handoffs, [[3, 55], [3, 55]]);

  processor.supportBrain.selectChatKnowledge = async () => { throw new Error('OpenRouter unavailable'); };
  await processor.process({ ...payload, id: 51 });
  assert.match(replies[replies.length - 1].content, /revisar manualmente/);
  assert.equal(handoffs.length, 3);

  processor.supportBrain.selectChatKnowledge = async (_question, candidates) => candidates.find(hit => hit.payload.kb_title?.includes('cuesta'));
  mark = replies.length;
  const card = await processor.process({ ...payload, id: 52, content: '¿Cuánto cuesta la tarjeta virtual?' });
  assert.equal(card.triage.category, 'sales');
  assert.equal(replies[mark].privateMessage, false);
  assert.match(replies[mark].content, /10 USD.*ayuda\.dracma\.club.*¿Qué te importa más/);

  mark = replies.length;
  const wallet = await processor.process({ ...payload, id: 53, content: '¿Qué es la wallet?' });
  assert.equal(wallet.triage.category, 'sales');
  assert.match(replies[mark].content, /pasé tu consulta al equipo de soporte/);
  const personal = await processor.process({ ...payload, id: 54, content: '¿Qué beneficios tiene mi tarjeta bloqueada?' });
  assert.notEqual(personal.triage.category, 'sales');
  assert.match(replies[replies.length - 1].content, /revisar manualmente/);

  const privateBotNote = { ...payload, private: true, message_type: 'outgoing', content: '#kb Test document', sender: { type: 'agent_bot' } };
  assert.deepEqual(await processor.process(privateBotNote), { status: 'ignored', reason: 'pilot_knowledge_requires_agent' });
});

test('physical-card delivery time is escalated to a human without a public answer', async () => {
  const notes = [];
  const handoffs = [];
  const processor = new WebhookProcessor({
    chatwoot: { pilotAccountId: 3, pilotInboxId: 10, labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: { enabled: true, labelPrefix: 'mb_ticket' },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async (...args) => handoffs.push(args),
      createMessage: async (_account, _conversation, message) => notes.push(message)
    },
    supportBrain: {
      selectChatKnowledge: async () => assert.fail('shipping question must not select FAQ'),
      ask: async () => assert.fail('shipping question must not call model')
    },
    memory: {
      related: async () => assert.fail('shipping question must not need memory for generation'),
      approvedKnowledge: async () => assert.fail('shipping question must not read FAQ'),
      store: async () => true
    }
  });

  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    id: 90,
    content: '¿Cuánto demora el envío de la tarjeta?',
    account: { id: 3 },
    inbox: { id: 10 },
    conversation: { id: 55 }
  });

  assert.equal(result.status, 'public_reply_created');
  assert.equal(result.ticketId, 55);
  assert.equal(result.triage.reason, 'card_shipping_requires_human');
  assert.deepEqual(handoffs, [[3, 55]]);
  assert.equal(notes.length, 2);
  assert.equal(notes[0].privateMessage, false);
  assert.match(notes[0].content, /pasé tu consulta al equipo de soporte/);
  assert.equal(notes[1].privateMessage, true);
  assert.match(notes[1].content, /Escalar a humano: si/);
  assert.doesNotMatch(notes[1].content, /45 días hábiles/);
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
  assert.equal(notes.length, 6);
  assert.deepEqual(handoffs, [[3, 55], [3, 55], [3, 55]]);
  assert.ok(labels.every(values => values.includes('mb_ticket_escalated')));
  assert.equal(notes.filter(note => !note.privateMessage).length, 3);
  assert.ok(notes.every(note => !note.content.includes('private-media')));
  assert.match(notes[0].content, /pasé tu consulta al equipo de soporte/);
  assert.match(notes[1].content, /imagen/);
  assert.match(notes[3].content, /audio/);
  assert.match(notes[5].content, /video/);
});


test('an explicit email route handles mail independently of the widget pilot inbox', async () => {
  const payload = { account: { id: 3 }, inbox: { id: 2 }, content_type: 'incoming_email' };
  const processor = new WebhookProcessor({ chatwoot: { pilotAccountId: 3, pilotInboxId: 1 } }, {
    chatwoot: {}, memory: {}, supportBrain: {}, router: {},
    emailSupport: { process: async event => {
      assert.equal(event, payload);
      return { status: 'email_draft_created' };
    } }
  });
  assert.equal((await processor.process(payload)).status, 'email_draft_created');
});

test('pilot answers greetings and keyword-less questions instead of staying silent', async () => {
  const replies = [];
  const processor = new WebhookProcessor({
    chatwoot: { pilotAccountId: 3, pilotInboxId: 10, labelPrefix: 'mb_ai', openOnEscalate: true },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false, addLabels: async () => {}, setPriority: async () => {},
      openConversation: async () => {}, createMessage: async (_a, _c, message) => replies.push(message)
    },
    supportBrain: { selectChatKnowledge: async () => null, ask: async () => assert.fail('pilot must not author text') },
    memory: { related: async () => [], approvedKnowledge: async () => [], store: async () => true }
  });

  for (const [id, content] of [[1, 'hola'], [2, 'Buenas tardes'], [3, '¿Tienen algún horario?']]) {
    const result = await processor.process({
      event: 'message_created', message_type: 'incoming', id, content,
      account: { id: 3 }, inbox: { id: 10 }, conversation: { id: 55 }
    });
    assert.equal(result.status, 'public_reply_created', content);
    assert.equal(replies[replies.length - 2].privateMessage, false, content);
  }
  assert.match(replies[0].content, /Cuéntame qué necesitas/);
  assert.match(replies[2].content, /Cuéntame qué necesitas/);
  assert.match(replies[4].content, /pasé tu consulta al equipo de soporte/);
});


test('every configured pilot inbox answers and unlisted inboxes stay ignored', async () => {
  const replies = [];
  const build = inboxIds => new WebhookProcessor({
    chatwoot: { pilotAccountId: 3, pilotInboxIds: inboxIds, labelPrefix: 'mb_ai', openOnEscalate: true },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false, addLabels: async () => {}, setPriority: async () => {},
      openConversation: async () => {}, createMessage: async (_a, _c, message) => replies.push(message)
    },
    supportBrain: { selectChatKnowledge: async () => null, ask: async () => assert.fail('pilot must not author text') },
    memory: { related: async () => [], approvedKnowledge: async () => [], store: async () => true }
  });

  const processor = build([1, 3]);
  const event = inbox => ({
    event: 'message_created', message_type: 'incoming', id: 9, content: 'hola',
    account: { id: 3 }, inbox: { id: inbox }, conversation: { id: 80 + inbox }
  });

  assert.equal((await processor.process(event(1))).status, 'public_reply_created');
  assert.equal((await processor.process(event(3))).status, 'public_reply_created');
  assert.equal((await processor.process(event(9))).status, 'ignored');
  assert.equal(replies.filter(message => message.privateMessage === false).length, 2);
});
