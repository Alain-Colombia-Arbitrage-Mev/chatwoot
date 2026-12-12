import assert from 'node:assert/strict';
import test from 'node:test';
import { WebhookProcessor, buildHandoffAcknowledgement } from '../src/processor.js';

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
    store: async (...args) => {
      calls.push(['store', ...args]);
      return true;
    },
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
      env: 'test',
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
  assert.equal(result.memoryStored, true);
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
      env: 'test',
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
      env: 'test',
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


test('reports why approved Qdrant knowledge could not be used', async () => {
  const notes = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: false },
    tickets: { enabled: true, autoCreate: false, labelPrefix: 'mb_ticket' },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async (_account, _conversation, message) => notes.push(message),
      updateConversationCustomAttributes: async () => {}
    },
    supportBrain: {
      selectChatKnowledge: async () => {
        throw new Error('selector timeout');
      },
      ask: async () => assert.fail('must not write a free-form reply')
    },
    memory: {
      related: async () => [],
      approvedKnowledge: async payload => {
        if (payload.id === 905) throw new Error('qdrant_read_failed');
        return [];
      },
      store: async () => true
    }
  });

  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    account: { id: 3 },
    inbox: { id: 10 },
    conversation: { id: 80 },
    sender: { id: 9 },
    id: 905,
    content: 'Necesito ayuda con un problema interno que no aparece en la documentación'
  });

  assert.equal(result.status, 'private_note_created');
  assert.equal(result.triage.category, 'general');
  assert.equal(result.diagnostics.reason, 'qdrant_read_failed');
  assert.equal(result.diagnostics.memory_read.reason, 'qdrant_read_failed');
  assert.match(notes.at(-1).content, /No hay una respuesta aprobada para este caso/);
  assert.equal(notes.at(-1).content.includes('selector timeout'), false);
});

test('reports a Qdrant read failure without exposing infrastructure details to the customer note', async () => {
  const notes = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: false },
    tickets: { enabled: true, autoCreate: false, labelPrefix: 'mb_ticket' },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async (_account, _conversation, message) => notes.push(message),
      updateConversationCustomAttributes: async () => {}
    },
    supportBrain: {
      selectChatKnowledge: async () => null,
      ask: async () => assert.fail('must not write a free-form reply')
    },
    memory: {
      related: async () => [],
      approvedKnowledge: async payload => {
        if (payload.id === 906) throw new Error('qdrant_read_failed');
        return [];
      },
      store: async () => true
    }
  });

  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    account: { id: 3 },
    inbox: { id: 10 },
    conversation: { id: 81 },
    sender: { id: 9 },
    id: 906,
    content: '¿Cómo contacto al equipo por un tema interno que no aparece en la ayuda?'
  });

  assert.equal(result.status, 'private_note_created');
  assert.equal(result.diagnostics.reason, 'qdrant_read_failed');
  assert.deepEqual(result.diagnostics.memory_read, { reason: 'qdrant_read_failed', error: 'qdrant_read_failed' });
  assert.equal(notes.at(-1).content.includes('qdrant_read_failed'), false);
});

