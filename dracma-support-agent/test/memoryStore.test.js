import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryStore } from '../src/memoryStore.js';

test('email knowledge excludes foreign and unapproved memories before reranking', async () => {
  const store = new MemoryStore({ enabled: true, rerankEnabled: true, qdrantUrl: 'http://qdrant:6333', openRouterApiKey: 'test' });
  store.embed = async () => [];
  store.searchAccountKnowledge = async () => [
    { payload: { account_id: 2, kb_scope: 'account', source: 'chatwoot_kb_note', content: 'approved' } },
    { payload: { account_id: 3, kb_scope: 'account', source: 'chatwoot_kb_note', content: 'foreign' } },
    { payload: { account_id: 2, source: 'chatwoot_resolution', content: 'unreviewed generated answer' } },
    { payload: { account_id: 2, kb_scope: 'account', kb_language: 'en', source: 'dracma_public_faq', content: 'How long does KYC take? KYC takes up to 48 hours.' } }
  ];
  store.graph.related = async () => [];
  let rerankCalls = 0;
  store.rerank = async (_query, hits) => {
    rerankCalls += 1;
    assert.equal(hits.length, 2);
    assert.match(hits.find(hit => hit.payload.source === 'dracma_public_faq').payload.content, /48 hours/);
    return hits;
  };
  assert.equal((await store.approvedKnowledge({ account: { id: 2 }, content: 'support question' })).length, 2);
  assert.equal(rerankCalls, 1);
  store.rerank = async () => { throw new Error('reranker offline'); };
  await assert.rejects(store.approvedKnowledge({ account: { id: 2 }, content: 'support question' }), /reranker offline/);
});

