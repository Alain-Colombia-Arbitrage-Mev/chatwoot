import { fetchJson } from './http.js';
import { GraphMemory } from './falkorGraph.js';
import { contactHash, deterministicPointId } from './security.js';
import { cleanText, redactPromptSensitiveText } from './triage.js';
import { faqKnowledgeDocuments } from './publicFaqs.js';

export class MemoryStore {
  constructor(config) {
    this.config = config;
    this.graph = new GraphMemory(config);
    this.collectionReady = false;
  }

  async related(payload) {
    if (!this.config.enabled || !this.vectorEnabled()) return [];
    const scope = this.chatScope(payload);
    const content = redactSensitiveText(payload.content).slice(0, this.config.storeMaxChars);
    if (!scope || !content) return [];

    const vector = await this.embed(`query: ${content}`);
    const hits = dedupeMemories(await this.search(scope, vector));
    if (!this.config.rerankEnabled || hits.length < 2) return hits;
    return this.rerank(content, hits).catch(() => hits);
  }

  chatScope(payload) {
    const accountId = positiveId(payload.account?.id);
    const conversationId = positiveId(payload.conversation?.id);
    const contactId = positiveId(payload.sender?.id);
    const { tenantId, botId } = this.config;
    if (!tenantId || !botId || !accountId || !conversationId || !contactId) return null;
    return {
      tenant_id: tenantId,
      account_id: Number(accountId),
      bot_id: botId,
      conversation_id: conversationId,
      contact_id: contactId
    };
  }

  async approvedKnowledge(payload) {
    if (!this.enabled() || !this.config.rerankEnabled) return [];
    const content = redactSensitiveText(payload.content);
    const accountId = Number(payload.account?.id);
    if (!content || !Number.isSafeInteger(accountId) || accountId <= 0) return [];
    let hits = [];
    if (this.vectorEnabled()) {
      const vector = await this.embed(`query: ${content}`);
      hits = await this.searchAccountKnowledge(payload, vector);
    }
    const graph = this.config.tenantId ? [] : await this.graph.related({ account: { id: accountId } });
    const approved = dedupeMemories([...hits, ...graph]).filter(hit => {
      const p = hit.payload || {};
      return Number(p.account_id) === accountId && p.kb_scope === 'account' &&
        (p.tenant_id || '') === (this.config.tenantId || '') &&
        ['chatwoot_kb_note', 'chatwoot_help_center', 'dracma_public_faq', 'falkordb_kb'].includes(p.source) &&
        cleanText(p.content || p.summary);
    });
    // Auto email replies require the reranker, including for a single candidate.
    return approved.length ? this.rerank(content, approved) : [];
  }

  async store(payload, triage, supportResult) {
    if (!this.enabled()) return false;
    const content = redactSensitiveText(payload.content).slice(0, this.config.storeMaxChars);
    if (!content) return false;

    const summary = redactSensitiveText(supportResult?.answer || content).slice(0, 700);
    if (payload.kb_scope !== 'account') {
      const scope = this.chatScope(payload);
      if (!scope || !this.vectorEnabled() || !payload.id || payload.source === 'chatwoot_backfill') return false;
      return this.storeVector(payload, null, triage, supportResult, summary, content, scope);
    }

    const hash = contactHash(payload);
    const stored = this.vectorEnabled() && await this.storeVector(payload, hash, triage, supportResult, summary, content).catch(() => false);
    if (this.config.tenantId) return stored;
    const graphStored = await this.graph.store({
      payload,
      contactHash: hash,
      triage,
      supportResult,
      summary,
      content
    }).catch(() => false);
    return stored || graphStored;
  }

  enabled() {
    return Boolean(
      this.config.enabled &&
      (this.vectorEnabled() || this.graph.enabled())
    );
  }

  vectorEnabled() {
    return Boolean(
      this.config.qdrantUrl &&
      this.config.openRouterApiKey
    );
  }