test('pilot rejects other inboxes and includes only relevant approved knowledge in the draft', async () => {
  const selections = [];
  const replies = [];
  const handoffs = [];
  const assignments = [];
  const lookups = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], notePrefix: 'Dracma', labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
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
  assert.equal(replies.length, 1);
  assert.equal(replies[0].privateMessage, false);
  assert.equal(handoffs.length, 0);
  assert.deepEqual(lookups, []);
  assert.deepEqual(assignments, []);
  assert.equal(selections.length, 0);
  assert.match(replies[0].content, /Atendemos de lunes a viernes/);
  assert.doesNotMatch(replies[0].content, /Pregunta: ¿Cuál es el horario/);

  processor.memory.approvedKnowledge = async () => { throw new Error('Qdrant unavailable'); };
  assert.equal((await processor.process({ ...payload, id: 49, content: 'puedo cambiar el color de la app' })).status, 'public_reply_created');
  assert.match(replies.at(-3).content, /equipo especializado/);
  assert.match(replies.at(-2).content, /revisar manualmente/);
  assert.deepEqual(handoffs, [[3, 55]]);
  assert.deepEqual(lookups, [[3, 10]]);
  assert.deepEqual(assignments, [[3, 55, { assigneeId: 7 }]]);

  processor.supportBrain.selectChatKnowledge = async () => ({ payload: { content: 'Respuesta inventada' } });
  await processor.process({ ...payload, id: 50, content: 'puedo cambiar el color de la app' });
  assert.doesNotMatch(replies.at(-3).content, /Respuesta inventada/);
  assert.deepEqual(handoffs, [[3, 55], [3, 55]]);

  processor.supportBrain.selectChatKnowledge = async () => { throw new Error('OpenRouter unavailable'); };
  await processor.process({ ...payload, id: 51, content: 'puedo cambiar el color de la app' });
  assert.match(replies.at(-3).content, /equipo especializado/);
  assert.match(replies.at(-2).content, /revisar manualmente/);
  assert.equal(handoffs.length, 3);

  const card = await processor.process({ ...payload, id: 52, content: '¿Cuánto cuesta la tarjeta virtual?' });
  assert.equal(card.triage.category, 'sales');
  assert.equal(replies.at(-1).privateMessage, false);
  assert.match(replies.at(-1).content, /10 USD.*ayuda\.dracma\.club.*tarjeta virtual o la tarjeta física/);
  const cardReplyIndex = replies.length - 1;

  processor.supportBrain.selectChatKnowledge = async (_question, candidates) => candidates.find(hit => hit.payload.kb_title?.includes('cuesta'));
  const activation = await processor.process({
    ...payload,
    id: 55,
    content: '¿Cómo activo mi tarjeta virtual?',
  });
  assert.equal(activation.status, 'public_reply_created');
  assert.equal(activation.triage.category, 'sales');
  assert.match(replies.at(-1).content, /Puedes emitir y activar la tarjeta/);

  const wallet = await processor.process({ ...payload, id: 53, content: '¿Qué es la wallet?' });
  assert.equal(wallet.triage.category, 'sales');
  assert.match(replies[cardReplyIndex + 1].content, /plataforma Dracma/);
  const personal = await processor.process({ ...payload, id: 54, content: '¿Qué beneficios tiene mi tarjeta bloqueada?' });
  assert.notEqual(personal.triage.category, 'sales');
  assert.match(replies.at(-1).content, /revisar manualmente/);

  const privateBotNote = { ...payload, private: true, message_type: 'outgoing', content: '#kb Test document', sender: { type: 'agent_bot' } };
  assert.deepEqual(await processor.process(privateBotNote), { status: 'ignored', reason: 'pilot_knowledge_requires_agent' });
});

test('answers price questions without FAQ reranking or model selection', async () => {
  const replies = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: { enabled: true, labelPrefix: 'mb_ticket' },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async (_account, _conversation, message) => replies.push(message)
    },
    supportBrain: {
      selectChatKnowledge: async () => assert.fail('price question must not depend on model selection'),
      ask: async () => assert.fail('price question must not use model-authored text')
    },
    memory: {
      related: async () => assert.fail('price question must not depend on chat history'),
      approvedKnowledge: async () => assert.fail('price question must not depend on FAQ reranking'),
      store: async () => true
    }
  });

  const cases = [
    ['¿Cuánto cuestan las tarjetas?', /10 USD/, /55 USD/],
    ['cuanto vale la tarjeta virtual', /10 USD/, /tarjeta virtual/],
    ['cuanto sale la tarjeta fisica', /55 USD/, /45 días laborables/],
    ['q precio tienen las tarjets', /10 USD/, /55 USD/],
    ['cuánto cobran por las cards', /10 USD/, /55 USD/]
  ];
  for (let index = 0; index < cases.length; index += 1) {
    const [content, expectedOne, expectedTwo] = cases[index];
    const result = await processor.process({
      event: 'message_created', message_type: 'incoming', id: 200 + index, content,
      account: { id: 3 }, conversation: { id: 55, inbox_id: 10 }, inbox: { id: 10 }
    });
    assert.equal(result.status, 'public_reply_created', content);
    const reply = replies.at(-1).content;
    assert.match(reply, expectedOne, content);
    assert.match(reply, expectedTwo, content);
    assert.doesNotMatch(reply, /estimaci[oó]n|sin garant/i, content);
  }
});