test('qdrant requests omit api-key header when local qdrant has no key', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    calls.push(init);
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const store = new MemoryStore({
      enabled: true,
      qdrantUrl: 'http://qdrant:6333',
      qdrantApiKey: '',
      openRouterApiKey: 'or-key',
      falkorEnabled: false,
      timeoutMs: 1000
    });
    await store.qdrant('/collections/chatwoot_memory');
    assert.equal(Object.hasOwn(calls[0].headers, 'api-key'), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('stores knowledge metadata in qdrant payload', async () => {
  const bodies = [];
  const store = new MemoryStore({
    enabled: true,
    qdrantUrl: 'http://qdrant:6333',
    qdrantApiKey: '',
    openRouterApiKey: 'or-key',
    collection: 'chatwoot_memory',
    embeddingDims: 2,
    storeMaxChars: 4000,
    timeoutMs: 1000
  });
  store.embed = async () => [0.1, 0.2];
  store.ensureCollection = async () => {};
  store.qdrant = async (_path, options) => bodies.push(options.body);

  await store.storeVector({
    source: 'chatwoot_kb_note',
    kb_scope: 'account',
    kb_title: 'OTP SMS',
    kb_tags: ['otp'],
    kb_answer: 'Consulta el tutorial.',
    kb_video_key: 'perfil.mp4',
    account: { id: 2 },
    conversation: { id: 15 },
    id: 'kb:88'
  }, 'hash', {
    category: 'auth',
    priority: 'normal',
    reason: 'knowledge_base'
  }, {
    escalate: false
  }, 'summary', 'content');

  const payload = bodies[0].points[0].payload;
  assert.equal(payload.source, 'chatwoot_kb_note');
  assert.equal(payload.kb_scope, 'account');
  assert.equal(payload.kb_title, 'OTP SMS');
  assert.deepEqual(payload.kb_tags, ['otp']);
  assert.equal(payload.kb_answer, 'Consulta el tutorial.');
  assert.equal(payload.kb_video_key, 'perfil.mp4');
});

test('chat memory is isolated by installation, account, bot, contact and conversation', async () => {
  const settings = {
    enabled: true, qdrantUrl: 'http://qdrant:6333', openRouterApiKey: 'test',
    collection: 'chatwoot_memory', storeMaxChars: 4000, searchLimit: 5,
    tenantId: 'installation-a', botId: '7', rerankEnabled: false
  };
  const payload = { id: 1, content: 'OTP 123456 for user@example.com', account: { id: 2 }, conversation: { id: 15 }, sender: { id: 23 } };
  const points = new Map();
  const makeStore = (overrides = {}) => {
    const store = new MemoryStore({ ...settings, ...overrides });
    store.embed = async input => {
      assert.doesNotMatch(input, /123456|user@example\.com/);
      return [0.1, 0.2];
    };
    store.graph.related = async () => { throw new Error('unexpected graph read'); };
    store.graph.store = async () => { throw new Error('unexpected graph write'); };
    store.qdrant = async (_path, { method, body } = {}) => {
      if (method === 'PUT') {
        for (const point of body.points) points.set(point.id, point);
      }
      if (method === 'POST') {
        assert.equal(body.filter.must.length, 5);
        return { result: { points: [...points.values()].filter(point => body.filter.must.every(
          ({ key, match }) => point.payload[key] === match.value
        )) } };
      }
    };
    return store;
  };
  const store = makeStore();
  const triage = { category: 'auth', priority: 'high' };
  assert.equal(await store.store(payload, triage, { answer: 'Datos 123456 user@example.com' }), true);
  assert.equal(await store.store(payload, triage, { answer: 'Datos 123456 user@example.com' }), true);
  assert.equal(points.size, 1);
  const [hit] = await store.related(payload);
  assert.doesNotMatch(hit.payload.summary, /123456|user@example\.com/);
  for (const other of [
    { ...payload, account: { id: 3 } }, { ...payload, conversation: { id: 16 } },
    { ...payload, sender: { id: 24 } }, { ...payload, sender: { email: 'user@example.com' } }
  ]) {
    assert.deepEqual(await store.related(other), []);
  }
  for (const other of [{ botId: '8' }, { tenantId: 'installation-b' }, { tenantId: '' }]) {
    assert.deepEqual(await makeStore(other).related(payload), []);
  }
  assert.equal(await store.store({ ...payload, sender: {} }, triage, {}), false);
  assert.equal(await makeStore({ botId: '8' }).store(payload, triage, {}), true);
  assert.equal(await makeStore({ tenantId: 'installation-b' }).store(payload, triage, {}), true);
  assert.equal(points.size, 3);
  assert.equal((await store.related(payload)).length, 1);
});

test('readiness reports redacted qdrant and reranker targets', async () => {
  const store = new MemoryStore({
    enabled: true,
    qdrantUrl: 'http://:secret@mindbrain-qdrant:6333',
    qdrantApiKey: '',
    openRouterApiKey: 'or-key',
    collection: 'chatwoot_memory',
    embeddingDims: 2,
    rerankEnabled: true,
    rerankUrl: 'https://openrouter.ai/api/v1/rerank',
    rerankModel: 'cohere/rerank-4-pro',
    falkorEnabled: false,
    timeoutMs: 1000
  });
  store.ensureCollection = async () => {};

  const result = await store.check();

  assert.equal(result.checks.qdrant.target, 'http://mindbrain-qdrant:6333');
  assert.equal(result.checks.reranker.target, 'https://openrouter.ai/api/v1/rerank');
});

test('indexes bilingual canonical FAQs into isolated Qdrant knowledge', async () => {
  const calls = [];
  const store = new MemoryStore({
    enabled: true,
    qdrantUrl: 'http://qdrant:6333',
    qdrantApiKey: '',
    openRouterApiKey: 'or-key',
    collection: 'chatwoot_memory',
    tenantId: 'dracma-test',
    embeddingDims: 2,
    storeMaxChars: 4000,
    timeoutMs: 1000,
    falkorEnabled: false
  });
  store.ensureCollection = async () => {};
  store.listPublicFaqPointIds = async () => [];
  store.embed = async input => {
    assert.match(input, /passage:/);
    return [0.1, 0.2];
  };
  store.qdrant = async (path, options) => {
    calls.push({ path, options });
    return { result: {} };
  };

  const result = await store.indexPublicFaqKnowledge(2);

  assert.deepEqual(result, { indexed: 40, removed: 0 });
  const { options } = calls.find(call => call.path.includes('/points?wait=true') && call.options.method === 'PUT');
  assert.equal(options.body.points.length, 40);
  assert.deepEqual(new Set(options.body.points.map(point => point.payload.kb_language)), new Set(['es', 'en']));
  const englishKyc = options.body.points.find(point =>
    point.payload.kb_faq_id === 'public-faq:kyc-pending:en'
  );
  assert.ok(englishKyc);
  assert.equal(englishKyc.payload.source, 'dracma_public_faq');
  assert.equal(englishKyc.payload.tenant_id, 'dracma-test');
  assert.match(englishKyc.payload.content, /What happens if my KYC says pending/);
  assert.match(englishKyc.payload.content, /48 hours/);
  assert.equal(englishKyc.payload.kb_answer.includes('soporte@dracma.club'), true);
  assert.match(englishKyc.payload.content, /correo-redactado/);
});


test('canonical FAQ sync removes only stale public FAQ points', async () => {
  const bodies = [];
  const store = new MemoryStore({
    enabled: true,
    qdrantUrl: 'http://qdrant:6333',
    qdrantApiKey: '',
    openRouterApiKey: 'or-key',
    collection: 'chatwoot_memory',
    tenantId: 'dracma-test',
    embeddingDims: 2,
    storeMaxChars: 4000,
    timeoutMs: 1000,
    falkorEnabled: false
  });
  store.ensureCollection = async () => {};
  store.listPublicFaqPointIds = async () => ['stale-point'];
  store.embed = async () => [0.1, 0.2];
  store.qdrant = async (_path, options) => {
    bodies.push(options.body);
    return { result: {} };
  };

  const result = await store.indexPublicFaqKnowledge(2);

  assert.deepEqual(result, { indexed: 40, removed: 1 });
  assert.deepEqual(bodies.at(-1), { points: ['stale-point'] });
});
