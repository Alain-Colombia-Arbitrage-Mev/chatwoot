import assert from 'node:assert/strict';
import test from 'node:test';
import { SupportBrain, pseudonymousUser } from '../src/supportBrain.js';

test('email LLM can only select an existing approved document', async () => {
  let output = '{"source_id":"K1","language":"es","answer":"Invented content"}';
  const brain = new SupportBrain({ provider: 'openrouter', openRouter: {
    apiKey: 'test', chatUrl: 'https://openrouter.ai/api/v1/chat/completions', model: 'upstage/solar-pro4'
  } }, { fetchJson: async (_url, request) => {
    assert.equal(request.body.model, 'upstage/solar-pro4');
    assert.equal(request.body.temperature, 0);
    assert.deepEqual(request.body.provider, { data_collection: 'deny', require_parameters: true });
    assert.deepEqual(request.body.response_format, { type: 'json_object' });
    assert.deepEqual(request.body.reasoning, { effort: 'none' });
    return { choices: [{ message: { content: output } }] };
  } });
  const knowledge = [{ payload: { content: 'Approved response' } }];
  assert.equal(await brain.selectEmailKnowledge('question', knowledge, 'Company Two'), knowledge[0]);
  for (const invalid of ['{"source_id":"K99"}', '{"source_id":null}', 'arbitrary prose']) {
    output = invalid;
    assert.equal(await brain.selectEmailKnowledge('question', knowledge, 'Company Two'), null);
  }
});

test('chat selector sends Nemotron the scoped history and only returns the selected FAQ', async () => {
  const faq = { payload: { content: 'Horario aprobado', kb_language: 'es' } };
  const brain = new SupportBrain({ provider: 'openrouter', openRouter: {
    apiKey: 'test', chatUrl: 'https://openrouter.ai/api/v1/chat/completions', model: 'nvidia/nemotron-3.5-lightning'
  } }, { fetchJson: async (_url, { body }) => {
    assert.equal(body.model, 'nvidia/nemotron-3.5-lightning');
    assert.deepEqual(JSON.parse(body.messages[1].content), {
      question: '¿Y el sábado?', history: ['Pregunta sobre horario'],
      knowledge: [{ source_id: 'K1', language: 'es', content: 'Horario aprobado' }]
    });
    assert.match(body.messages[0].content, /compras o activación/);
    assert.match(body.messages[0].content, /No inventes beneficios/);
    return { choices: [{ message: { content: '{"source_id":"K1","language":"es","answer":"Dato inventado"}' } }] };
  } });
  assert.equal(await brain.selectChatKnowledge('¿Y el sábado?', [faq], [{ payload: { summary: 'Pregunta sobre horario' } }]), faq);
  const englishFaq = { payload: { content: 'Approved hours', kb_language: 'en' } };
  const respond = content => async () => ({ choices: [{ message: { content } }] });
  brain.fetchJson = respond('{"source_id":"K2","language":"en"}');
  assert.equal(await brain.selectChatKnowledge('Are you open on Saturday?', [faq, englishFaq], []), englishFaq);
  assert.equal(brain.lastSelectionFailure, '');
  brain.fetchJson = respond('{"source_id":"K1","language":"en"}');
  assert.equal(await brain.selectChatKnowledge('Are you open on Saturday?', [faq], []), null);
  assert.equal(brain.lastSelectionFailure, 'knowledge_language_mismatch');
  brain.fetchJson = respond('{"source_id":"K1"}');
  assert.equal(await brain.selectChatKnowledge('Saturday?', [faq], []), null);
  assert.equal(brain.lastSelectionFailure, 'knowledge_language_mismatch');
});

test('calls legacy Dracma support brain with service token', async () => {
  const calls = [];
  const brain = new SupportBrain({
    provider: 'dracma',
    url: 'http://mindbrain-vp-support:9096',
    token: 'support-token',
    timeoutMs: 1234
  }, {
    fetchJson: async (url, options) => {
      calls.push({ url, options });
      return { answer: 'Respuesta legacy.', escalate: false, sources: [] };
    }
  });

  const result = await brain.ask('Mensaje de soporte', 'cliente@example.com');

  assert.equal(result.answer, 'Respuesta legacy.');
  assert.equal(calls[0].url, 'http://mindbrain-vp-support:9096/api/support/chat');
  assert.equal(calls[0].options.timeoutMs, 1234);
  assert.equal(calls[0].options.headers['X-VP-Service-Token'], 'support-token');
  assert.equal(calls[0].options.headers['X-VP-User-Email'], 'cliente@example.com');
  assert.equal(calls[0].options.body.message, 'Mensaje de soporte');
});