test('answers general pending KYC timing without memory but escalates personal KYC cases', async () => {
  const replies = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: { enabled: true, autoCreate: false, labelPrefix: 'mb_ticket' },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async (_account, _conversation, message) => replies.push(message),
      updateConversationCustomAttributes: async () => {},
    },
    supportBrain: {
      selectChatKnowledge: async () => assert.fail('KYC general guidance must not use model selection'),
      ask: async () => assert.fail('KYC general guidance must not use model-authored text')
    },
    memory: {
      related: async () => assert.fail('KYC general guidance must not use chat memory'),
      approvedKnowledge: async () => assert.fail('KYC general guidance must be deterministic'),
      store: async () => true
    }
  });
  const base = {
    event: 'message_created', message_type: 'incoming', account: { id: 3 },
    inbox: { id: 10 }, conversation: { id: 77 }, sender: { id: 9, email: 'cliente@example.com' }
  };

  const general = await processor.process({ ...base, id: 901, content: '¿Qué pasa si mi KYC dice pendiente?' });
  assert.equal(general.status, 'public_reply_created');
  assert.equal(general.triage.category, 'general');
  assert.match(replies.at(-1).content, /48 horas/);
  assert.match(replies.at(-1).content, /soporte@dracma\.club/);

  const personal = await processor.process({ ...base, id: 902, content: 'Mi KYC sigue pendiente después de 48 horas' });
  assert.equal(personal.status, 'public_reply_created');
  assert.equal(personal.triage.category, 'account');
  assert.match(replies.at(-1).content, /revisar manualmente/);
});

test('answers English pending KYC guidance publicly without memory or model selection', async () => {
  const replies = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: { enabled: true, autoCreate: false, labelPrefix: 'mb_ticket' },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async (_account, _conversation, message) => replies.push(message),
      updateConversationCustomAttributes: async () => {}
    },
    supportBrain: {
      selectChatKnowledge: async () => assert.fail('English KYC guidance must not use model selection'),
      ask: async () => assert.fail('English KYC guidance must not use model-authored text')
    },
    memory: {
      related: async () => assert.fail('English KYC guidance must not use chat memory'),
      approvedKnowledge: async () => assert.fail('English KYC guidance must be deterministic'),
      store: async () => true
    }
  });
  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    account: { id: 3 },
    inbox: { id: 10 },
    conversation: { id: 78 },
    sender: { id: 9, email: 'customer@example.com' },
    id: 903,
    content: 'What happens if my KYC says pending?'
  });

  assert.equal(result.status, 'public_reply_created');
  assert.equal(result.triage.category, 'general');
  assert.match(replies.at(-1).content, /48 hours/);
  assert.match(replies.at(-1).content, /soporte@dracma\.club/);
});

