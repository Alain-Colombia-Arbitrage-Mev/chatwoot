import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MaintenanceManager,
  memoryPurgeConfirmation,
  purgeConfirmation
} from '../src/maintenance.js';

function buildManager({ conversationsByPage = [[]], portals = [], articlesBySlug = {} } = {}) {
  const operations = { deleted: [], purged: [], indexed: null, publicFaqAccountId: null };
  const manager = new MaintenanceManager(
    {
      chatwoot: {},
      memory: {},
      maintenance: { maxPages: 10, maxConversations: 100, maxArticles: 100 }
    },
    {
      chatwoot: {
        listConversations: async (_accountId, { page }) => ({
          payload: conversationsByPage[page - 1] || [],
          meta: conversationsByPage.flat().length
            ? { all_count: new Set(conversationsByPage.flat().map(item => item.id)).size }
            : {}
        }),
        deleteConversation: async (_accountId, conversationId) => {
          operations.deleted.push(conversationId);
        },
        listPortals: async () => portals,
        listPublishedArticles: async (_accountId, slug) => articlesBySlug[slug] || []
      },
      memory: {
        vectorEnabled: () => true,
        purgeChatMemory: async accountId => {
          operations.purged.push(accountId);
          return { deleted: true };
        },
        indexHelpCenterKnowledge: async (accountId, articles, options) => {
          operations.indexed = { accountId, articles, options };
          return { indexed: articles.length, removed: 1 };
        },
        indexPublicFaqKnowledge: async accountId => {
          operations.publicFaqAccountId = accountId;
          return { indexed: 24, removed: 0 };
        }
      }
    }
  );
  return { manager, operations };
}

test('refuses a destructive purge without the exact typed confirmation', async () => {
  const { manager, operations } = buildManager();
  await assert.rejects(
    manager.purgeConversations({ account_id: 2, confirm: 'BORRAR' }),
    error => error.code === 'confirmation_mismatch' && error.statusCode === 400
  );
  await assert.rejects(
    manager.purgeMemory({ account_id: 2, confirm: memoryPurgeConfirmation(3) }),
    error => error.code === 'confirmation_mismatch'
  );
  assert.deepEqual(operations.deleted, []);
  assert.deepEqual(operations.purged, []);
});

test('queues unique conversations page by page and purges their account chat memory', async () => {
  const { manager, operations } = buildManager({
    conversationsByPage: [
      [{ id: 11 }, { id: 12 }],
      [{ id: 12 }, { id: 13 }],
      []
    ]
  });

  const result = await manager.purgeConversations({
    account_id: 2,
    confirm: purgeConfirmation(2)
  });

  assert.deepEqual(operations.deleted, [11, 12, 13]);
  assert.deepEqual(operations.purged, [2]);
  assert.equal(result.conversations_found, 3);
  assert.equal(result.conversations_queued, 3);
  assert.equal(result.memories_purged, true);
});

test('reports conversations already queued when memory cleanup fails', async () => {
  const { manager } = buildManager({ conversationsByPage: [[{ id: 11 }]] });
  manager.memory.purgeChatMemory = async () => {
    throw new Error('qdrant unavailable');
  };

  const result = await manager.purgeConversations({
    account_id: 2,
    confirm: purgeConfirmation(2)
  });

  assert.equal(result.conversations_queued, 1);
  assert.equal(result.memories_purged, false);
  assert.equal(result.memory_error, 'qdrant unavailable');
});

test('does not purge memory when any conversation deletion request fails', async () => {
  const { manager, operations } = buildManager({ conversationsByPage: [[{ id: 11 }, { id: 12 }]] });
  manager.chatwootClient = () => ({
    listConversations: async () => ({ payload: [{ id: 11 }, { id: 12 }] }),
    deleteConversation: async (_accountId, id) => {
      if (id === 12) throw new Error('chatwoot unavailable');
      operations.deleted.push(id);
    }
  });

  await assert.rejects(
    manager.purgeConversations({ account_id: 2, confirm: purgeConfirmation(2) }),
    error => error.code === 'conversation_delete_incomplete'
  );
  assert.deepEqual(operations.purged, []);
});

