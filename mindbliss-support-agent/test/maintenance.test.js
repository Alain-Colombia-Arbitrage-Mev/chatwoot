import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MaintenanceManager,
  memoryPurgeConfirmation,
  purgeConfirmation
} from '../src/maintenance.js';

function buildManager({ conversationsByPage = [[]], portals = [], articlesBySlug = {} } = {}) {
  const operations = { deleted: [], purged: [], indexed: null };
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
  manager.chatwoot.deleteConversation = async (_accountId, id) => {
    if (id === 12) throw new Error('chatwoot unavailable');
    operations.deleted.push(id);
  };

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
  assert.equal(result.indexed, 1);
  assert.equal(operations.indexed.accountId, 2);
  assert.equal(operations.indexed.articles[0].content, 'Contenido actualizado');
  assert.deepEqual(operations.indexed.options, { portalSlugs: null });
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