test('sends support contacts from approved memory without redacting customer-facing answers', async () => {
  const replies = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: { enabled: true, autoCreate: false, labelPrefix: 'mb_ticket' },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async (_account, _conversation, message) => replies.push(message),
      updateConversationCustomAttributes: async () => {}
    },
    supportBrain: {
      selectChatKnowledge: async (_question, candidates) => candidates[0],
      ask: async () => assert.fail('must not write a free-form reply')
    },
    memory: {
      related: async () => [],
      approvedKnowledge: async () => [{
        payload: {
          source: 'dracma_public_faq',
          kb_language: 'es',
          kb_title: 'Contacto y soporte',
          kb_answer: 'Puedes escribir a **soporte@dracma.club** o abrir un ticket.',
          content: 'Puedes escribir a [correo-redactado] o abrir un ticket.'
        },
        rerank_score: 0.97
      }],
      store: async () => true
    }
  });

  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    account: { id: 3 },
    inbox: { id: 10 },
    conversation: { id: 79 },
    sender: { id: 9, email: 'customer@example.com' },
    id: 904,
    content: 'No encuentro el correo ni la ayuda para contactar soporte'
  });

  assert.equal(result.status, 'public_reply_created');
  assert.match(replies.at(-1).content, /soporte@dracma\.club/);
  assert.doesNotMatch(replies.at(-1).content, /correo-redactado/);
});

test('direct public FAQ replies are sent before background enrichment completes', async () => {
  const replies = [];
  const labels = [];
  let memoryStored = false;
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    routing: { enabled: false },
    knowledge: { chatMinRelevance: 0.7 }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async (_account, _conversation, values) => {
        labels.push(values);
      },
      setPriority: async () => {},
      createMessage: async (_account, _conversation, message) => replies.push(message)
    },
    supportBrain: {
      selectChatKnowledge: async () => assert.fail('direct FAQ must not select model knowledge'),
      ask: async () => assert.fail('direct FAQ must not use model-authored text')
    },
    memory: {
      related: async () => [],
      approvedKnowledge: async () => [],
      store: async () => new Promise(resolve => {
        setTimeout(() => {
          memoryStored = true;
          resolve(true);
        }, 0);
      })
    }
  });

  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    id: 301,
    content: '¿En qué horario atienden?',
    account: { id: 3 },
    inbox: { id: 10 },
    conversation: { id: 66 }
  });

  assert.equal(result.status, 'public_reply_created');
  assert.equal(result.memoryStored, 'queued');
  assert.equal(replies.length, 1);
  assert.match(replies[0].content, /lunes a viernes/);
  assert.equal(memoryStored, false);

  while (memoryStored === false) await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(labels.length, 1);
});

test('generic card delivery time gets the approved shipping answer without escalation', async () => {
  const notes = [];
  const handoffs = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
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
  assert.equal(result.ticketId, undefined);
  assert.equal(result.triage.reason, 'card_shipping_answer');
  assert.deepEqual(handoffs, []);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].privateMessage, false);
  assert.match(notes[0].content, /45 días laborables/);
  assert.match(notes[0].content, /Q1 de 2027/);
  assert.match(notes[0].content, /menos de 100 horas/);
  assert.match(notes[0].content, /tarjeta virtual/);
});

test('personal card delivery time still escalates to a human', async () => {
  const notes = [];
  const handoffs = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: { enabled: true, labelPrefix: 'mb_ticket' },
    routing: { enabled: false }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async (...args) => handoffs.push(args),
      createMessage: async (_account, _conversation, message) => notes.push(message)
    },
    supportBrain: { selectChatKnowledge: async () => null, ask: async () => ({ answer: '', escalate: true, sources: [] }) },
    memory: { related: async () => [], approvedKnowledge: async () => [], store: async () => true }
  });

  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    id: 91,
    content: '¿Cuándo llega mi tarjeta física?',
    account: { id: 3 },
    inbox: { id: 10 },
    conversation: { id: 56 }
  });

  assert.equal(result.status, 'private_note_created');
  assert.equal(result.ticketId, 56);
  assert.equal(result.triage.reason, 'card_shipping_requires_human');
  assert.deepEqual(handoffs, [[3, 56]]);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].privateMessage, true);
  assert.match(notes[0].content, /Escalar a humano: si/);
});