test('calls OpenRouter with solar-pro4 and parses strict support json', async () => {
  const calls = [];
  const brain = new SupportBrain({
    provider: 'openrouter',
    openRouter: {
      apiKey: 'or-key',
      chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
      model: 'upstage/solar-pro4',
      referer: 'https://soporte.dracma.club',
      appTitle: 'Dracma Chatwoot Support Agent',
      timeoutMs: 90000,
      maxTokens: 700,
      temperature: 0.2,
      maxAnswerChars: 1800
    }
  }, {
    fetchJson: async (url, options) => {
      calls.push({ url, options });
      return {
        choices: [{
          message: {
            content: '{"answer":"Validaremos el OTP y el telefono antes de cerrar el caso.","escalate":false,"sources":[{"title":"KB OTP","score":0.91}]}'
          }
        }],
        usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 }
      };
    }
  });

  const result = await brain.ask('No llega el codigo OTP', 'cliente@example.com');
  const request = calls[0];

  assert.equal(request.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.timeoutMs, 90000);
  assert.equal(request.options.headers.Authorization, 'Bearer or-key');
  assert.equal(request.options.headers['HTTP-Referer'], 'https://soporte.dracma.club');
  assert.equal(request.options.headers['X-OpenRouter-Title'], 'Dracma Chatwoot Support Agent');
  assert.equal(request.options.body.model, 'upstage/solar-pro4');
  assert.deepEqual(request.options.body.provider, { data_collection: 'deny' });
  assert.equal(request.options.body.messages[0].role, 'system');
  assert.equal(request.options.body.messages[1].role, 'user');
  assert.equal(request.options.body.messages[1].content, 'No llega el codigo OTP');
  assert.notEqual(request.options.body.user, 'cliente@example.com');
  assert.equal(request.options.body.user, pseudonymousUser('cliente@example.com'));
  assert.match(request.options.body.user, /^chatwoot:[a-f0-9]{32}$/);

  assert.equal(result.answer, 'Validaremos el OTP y el telefono antes de cerrar el caso.');
  assert.equal(result.escalate, false);
  assert.deepEqual(result.sources, [{ title: 'KB OTP', score: 0.91 }]);
  assert.equal(result.provider, 'openrouter');
  assert.equal(result.model, 'upstage/solar-pro4');
  assert.equal(result.usage.total_tokens, 22);
});

test('escalates OpenRouter non-json responses instead of trusting free text', async () => {
  const brain = new SupportBrain({
    provider: 'openrouter',
    openRouter: {
      apiKey: 'or-key',
      chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
      model: 'upstage/solar-pro4',
      timeoutMs: 90000,
      maxTokens: 700,
      temperature: 0.2,
      maxAnswerChars: 80
    }
  }, {
    fetchJson: async () => ({
      choices: [{ message: { content: 'No puedo confirmar el estado de cuenta sin validacion.' } }]
    })
  });

  const result = await brain.ask('Revise mi saldo', 'cliente@example.com');

  assert.equal(result.escalate, true);
  assert.equal(result.answer, 'No puedo confirmar el estado de cuenta sin validacion.');
  assert.deepEqual(result.sources, []);
});


test('composes a grounded answer only from approved sources and confidence threshold', async () => {
  let output = '{"answer":"Para pedir la tarjeta física entra a app.dracma.club, abre Tarjetas y elige Solicitar tarjetas.","used_sources":["K1"],"confidence":0.91,"language":"es","escalate":false}';
  let firstCall = true;
  const brain = new SupportBrain({ provider: 'openrouter', openRouter: {
    apiKey: 'test', chatUrl: 'https://openrouter.ai/api/v1/chat/completions', model: 'test-model', maxAnswerChars: 700
  } }, { fetchJson: async (_url, request) => {
    assert.equal(request.body.temperature, 0.2);
    assert.deepEqual(request.body.response_format, { type: 'json_object' });
    if (firstCall) {
      firstCall = false;
      assert.match(request.body.messages[0].content, /StoryBrand/);
      assert.match(request.body.messages[0].content, /No inventes precios/);
      assert.match(request.body.messages[0].content, /asesor de ventas/);
      assert.match(request.body.messages[0].content, /PNL ética/);
      assert.match(request.body.messages[0].content, /recomienda primero la tarjeta física/);
      assert.equal(JSON.parse(request.body.messages[1].content).sales, true);
      assert.equal(JSON.parse(request.body.messages[1].content).preferPhysical, true);
    }
    return { choices: [{ message: { content: output } }] };
  } });
  const knowledge = [{ payload: { kb_title: 'Solicitar tarjeta física', kb_answer: 'Entra a Tarjetas.', kb_language: 'es' } }];
  const composed = await brain.composeKnowledgeAnswer({ question: '¿Cómo pido la tarjeta física?', sales: true }, knowledge, { minConfidence: 0.7 });
  assert.ok(composed);
  assert.match(composed.answer, /app\.dracma\.club/);
  assert.deepEqual(composed.sources, [{ title: 'Solicitar tarjeta física' }]);
  assert.equal(composed.recommendedProduct, 'physical');

  output = '{"answer":"Respuesta inventada","used_sources":["K1"],"confidence":0.2,"language":"es","escalate":false}';
  assert.equal(await brain.composeKnowledgeAnswer({ question: 'x' }, knowledge), null);
  assert.equal(brain.lastComposeFailure, 'compose_low_confidence');

  output = '{"answer":"","used_sources":[],"confidence":0.9,"language":"es","escalate":true}';
  assert.equal(await brain.composeKnowledgeAnswer({ question: 'x' }, knowledge), null);
  assert.equal(brain.lastComposeFailure, 'compose_escalated');
});

test('suggests a reviewable FAQ draft from approved memory', async () => {
  const brain = new SupportBrain({ provider: 'openrouter', openRouter: {
    apiKey: 'test', chatUrl: 'https://openrouter.ai/api/v1/chat/completions', model: 'test-model'
  } }, { fetchJson: async (_url, request) => {
    assert.match(request.body.messages[0].content, /borrador para revisión humana/);
    return { choices: [{ message: { content: '{"title":"Cómo pedir la tarjeta física","question":"¿Cómo pido la tarjeta física?","answer":"Entra a app.dracma.club y elige Tarjetas.","tags":["tarjetas","solicitud"],"confidence":0.8,"language":"es","needs_review":true}' } }] };
  } });
  const draft = await brain.suggestFaq('¿Cómo pido la tarjeta física?', [{ payload: { kb_answer: 'Entra a app.dracma.club.' } }]);
  assert.equal(draft.needs_review, true);
  assert.equal(draft.title, 'Cómo pedir la tarjeta física');
  assert.deepEqual(draft.tags, ['tarjetas', 'solicitud']);
  assert.equal(draft.confidence, 0.8);
});