test('syncs published articles across active portals and leaves manual knowledge untouched', async () => {
  const articles = {
    'guia-dracma': [
      { id: 7, slug: 'tarjeta', status: 'published', title: 'Tarjeta', content: 'Contenido actualizado' }
    ]
  };
  const { manager, operations } = buildManager({
    portals: [
      { slug: 'guia-dracma', archived: false },
      { slug: 'archivado', archived: true, meta: { published_count: 2 } }
    ],
    articlesBySlug: articles
  });

  const result = await manager.syncFaqs({ account_id: 2 });

  assert.deepEqual(result.portals, ['guia-dracma']);
  assert.equal(result.articles, 1);
  assert.equal(result.indexed, 25);
  assert.equal(operations.publicFaqAccountId, 2);
  assert.equal(operations.indexed.accountId, 2);
  assert.equal(operations.indexed.articles[0].content, 'Contenido actualizado');
  assert.deepEqual(operations.indexed.options, { portalSlugs: null });
});

test('uses the temporary admin API token for conversation inventory and deletion', async () => {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), headers: new Headers(init.headers) });
    const target = String(url);
    if (target.includes('/conversations?') && target.includes('page=1')) {
      return new Response(JSON.stringify({ data: { payload: [{ id: 44 }], meta: { all_count: 1 } } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const manager = new MaintenanceManager(
      {
        chatwoot: { baseUrl: 'http://web.railway.internal:3000', apiAccessToken: 'bot-token', timeoutMs: 1000 },
        memory: {},
        maintenance: { maxPages: 10, maxConversations: 100, maxArticles: 100 }
      },
      {
        memory: {
          vectorEnabled: () => true,
          purgeChatMemory: async () => ({ deleted: true })
        }
      }
    );

    const result = await manager.purgeConversations({
      account_id: 3,
      confirm: purgeConfirmation(3),
      chatwoot_api_token: 'admin-api-token'
    });

    assert.equal(result.conversations_queued, 1);
    assert.equal(requests[0].headers.get('api_access_token'), 'admin-api-token');
    assert.equal(requests[1].headers.get('api_access_token'), 'admin-api-token');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('uses the administrator session passed by Chatwoot for FAQ reads', async () => {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), headers: init.headers });
    if (String(url).endsWith('/portals')) {
      return new Response(JSON.stringify({ payload: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const manager = new MaintenanceManager(
      {
        chatwoot: {
          baseUrl: 'http://web.railway.internal:3000',
          apiAccessToken: 'agent-bot-token',
          timeoutMs: 1000
        },
        memory: {},
        maintenance: { maxPages: 10, maxConversations: 100, maxArticles: 100 }
      },
      {
        memory: {
          vectorEnabled: () => true,
          indexHelpCenterKnowledge: async () => ({ indexed: 0, removed: 0 }),
          indexPublicFaqKnowledge: async () => ({ indexed: 24, removed: 0 })
        }
      }
    );

    await manager.syncFaqs({
      account_id: 3,
      chatwoot_auth: {
        'access-token': 'admin-session-token',
        client: 'admin-client',
        uid: 'admin@example.com',
        'token-type': 'Bearer'
      }
    });

    assert.equal(requests[0].headers['access-token'], 'admin-session-token');
    assert.equal(requests[0].headers.client, 'admin-client');
    assert.equal(requests[0].headers.uid, 'admin@example.com');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fails closed when published FAQ counts do not match an empty article inventory', async () => {
  const { manager, operations } = buildManager({
    portals: [{ slug: 'guia-dracma', archived: false, meta: { published_count: 3 } }]
  });

  await assert.rejects(
    manager.syncFaqs({ account_id: 2 }),
    error => error.code === 'faq_inventory_mismatch'
  );
  assert.equal(operations.indexed, null);
});

test('limits stale FAQ cleanup to one portal when a portal is explicitly requested', async () => {
  const { manager, operations } = buildManager({
    portals: [
      { slug: 'guia-dracma', archived: false, meta: { published_count: 1 } },
      { slug: 'otra-guia', archived: false, meta: { published_count: 1 } }
    ],
    articlesBySlug: {
      'guia-dracma': [{ id: 1, status: 'published', content: 'Uno' }],
      'otra-guia': [{ id: 2, status: 'published', content: 'Dos' }]
    }
  });

  await manager.syncFaqs({ account_id: 2, portal_slug: 'guia-dracma' });

  assert.deepEqual(operations.indexed.options, { portalSlugs: ['guia-dracma'] });
  assert.equal(operations.indexed.articles.length, 1);
});