test('failed or missing deposits get a priority intake reply and a human ticket', async () => {
  const notes = [];
  const handoffs = [];
  const labels = [];
  const processor = new WebhookProcessor({
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: { enabled: true, labelPrefix: 'mb_ticket' },
    routing: { enabled: false }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async (_account, _conversation, values) => labels.push(values),
      setPriority: async () => {},
      openConversation: async (...args) => handoffs.push(args),
      createMessage: async (_account, _conversation, message) => notes.push(message)
    },
    supportBrain: { selectChatKnowledge: async () => null, ask: async () => assert.fail('deposit incident must not call model') },
    memory: { related: async () => [], approvedKnowledge: async () => [], store: async () => true }
  });

  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    id: 92,
    content: 'Hice un depósito y no ha llegado',
    account: { id: 3 },
    inbox: { id: 10 },
    conversation: { id: 57 }
  });

  assert.equal(result.status, 'public_reply_created');
  assert.equal(result.ticketId, 57);
  assert.equal(result.triage.category, 'payments');
  assert.equal(result.triage.priority, 'urgent');
  assert.equal(result.triage.reason, 'deposit_incident');
  assert.deepEqual(handoffs, [[3, 57]]);
  assert.match(notes[0].content, /comprobante|ID de la transacción/);
  assert.match(notes[0].content, /CVV|contraseñas/);
  assert.match(notes[0].content, /prioritario/);
  assert.ok(labels.some(values => values.includes('mb_ai_deposit_incident')));
  assert.ok(labels.some(values => values.includes('mb_ticket_escalated')));
});

