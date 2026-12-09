import { ChatwootClient } from './chatwootClient.js';
import { MemoryStore } from './memoryStore.js';

export class MaintenanceManager {
  constructor(config, deps = {}) {
    this.config = config;
    this.baseChatwoot = deps.chatwoot || new ChatwootClient(config.chatwoot);
    this.memory = deps.memory || new MemoryStore(config.memory);
  }

  async purgeConversations(raw = {}) {
    const accountId = validatedAccountId(raw);
    const apiToken = raw.chatwoot_api_token;
    requireConfirmation(raw, purgeConfirmation(accountId));
    if (!this.memory.vectorEnabled()) {
      throw new MaintenanceError('memory_not_configured', 503);
    }

    const chatwoot = apiToken ? this.chatwootWithApiToken(apiToken) : this.chatwootClient(raw);
    const conversations = await this.listAllConversations(accountId, chatwoot);
    const failures = [];
    let queued = 0;

    for (const conversation of conversations) {
      try {
        await chatwoot.deleteConversation(accountId, conversation.id);
        queued += 1;
      } catch (error) {
        failures.push({ conversation_id: conversation.id, error: safeError(error) });
      }
    }

    if (failures.length) {
      throw new MaintenanceError('conversation_delete_incomplete', 502);
    }

    let memoryResult;
    let memoryError = null;
    try {
      memoryResult = await this.memory.purgeChatMemory(accountId);
    } catch (error) {
      memoryError = safeError(error);
    }
    return {
      account_id: accountId,
      conversations_found: conversations.length,
      conversations_queued: queued,
      memories_purged: Boolean(memoryResult?.deleted),
      ...(memoryError ? { memory_error: memoryError } : {}),
      failures,
      note: 'Chatwoot deletion is processed asynchronously by DeleteObjectJob.'
    };
  }

  async purgeMemory(raw = {}) {
    const accountId = validatedAccountId(raw);
    requireConfirmation(raw, memoryPurgeConfirmation(accountId));
    if (!this.memory.vectorEnabled()) {
      throw new MaintenanceError('memory_not_configured', 503);
    }

    const result = await this.memory.purgeChatMemory(accountId);
    return { account_id: accountId, ...result };
  }

  async syncFaqs(raw = {}) {
    const accountId = validatedAccountId(raw);
    const apiToken = raw.chatwoot_api_token;
    if (!this.memory.vectorEnabled()) {
      throw new MaintenanceError('memory_not_configured', 503);
    }

    const chatwoot = apiToken ? this.chatwootWithApiToken(apiToken) : this.chatwootClient(raw);
    const portals = await chatwoot.listPortals(accountId);
    const requestedSlug = String(raw.portal_slug ?? raw.portalSlug ?? '').trim();
    const selectedPortals = requestedSlug
      ? portals.filter(portal => portal.slug === requestedSlug)
      : portals.filter(portal => portal.archived !== true);
    if (requestedSlug && selectedPortals.length === 0) {
      throw new MaintenanceError('portal_not_found', 404);
    }

    const articles = [];
    const portalSlugs = selectedPortals.map(portal => portal.slug);
    for (const portalSlug of portalSlugs) {
      const portalArticles = await chatwoot.listPublishedArticles(accountId, portalSlug);
      articles.push(...portalArticles.map(article => ({ ...article, portal_slug: portalSlug })));
      if (articles.length > this.config.maintenance.maxArticles) {
        throw new MaintenanceError('article_limit_exceeded', 422);
      }
    }
    const hasPublishedArticles = selectedPortals.some(portal => Number(portal.meta?.published_count) > 0);
    if (portalSlugs.length > 0 && articles.length === 0 && hasPublishedArticles) {
      throw new MaintenanceError('faq_inventory_mismatch', 502);
    }
    const helpCenterResult = await this.memory.indexHelpCenterKnowledge(accountId, articles, {
      portalSlugs: requestedSlug ? portalSlugs : null
    });
    const publicFaqResult = await this.memory.indexPublicFaqKnowledge(accountId);
    return {
      account_id: accountId,
      portals: portalSlugs,
      articles: articles.length,
      indexed: Number(helpCenterResult.indexed || 0) + Number(publicFaqResult.indexed || 0),
      removed: Number(helpCenterResult.removed || 0) + Number(publicFaqResult.removed || 0),
      help_center: helpCenterResult,
      public_faq: publicFaqResult
    };
  }

  async listAllConversations(accountId, chatwoot) {
    const conversations = [];
    const seen = new Set();
    for (let page = 1; page <= this.config.maintenance.maxPages; page += 1) {
      const { payload, meta } = await chatwoot.listConversations(accountId, {
        page,
        status: 'all',
        assigneeType: 'all'
      });
      let added = 0;
      for (const conversation of payload) {
        const id = positiveId(conversation?.id);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        conversations.push({ ...conversation, id });
        added += 1;
      }
      if (conversations.length > this.config.maintenance.maxConversations) {
        throw new MaintenanceError('conversation_limit_exceeded', 422);
      }
      const total = Number(meta?.all_count);
      if (Number.isSafeInteger(total) && conversations.length >= total) break;
      if (payload.length === 0 || added === 0) break;
    }
    return conversations;
  }

  chatwootWithApiToken(token) {
    return new ChatwootClient({
      ...this.config.chatwoot,
      apiAccessToken: token
    });
  }

  chatwootClient(raw) {
    const auth = raw.chatwoot_auth || {};
    const token = auth['access-token'];
    if (!token) return this.baseChatwoot;

    return new ChatwootClient({
      ...this.config.chatwoot,
      authHeaders: {
        'access-token': token,
        client: auth.client,
        uid: auth.uid,
        'token-type': auth['token-type'] || 'Bearer'
      }
    });
  }
}

export class MaintenanceError extends Error {
  constructor(code, statusCode) {
    super(code);
    this.name = 'MaintenanceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function purgeConfirmation(accountId) {
  return `BORRAR CONVERSACIONES ${accountId}`;
}

export function memoryPurgeConfirmation(accountId) {
  return `BORRAR MEMORIA ${accountId}`;
}

function validatedAccountId(raw) {
  const accountId = positiveId(raw.account_id ?? raw.accountId);
  if (!accountId) throw new MaintenanceError('account_id_required', 400);
  return accountId;
}

function requireConfirmation(raw, expected) {
  if (String(raw.confirm ?? '').trim() !== expected) {
    throw new MaintenanceError('confirmation_mismatch', 400);
  }
}

function safeError(error) {
  return String(error?.message || error || 'unknown_error').slice(0, 240);
}

function positiveId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}