  async storeVector(payload, hash, triage, supportResult, summary, content, scope = null) {
    const vector = await this.embed(`passage: ${content}`);
    await this.ensureCollection();
    const identity = scope
      ? [JSON.stringify(scope)]
      : [...(this.config.tenantId ? [JSON.stringify(this.config.tenantId)] : []), payload.account?.id, payload.conversation?.id];
    const pointId = deterministicPointId(...identity, payload.id);
    await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points?wait=true`, {
      method: 'PUT',
      body: {
        points: [{
          id: pointId,
          vector,
          payload: {
            source: payload.source || 'chatwoot_webhook',
            kb_scope: payload.kb_scope || null,
            kb_title: payload.kb_title || null,
            ...(payload.kb_language ? { kb_language: payload.kb_language } : {}),
            ...(payload.kb_answer ? { kb_answer: redactSensitiveText(payload.kb_answer).slice(0, this.config.storeMaxChars) } : {}),
            ...(payload.kb_video_key ? { kb_video_key: payload.kb_video_key } : {}),
            kb_tags: Array.isArray(payload.kb_tags) ? payload.kb_tags : [],
            account_id: Number(payload.account?.id) || null,
            conversation_id: String(payload.conversation?.id || ''),
            message_id: String(payload.id || ''),
            chunk_index: Number.isFinite(payload.chunk_index) ? payload.chunk_index : null,
            message_count: Number.isFinite(payload.message_count) ? payload.message_count : null,
            ...(this.config.tenantId ? { tenant_id: this.config.tenantId } : {}),
            ...(scope || { contact_hash: hash }),
            category: triage.category,
            priority: triage.priority,
            support_reason: triage.reason,
            ai_escalate: Boolean(supportResult?.escalate),
            content,
            summary,
            created_at: new Date().toISOString()
          }
        }]
      }
    });
    return true;
  }

  async indexPublicFaqKnowledge(accountId) {
    if (!this.vectorEnabled()) return { indexed: 0, removed: 0, reason: 'qdrant_disabled' };
    const normalizedAccountId = Number(accountId);
    if (!Number.isSafeInteger(normalizedAccountId) || normalizedAccountId <= 0) {
      throw new Error('account_id must be a positive integer');
    }

    const docs = faqKnowledgeDocuments();
    const activeIds = new Set(docs.map(doc =>
      publicFaqPointId(this.config.tenantId, normalizedAccountId, doc.id)
    ));
    await this.ensureCollection();
    const existingIds = await this.listPublicFaqPointIds(normalizedAccountId);
    const now = new Date().toISOString();
    const points = [];
    for (const doc of docs) {
      const content = redactSensitiveText(
        `${doc.questions.join('\n')}\n${doc.answer}`
      ).slice(0, this.config.storeMaxChars);
      const vector = await this.embed(`passage: ${content}`);
      points.push({
        id: publicFaqPointId(this.config.tenantId, normalizedAccountId, doc.id),
        vector,
        payload: {
          source: 'dracma_public_faq',
          kb_scope: 'account',
          kb_title: doc.title,
          kb_answer: doc.answer.slice(0, this.config.storeMaxChars),
          kb_language: doc.language,
          kb_tags: ['faq', 'public-faq', doc.language],
          kb_faq_id: doc.id,
          account_id: normalizedAccountId,
          conversation_id: '',
          message_id: doc.id,
          ...(this.config.tenantId ? { tenant_id: this.config.tenantId } : {}),
          contact_hash: '',
          category: 'general',
          priority: 'normal',
          support_reason: 'dracma_public_faq_sync',
          ai_escalate: false,
          content,
          summary: doc.answer.slice(0, 700),
          created_at: now,
          updated_at: now
        }
      });
    }

    for (let offset = 0; offset < points.length; offset += 64) {
      await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points?wait=true`, {
        method: 'PUT',
        body: { points: points.slice(offset, offset + 64) }
      });
    }

    const staleIds = existingIds.filter(pointId => !activeIds.has(pointId));
    if (staleIds.length) {
      await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points/delete?wait=true`, {
        method: 'POST',
        body: { points: staleIds }
      });
    }
    return { indexed: points.length, removed: staleIds.length };
  }

  async listPublicFaqPointIds(accountId) {
    const ids = [];
    let offset = null;
    const must = [
      { key: 'account_id', match: { value: Number(accountId) } },
      { key: 'kb_scope', match: { value: 'account' } },
      { key: 'source', match: { value: 'dracma_public_faq' } },
      this.config.tenantId
        ? { key: 'tenant_id', match: { value: this.config.tenantId } }
        : { is_empty: { key: 'tenant_id' } }
    ];
    do {
      const body = {
        limit: 256,
        with_payload: false,
        with_vector: false,
        filter: { must }
      };
      if (offset !== null) body.offset = offset;
      const response = await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points/scroll`, {
        method: 'POST',
        body
      });
      const page = response?.result || {};
      const points = Array.isArray(page.points) ? page.points : [];
      ids.push(...points.map(point => point.id).filter(Boolean));
      offset = page.next_page_offset ?? null;
      if (points.length === 0) break;
    } while (offset !== null);
    return ids;
  }

  async ensureCollection() {
    if (this.collectionReady) return;
    const name = encodeURIComponent(this.config.collection);
    try {
      await this.qdrant(`/collections/${name}`);
    } catch (error) {
      if (!String(error.message).includes('404')) throw error;
      await this.qdrant(`/collections/${name}`, {
        method: 'PUT',
        body: {
          vectors: {
            size: this.config.embeddingDims,
            distance: 'Cosine'
          }
        }
      });
    }
    this.collectionReady = true;
  }

  async embed(input) {
    const response = await fetchJson(this.config.embeddingUrl, {
      method: 'POST',
      timeoutMs: this.config.timeoutMs,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.openRouterApiKey}`
      },
      body: {
        model: this.config.embeddingModel,
        input
      }
    });
    const vector = response?.data?.[0]?.embedding;
    if (!Array.isArray(vector) || vector.length !== this.config.embeddingDims) {
      throw new Error(`embedding dimension mismatch for ${this.config.embeddingModel}`);
    }
    return vector;
  }

  async search(scope, vector) {
    const response = await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points/query`, {
      method: 'POST',
      body: {
        query: vector,
        limit: this.config.searchLimit,
        with_payload: true,
        filter: {
          must: Object.entries(scope).map(([key, value]) => ({ key, match: { value } }))
        }
      }
    });
    const points = response?.result?.points;
    if (!Array.isArray(points)) return [];
    return points.filter(hit => Object.entries(scope).every(([key, value]) => hit.payload?.[key] === value) && !hit.payload.kb_scope);
  }

  async searchAccountKnowledge(payload, vector) {
    const response = await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points/query`, {
      method: 'POST',
      body: {
        query: vector,
        limit: this.config.searchLimit,
        with_payload: true,
        filter: {
          must: [
            { key: 'account_id', match: { value: Number(payload.account?.id) || 0 } },
            { key: 'kb_scope', match: { value: 'account' } },
            this.config.tenantId
              ? { key: 'tenant_id', match: { value: this.config.tenantId } }
              : { is_empty: { key: 'tenant_id' } }
          ]
        }
      }
    });
    return Array.isArray(response?.result?.points) ? response.result.points : [];
  }


  async purgeChatMemory(accountId, { conversationIds = null } = {}) {
    if (!this.vectorEnabled()) return { deleted: false, reason: 'qdrant_disabled', conversations: 0 };
    const normalizedAccountId = Number(accountId);
    if (!Number.isSafeInteger(normalizedAccountId) || normalizedAccountId <= 0) {
      throw new Error('account_id must be a positive integer');
    }

    const conversations = Array.isArray(conversationIds)
      ? Array.from(new Set(conversationIds.map(value => String(value)).filter(value => /^[1-9]\d*$/.test(value))))
      : [];
    const must = [
      { key: 'account_id', match: { value: normalizedAccountId } },
      this.config.tenantId
        ? { key: 'tenant_id', match: { value: this.config.tenantId } }
        : { is_empty: { key: 'tenant_id' } }
    ];
    if (conversations.length) {
      must.push({ key: 'conversation_id', match: { any: conversations } });
    }

    await this.ensureCollection();
    await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points/delete?wait=true`, {
      method: 'POST',
      body: {
        filter: {
          must,
          must_not: [
            { key: 'kb_scope', match: { value: 'account' } }
          ]
        }
      }
    });
    return {
      deleted: true,
      conversations: conversations.length || null,
      scope: conversations.length ? 'selected' : 'account'
    };
  }

  async indexHelpCenterKnowledge(accountId, articles, { portalSlugs = null } = {}) {
    if (!this.vectorEnabled()) return { indexed: 0, removed: 0, reason: 'qdrant_disabled' };
    const normalizedAccountId = Number(accountId);
    if (!Number.isSafeInteger(normalizedAccountId) || normalizedAccountId <= 0) {
      throw new Error('account_id must be a positive integer');
    }
    if (!Array.isArray(articles)) throw new Error('articles must be an array');

    const scopes = Array.isArray(portalSlugs)
      ? new Set(portalSlugs.map(slug => cleanText(slug)).filter(Boolean))
      : null;
    const published = articles
      .filter(article => article?.status === 'published' && cleanText(article.content))
      .filter(article => !scopes || scopes.has(cleanText(article.portal_slug || article.portal?.slug)))
      .map(article => ({
        ...article,
        pointId: helpCenterPointId(this.config.tenantId, normalizedAccountId, article.id)
      }));
    const activeIds = new Set(published.map(article => article.pointId));

    await this.ensureCollection();
    const existingIds = await this.listHelpCenterPointIds(normalizedAccountId, {
      portalSlugs: scopes ? [...scopes] : null
    });
    const points = [];
    for (const article of published) {
      const content = redactSensitiveText(cleanText(`${article.title || ''}\n\n${article.content || ''}`)).slice(0, this.config.storeMaxChars);
      const answer = redactSensitiveText(cleanText(article.content || '')).slice(0, this.config.storeMaxChars);
      const vector = await this.embed(`passage: ${content}`);
      points.push({
        id: article.pointId,
        vector,
        payload: {
          source: 'chatwoot_help_center',
          kb_scope: 'account',
          kb_title: cleanText(article.title || '').slice(0, 200),
          kb_answer: answer,
          kb_language: article.locale || '',
          kb_tags: Array.isArray(article.meta?.tags) ? article.meta.tags : [],
          kb_article_id: Number(article.id),
          kb_slug: article.slug || '',
          kb_portal_slug: cleanText(article.portal_slug || article.portal?.slug || ''),
          account_id: normalizedAccountId,
          conversation_id: '',
          message_id: `help-center:${article.id}`,
          ...(this.config.tenantId ? { tenant_id: this.config.tenantId } : {}),
          contact_hash: '',
          category: 'general',
          priority: 'normal',
          support_reason: 'chatwoot_help_center_sync',
          ai_escalate: false,
          content,
          summary: cleanText(article.description || article.content || '').slice(0, 700),
          created_at: new Date().toISOString(),
          updated_at: new Date(Number(article.updated_at) * 1000 || Date.now()).toISOString()
        }
      });
    }

    for (let offset = 0; offset < points.length; offset += 64) {
      await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points?wait=true`, {
        method: 'PUT',
        body: { points: points.slice(offset, offset + 64) }
      });
    }

    const staleIds = existingIds.filter(pointId => !activeIds.has(pointId));
    if (staleIds.length) {
      await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points/delete?wait=true`, {
        method: 'POST',
        body: {
          filter: {
            must: [{ has_id: staleIds }]
          }
        }
      });
    }
    return { indexed: points.length, removed: staleIds.length };
  }

  async listHelpCenterPointIds(accountId, { portalSlugs = null } = {}) {
    const ids = [];
    let offset = null;
    const scopes = Array.isArray(portalSlugs)
      ? Array.from(new Set(portalSlugs.map(slug => cleanText(slug)).filter(Boolean)))
      : [];
    do {
      const must = [
        { key: 'account_id', match: { value: Number(accountId) } },
        { key: 'kb_scope', match: { value: 'account' } },
        { key: 'source', match: { value: 'chatwoot_help_center' } },
        this.config.tenantId
          ? { key: 'tenant_id', match: { value: this.config.tenantId } }
          : { is_empty: { key: 'tenant_id' } }
      ];
      if (scopes.length) must.push({ key: 'kb_portal_slug', match: { any: scopes } });
      const body = {
        limit: 256,
        with_payload: false,
        with_vector: false,
        filter: { must }
      };
      if (offset !== null) body.offset = offset;
      const response = await this.qdrant(`/collections/${encodeURIComponent(this.config.collection)}/points/scroll`, {
        method: 'POST',
        body
      });
      const page = response?.result || {};
      const points = Array.isArray(page.points) ? page.points : [];
      ids.push(...points.map(point => point.id).filter(Boolean));
      offset = page.next_page_offset ?? null;
      if (points.length === 0) break;
    } while (offset !== null);
    return ids;
  }

  async rerank(query, hits) {
    const response = await fetchJson(this.config.rerankUrl, {
      method: 'POST',
      timeoutMs: this.config.timeoutMs,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.openRouterApiKey}`
      },
      body: {
        model: this.config.rerankModel,
        query,
        top_n: Math.min(hits.length, this.config.searchLimit),
        documents: hits.map(hit => ({ text: hit.payload?.content || hit.payload?.summary || '' }))
      }
    });
    const results = response?.results || [];
    return results
      .map(item => {
        const hit = hits[item.index];
        return hit ? { ...hit, rerank_score: item.relevance_score } : null;
      })
      .filter(Boolean);
  }

  qdrant(path, { method = 'GET', body } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.config.qdrantApiKey) headers['api-key'] = this.config.qdrantApiKey;
    return fetchJson(`${this.config.qdrantUrl}${path}`, {
      method,
      body,
      timeoutMs: this.config.timeoutMs,
      headers
    });
  }

  async check({ external = false } = {}) {
    if (!this.enabled()) return { enabled: false };
    const checks = {};

    if (this.vectorEnabled()) {
      try {
        await this.ensureCollection();
        checks.qdrant = {
          status: 'ok',
          collection: this.config.collection,
          target: safeUrlTarget(this.config.qdrantUrl)
        };
      } catch (error) {
        checks.qdrant = {
          status: 'error',
          error: error.message,
          target: safeUrlTarget(this.config.qdrantUrl)
        };
      }
    } else {
      checks.qdrant = { status: 'disabled' };
    }

    try {
      checks.falkordb = await this.graph.check();
    } catch (error) {
      checks.falkordb = { status: 'error', error: error.message };
    }

    checks.reranker = {
      status: this.config.rerankEnabled && this.config.openRouterApiKey ? 'configured' : 'disabled',
      model: this.config.rerankModel,
      target: safeUrlTarget(this.config.rerankUrl)
    };

    if (external && checks.reranker.status === 'configured') {
      try {
        await this.rerank('health check', [{ payload: { content: 'health check' } }]);
        checks.reranker.status = 'ok';
      } catch (error) {
        checks.reranker = { ...checks.reranker, status: 'error', error: error.message };
      }
    }

    const failed = Object.values(checks).some(check => check?.status === 'error');
    return { enabled: true, status: failed ? 'error' : 'ok', checks };
  }
}

function safeUrlTarget(value) {
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ''}${url.pathname === '/' ? '' : url.pathname}`;
  } catch {
    return '';
  }
}

function dedupeMemories(memories) {
  const seen = new Set();
  return memories.filter(memory => {
    const payload = memory.payload || {};
    const key = [
      payload.source || 'qdrant',
      payload.message_id || '',
      payload.conversation_id || '',
      payload.summary || payload.content || ''
    ].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function redactSensitiveText(text) {
  return redactPromptSensitiveText(text);
}

function helpCenterPointId(tenantId, accountId, articleId) {
  return deterministicPointId('chatwoot_help_center', tenantId || '', accountId, articleId);
}

function publicFaqPointId(tenantId, accountId, documentId) {
  return deterministicPointId('dracma_public_faq', tenantId || '', accountId, documentId);
}

function positiveId(value) {
  const id = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
}