test('pilot hands incoming images, audio and video to a human without sending media to AI or memory', async () => {
  const notes = [];
  const handoffs = [];
  const labels = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [10], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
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


test('an explicit email route handles mail independently of the widget pilot inbox', async () => {
  const payload = { account: { id: 3 }, inbox: { id: 2 }, content_type: 'incoming_email' };
  const processor = new WebhookProcessor({ env: 'test', chatwoot: { pilotAccountId: 3, pilotInboxIds: [1] } }, {
    chatwoot: {}, memory: {}, supportBrain: {}, router: {},
    emailSupport: { process: async event => {
      assert.equal(event, payload);
      return { status: 'email_draft_created' };
    } }
  });
  assert.equal((await processor.process(payload)).status, 'email_draft_created');
});

test('unanswered questions create and link a CRM ticket exactly once', async () => {
  const replies = [];
  const ticketCalls = [];
  const attributes = [];
  let existingTicket = null;
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [3], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: {
      enabled: true,
      autoCreate: true,
      accountId: 3,
      inboxId: 4,
      ledgerFile: `/tmp/dracma-crm-tickets-${process.pid}-401.json`,
      defaultPriority: 'high',
      defaultCategory: 'sin_respuesta',
      labelPrefix: 'mb_ticket',
      emailRecipient: 'soporte@dracma.club',
      maxContentChars: 8000,
    },
    knowledge: { chatMinRelevance: 0.7 },
    routing: { enabled: false }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      recentMessages: async () => existingTicket ? [{
        private: true,
        content: `**Ticket CRM creado automáticamente: #91**\nConversación del ticket: 91\nMB-CRM-TICKET: message_created:401:no-delivery`,
      }] : [],
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async (_account, _conversation, message) => replies.push(message),
      updateConversationCustomAttributes: async (_account, _conversation, values) => attributes.push(values),
      sendTranscript: async () => ({ ok: true }),
    },
    supportBrain: {
      selectChatKnowledge: async () => assert.fail('unknown question must not select a document'),
      ask: async () => assert.fail('unknown question must not use free text')
    },
    memory: {
      related: async () => [],
      approvedKnowledge: async () => [],
      store: async () => true
    },
    tickets: {
      create: async input => {
        ticketCalls.push(input);
        return { status: 'ticket_created', ticket: { id: 91, display_id: 17 } };
      }
    }
  });

  const payload = {
    event: 'message_created',
    message_type: 'incoming',
    id: 401,
    content: '¿Puedo cambiar el color de la app?',
    account: { id: 3 },
    inbox: { id: 3 },
    conversation: { id: 80 },
    sender: { id: 12, name: 'Cliente', email: 'cliente@example.com' }
  };
  const first = await processor.process(payload);
  assert.deepEqual(first.crmTicket, { id: 91, displayId: 17, emailRecipient: 'soporte@dracma.club', emailSent: true });
  assert.equal(first.status, 'public_reply_created');
  assert.equal(first.publicAcknowledgement, true);
  assert.equal(ticketCalls.length, 1);
  assert.equal(ticketCalls[0].account_id, 3);
  assert.equal(ticketCalls[0].inbox_id, 4);
  assert.equal(ticketCalls[0].priority, 'high');
  assert.equal(ticketCalls[0].category, 'sin_respuesta');
  assert.match(ticketCalls[0].content, /cambiar el color/);
  assert.match(ticketCalls[0].note, /Conversacion origen: 80/);
  assert.ok(replies.some(message => message.privateMessage && /Ticket CRM creado automáticamente: #17/.test(message.content)));
  const publicReply = replies.find(message => !message.privateMessage);
  assert.match(publicReply.content, /equipo especializado/);
  assert.match(publicReply.content, /ticket \*\*#17\*\*/);
  assert.equal(attributes.at(-1).support_crm_ticket_id, 91);

  existingTicket = true;
  const replay = await processor.process(payload);
  assert.deepEqual(replay.crmTicket, { id: 91, displayId: 17, emailRecipient: 'soporte@dracma.club', emailSent: true, existing: true });
  assert.equal(ticketCalls.length, 1);
});

test('OTP and login access issues create an urgent CRM ticket with a security handoff', async () => {
  const replies = [];
  const ticketCalls = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [3], labelPrefix: 'dracma_ai', openOnEscalate: true, publicReplies: true },
    tickets: {
      enabled: true,
      autoCreate: true,
      accountId: 3,
      inboxId: 4,
      ledgerFile: `/tmp/dracma-crm-tickets-${process.pid}-401-auth.json`,
      defaultPriority: 'high',
      defaultCategory: 'sin_respuesta',
      labelPrefix: 'dracma_ticket',
      emailRecipient: 'soporte@dracma.club',
      maxContentChars: 8000
    },
    knowledge: { chatMinRelevance: 0.7 },
    routing: { enabled: false }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      recentMessages: async () => [],
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async (_account, _conversation, message) => replies.push(message),
      updateConversationCustomAttributes: async () => {},
      sendTranscript: async () => ({ ok: true })
    },
    supportBrain: {
      selectChatKnowledge: async () => assert.fail('auth issues must not select public knowledge'),
      ask: async () => assert.fail('auth issues must not use free text')
    },
    memory: { related: async () => [], approvedKnowledge: async () => [], store: async () => true },
    tickets: {
      create: async input => {
        ticketCalls.push(input);
        return { status: 'ticket_created', ticket: { id: 93, display_id: 19 } };
      }
    }
  });

  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    id: 402,
    content: 'No recibo el código OTP para entrar a mi cuenta',
    account: { id: 3 },
    inbox: { id: 3 },
    conversation: { id: 81 },
    sender: { id: 13, name: 'Cliente', email: 'cliente@example.com' }
  });

  assert.equal(result.triage.category, 'auth');
  assert.equal(result.triage.priority, 'urgent');
  assert.equal(ticketCalls.length, 1);
  assert.equal(ticketCalls[0].priority, 'urgent');
  const publicReply = replies.find(message => !message.privateMessage);
  assert.match(publicReply.content, /ticket urgente \*\*#19\*\*/);
  assert.match(publicReply.content, /no compartas contraseñas ni códigos OTP/i);
});

test('retries the ticket email without duplicating a persisted ticket', async () => {
  const ticketCalls = [];
  const transcripts = [];
  const ledgerFile = `/tmp/dracma-crm-email-retry-${process.pid}.json`;
  let transcriptAttempts = 0;
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [3], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: {
      enabled: true,
      autoCreate: true,
      accountId: 3,
      inboxId: 4,
      ledgerFile,
      emailRecipient: 'soporte@dracma.club',
      labelPrefix: 'mb_ticket',
    },
    knowledge: { chatMinRelevance: 0.7 },
    routing: { enabled: false },
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async () => {},
      updateConversationCustomAttributes: async () => {},
      sendTranscript: async (...args) => {
        transcriptAttempts += 1;
        transcripts.push(args);
        if (transcriptAttempts === 1) throw new Error('SMTP unavailable');
        return { ok: true };
      },
    },
    supportBrain: { selectChatKnowledge: async () => null, ask: async () => assert.fail('unexpected model call') },
    memory: { related: async () => [], approvedKnowledge: async () => [], store: async () => true },
    tickets: {
      create: async input => {
        ticketCalls.push(input);
        return { status: 'ticket_created', ticket: { id: 92, display_id: 18 } };
      },
    },
  });
  const payload = {
    event: 'message_created', message_type: 'incoming', id: 403,
    content: '¿Puedo cambiar el color de la app?', account: { id: 3 },
    inbox: { id: 3 }, conversation: { id: 82 }, sender: { id: 12, name: 'Cliente', email: 'cliente@example.com' },
  };

  const first = await processor.process(payload);
  assert.equal(first.crmTicket.emailSent, false);
  assert.equal(first.crmTicket.emailError, 'SMTP unavailable');
  const second = await processor.process(payload);
  assert.equal(second.crmTicket.emailSent, true);
  assert.equal(ticketCalls.length, 1);
  assert.equal(transcripts.length, 2);
  assert.deepEqual(transcripts[1], [3, 92, 'soporte@dracma.club']);
});

test('reports a CRM ticket failure while preserving the support handoff', async () => {
  const replies = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [3], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: true },
    tickets: { enabled: true, autoCreate: true, accountId: 3, inboxId: 4, ledgerFile: `/tmp/dracma-crm-tickets-${process.pid}-402.json`, labelPrefix: 'mb_ticket' },
    knowledge: { chatMinRelevance: 0.7 },
    routing: { enabled: false }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      recentMessages: async () => [],
      addLabels: async () => {},
      setPriority: async () => {},
      openConversation: async () => {},
      createMessage: async (_account, _conversation, message) => replies.push(message),
      updateConversationCustomAttributes: async () => {},
    },
    supportBrain: { selectChatKnowledge: async () => null, ask: async () => assert.fail('must not use free text') },
    memory: { related: async () => [], approvedKnowledge: async () => [], store: async () => true },
    tickets: {
      create: async () => { throw new Error('CRM unavailable'); }
    }
  });

  const result = await processor.process({
    event: 'message_created',
    message_type: 'incoming',
    id: 402,
    content: '¿Puedo cambiar el color de la app?',
    account: { id: 3 },
    inbox: { id: 3 },
    conversation: { id: 81 },
    sender: { id: 12, name: 'Cliente' }
  });
  assert.equal(result.status, 'public_reply_created');
  assert.equal(result.crmTicketError, 'CRM unavailable');
  const publicReply = replies.find(message => !message.privateMessage);
  assert.match(publicReply.content, /Hemos registrado tu caso/);
  assert.doesNotMatch(publicReply.content, /ticket \*\*#/);
  assert.ok(replies.some(message => message.privateMessage && /revisar manualmente/.test(message.content)));
});

test('help center widget inbox is served by the pilot and escalates to a ticket without safe knowledge', async () => {
  const notes = [];
  const labels = [];
  const handoffs = [];
  const searches = [];
  const processor = new WebhookProcessor({
    env: 'test',
    chatwoot: { pilotAccountId: 3, pilotInboxIds: [1, 3], labelPrefix: 'mb_ai', openOnEscalate: true, publicReplies: false },
    knowledge: { chatMinRelevance: 0.7 },
    tickets: { enabled: true, labelPrefix: 'mb_ticket' },
    routing: { enabled: false }
  }, {
    chatwoot: {
      hasNoteMarker: async () => false,
      addLabels: async (_account, _conversation, values) => labels.push(values),
      setPriority: async () => {},
      openConversation: async (...args) => handoffs.push(args),
      createMessage: async (_account, _conversation, note) => notes.push(note)
    },
    memory: {
      related: async () => [],
      approvedKnowledge: async payload => {
        searches.push(payload.account.id);
        return payload.content.includes('horario')
          ? [{ payload: { kb_language: 'es', kb_answer: 'Atendemos de lunes a viernes' }, rerank_score: 0.9 }]
          : [{ payload: { kb_language: 'es', kb_answer: 'Respuesta poco relacionada' }, rerank_score: 0.2 }];
      },
      store: async () => true
    },
    supportBrain: { selectChatKnowledge: async (_question, candidates) => candidates[0], ask: async () => assert.fail('must not write free text') }
  });
  const base = { event: 'message_created', message_type: 'incoming', account: { id: 3 }, inbox: { id: 3 }, conversation: { id: 6 }, sender: { id: 9 } };

  const answered = await processor.process({ ...base, id: 1, content: '¿En qué horario atienden?' });
  assert.equal(answered.status, 'private_note_created');
  assert.equal(answered.ticketId, undefined);
  assert.match(notes[0].content, /Atendemos de lunes a viernes/);
  assert.deepEqual(handoffs, []);

  const unknown = await processor.process({ ...base, id: 2, content: '¿Puedo cambiar el color de la app?' });
  assert.equal(unknown.ticketId, 6);
  assert.match(notes[1].content, /revisar manualmente/);
  assert.doesNotMatch(notes[1].content, /poco relacionada/);
  assert.ok(labels[1].includes('mb_ticket_escalated'));
  assert.deepEqual(handoffs, [[3, 6]]);

  const kyc = await processor.process({ ...base, id: 3, content: 'Mi KYC sigue pendiente de validación' });
  assert.equal(kyc.ticketId, 6);
  assert.deepEqual(handoffs, [[3, 6], [3, 6]]);
  assert.deepEqual(searches, [3]);
  assert.ok(notes.every(note => note.privateMessage));

  assert.deepEqual(await processor.process({ ...base, id: 4, inbox: { id: 2 }, content: 'Hola' }), { status: 'ignored', reason: 'outside_pilot_inbox' });
});


test('builds professional handoff acknowledgements with the real CRM ticket number', () => {
  const spanish = buildHandoffAcknowledgement(
    'Quisiera solicitar una revisión personalizada de un perfil empresarial internacional.',
    { id: 91, displayId: 17 }
  );
  assert.match(spanish, /revisión operativa personalizada/);
  assert.match(spanish, /equipo especializado/);
  assert.match(spanish, /ticket \*\*#17\*\*/);
  assert.match(spanish, /misma conversación/);

  const english = buildHandoffAcknowledgement(
    'I need a personalized review for an international business profile.',
    { id: 92, displayId: 18 }
  );
  assert.match(english, /personalized operational review/);
  assert.match(english, /specialized team/);
  assert.match(english, /ticket \*\*#18\*\*/);

  const fallback = buildHandoffAcknowledgement(
    'Necesito una revisión personalizada.',
    null,
    'ticket service unavailable'
  );
  assert.match(fallback, /Hemos registrado tu caso/);
  assert.doesNotMatch(fallback, /ticket \*\*#/);
  assert.doesNotMatch(fallback, /ticket service unavailable/);
});
