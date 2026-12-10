const TRUE_VALUES = new Set(['1', 'true', 'yes', 'y', 'on', 'enabled']);
const FALSE_VALUES = new Set(['0', 'false', 'no', 'n', 'off', 'disabled']);
const SUPPORT_AI_PROVIDERS = new Set(['dracma', 'openrouter']);

export function readConfig(env = process.env) {
  const supportProvider = String(env.SUPPORT_AI_PROVIDER || 'dracma').trim().toLowerCase();
  const sharedOpenRouterApiKey = env.OPENROUTER_API_KEY || '';
  const openRouterChatApiKey = env.OPENROUTER_CHAT_API_KEY || sharedOpenRouterApiKey;
  const openRouterMemoryApiKey = env.OPENROUTER_MEMORY_API_KEY || sharedOpenRouterApiKey || env.OPENROUTER_CHAT_API_KEY || '';

  const cfg = {
    env: env.NODE_ENV || 'development',
    port: intFrom(env.PORT, 9108),
    webhookSecret: env.CHATWOOT_WEBHOOK_SECRET || '',
    webhookToleranceSeconds: intFrom(env.CHATWOOT_WEBHOOK_TOLERANCE_SECONDS, 300),
    maxBodyBytes: intFrom(env.CHATWOOT_WEBHOOK_MAX_BODY_BYTES, 256 * 1024),
    chatwoot: {
      webhookInboxFile: env.CHATWOOT_WEBHOOK_INBOX_FILE || '/app/data/webhook-inbox',
      ticketLedgerFile: env.SUPPORT_TICKET_LEDGER_FILE || '/app/data/crm-tickets.json',
      baseUrl: stripTrailingSlash(env.CHATWOOT_BASE_URL || 'http://rails:3000'),
      apiAccessToken: env.CHATWOOT_API_ACCESS_TOKEN || '',
      supportApiAccessToken: env.SUPPORT_API_ACCESS_TOKEN || '',
      timeoutMs: intFrom(env.CHATWOOT_API_TIMEOUT_MS, 15000),
      pilotAccountId: intFrom(env.CHATWOOT_PILOT_ACCOUNT_ID, 0),
      pilotInboxIds: idListFrom(env.CHATWOOT_PILOT_INBOX_IDS || env.CHATWOOT_PILOT_INBOX_ID),
      pilotInboxId: intFrom(env.CHATWOOT_PILOT_INBOX_ID, 0),
      publicReplies: boolFrom(env.CHATWOOT_AI_PUBLIC_REPLIES, false),
      openOnEscalate: boolFrom(env.CHATWOOT_OPEN_ON_ESCALATE, true),
      teamMap: mapFrom(env.CHATWOOT_PRIORITY_TEAM_MAP || ''),
      labelPrefix: env.CHATWOOT_AI_LABEL_PREFIX || 'dracma_ai',
      notePrefix: env.CHATWOOT_AI_NOTE_PREFIX || 'Dracma',
      forwardedProto: env.CHATWOOT_INTERNAL_FORWARDED_PROTO || 'https'
    },
    routing: {
      enabled: boolFrom(env.SUPPORT_ROUTING_ENABLED, true),
      rules: env.SUPPORT_ROUTING_RULES || '',
      defaultTeamId: intFrom(env.SUPPORT_ROUTING_DEFAULT_TEAM_ID, 0),
      defaultAssigneeEmail: env.SUPPORT_ROUTING_DEFAULT_ASSIGNEE_EMAIL || '',
      priorityTeamMap: mapFrom(env.SUPPORT_ROUTING_PRIORITY_TEAM_MAP || env.CHATWOOT_PRIORITY_TEAM_MAP || ''),
      stickyReturningAgent: boolFrom(env.SUPPORT_ROUTING_STICKY_RETURNING_AGENT, true),
      preferAvailableAgents: boolFrom(env.SUPPORT_ROUTING_PREFER_AVAILABLE_AGENTS, true),
      allowedAgentRoles: listFrom(env.SUPPORT_ROUTING_ALLOWED_AGENT_ROLES || 'agent')
    },
    support: {
      provider: supportProvider,
      url: stripTrailingSlash(env.VP_SUPPORT_AI_URL || ''),
      token: env.VP_SUPPORT_AI_TOKEN || '',
      timeoutMs: intFrom(env.VP_SUPPORT_AI_TIMEOUT_MS, 45000),
      openRouter: {
        apiKey: openRouterChatApiKey,
        chatUrl: stripTrailingSlash(env.OPENROUTER_CHAT_URL || 'https://openrouter.ai/api/v1/chat/completions'),
        model: env.OPENROUTER_CHAT_MODEL || (env.CHATWOOT_PILOT_INBOX_ID ? 'nvidia/nemotron-3.5-lightning' : 'upstage/solar-pro4'),
        referer: env.OPENROUTER_HTTP_REFERER || env.CHATWOOT_PUBLIC_URL || '',
        appTitle: env.OPENROUTER_APP_TITLE || 'Dracma Soporte',
        timeoutMs: intFrom(env.OPENROUTER_CHAT_TIMEOUT_MS, 90000),
        maxTokens: intFrom(env.OPENROUTER_CHAT_MAX_TOKENS, 700),
        temperature: numberFrom(env.OPENROUTER_CHAT_TEMPERATURE, 0.2, { min: 0, max: 2 }),
        maxAnswerChars: intFrom(env.OPENROUTER_CHAT_MAX_ANSWER_CHARS, 1800)
      }
    },
    import: {
      token: env.MEMORY_IMPORT_TOKEN || '',
      accountId: intFrom(env.MEMORY_IMPORT_ACCOUNT_ID, 0),
      status: env.MEMORY_IMPORT_STATUS || 'all',
      supportOnly: boolFrom(env.MEMORY_IMPORT_SUPPORT_ONLY, true),
      includePrivate: boolFrom(env.MEMORY_IMPORT_INCLUDE_PRIVATE, false),
      maxPages: intFrom(env.MEMORY_IMPORT_MAX_PAGES, 25),
      maxConversations: intFrom(env.MEMORY_IMPORT_MAX_CONVERSATIONS, 500),
      maxMessagesPerConversation: intFrom(env.MEMORY_IMPORT_MAX_MESSAGES_PER_CONVERSATION, 300),
      chunkMaxChars: intFrom(env.MEMORY_IMPORT_CHUNK_MAX_CHARS, 3000),
      dryRun: boolFrom(env.MEMORY_IMPORT_DRY_RUN, false)
    },
    stress: {
      enabled: boolFrom(env.STRESS_TEST_ENABLED, false),
      token: env.STRESS_TEST_TOKEN || '',
      maxQuestions: intFrom(env.STRESS_TEST_MAX_QUESTIONS, 50),
      concurrency: intFrom(env.STRESS_TEST_CONCURRENCY, 2)
    },
    knowledge: {
      enabled: boolFrom(env.KNOWLEDGE_COMMANDS_ENABLED, true),
      maxChars: intFrom(env.KNOWLEDGE_COMMAND_MAX_CHARS, 8000),
      tutorialOrigin: httpsOriginFrom(env.SUPPORT_TUTORIAL_ORIGIN),
      chatMinRelevance: numberFrom(env.CHAT_KNOWLEDGE_MIN_RELEVANCE, 0.7, { min: 0, max: 1 }),
      composeEnabled: boolFrom(env.SUPPORT_COMPOSE_ENABLED, true),
      composeMinConfidence: numberFrom(env.SUPPORT_COMPOSE_MIN_CONFIDENCE, 0.7, { min: 0, max: 1 })
    },
    emailSupport: {
      routes: emailRoutesFrom(env.EMAIL_SUPPORT_ROUTES || '[]'),
      minRelevance: numberFrom(env.EMAIL_SUPPORT_MIN_RELEVANCE, 0.7, { min: 0, max: 1 })
    },
    resolutionMemory: {
      enabled: boolFrom(env.RESOLUTION_MEMORY_ENABLED, true),
      includePrivate: boolFrom(env.RESOLUTION_MEMORY_INCLUDE_PRIVATE, false),
      maxMessages: intFrom(env.RESOLUTION_MEMORY_MAX_MESSAGES, 150),
      chunkMaxChars: intFrom(env.RESOLUTION_MEMORY_CHUNK_MAX_CHARS, 3500)
    },
    tickets: {
      enabled: boolFrom(env.SUPPORT_TICKETS_ENABLED, true),
      autoCreate: boolFrom(
        env.SUPPORT_TICKET_AUTO_CREATE,
        Boolean(env.SUPPORT_TICKET_ACCOUNT_ID && env.SUPPORT_TICKET_INBOX_ID)
      ),
      token: env.SUPPORT_TICKET_TOKEN || '',
      accountId: intFrom(env.SUPPORT_TICKET_ACCOUNT_ID || env.MEMORY_IMPORT_ACCOUNT_ID, 0),
      inboxId: intFrom(env.SUPPORT_TICKET_INBOX_ID, 0),
      publicInboxIdentifier: String(env.SUPPORT_TICKET_PUBLIC_INBOX_IDENTIFIER || '').trim(),
      emailRecipient: String(env.SUPPORT_TICKET_EMAIL_TO || 'soporte@dracma.club').trim().toLowerCase(),
      defaultPriority: env.SUPPORT_TICKET_DEFAULT_PRIORITY || 'high',
      defaultCategory: env.SUPPORT_TICKET_DEFAULT_CATEGORY || 'sin_respuesta',
      labelPrefix: env.SUPPORT_TICKET_LABEL_PREFIX || 'dracma_ticket',
      maxContentChars: intFrom(env.SUPPORT_TICKET_MAX_CONTENT_CHARS, 8000)
    },
    maintenance: {
      enabled: boolFrom(env.SUPPORT_MAINTENANCE_ENABLED, false),
      token: env.SUPPORT_MAINTENANCE_TOKEN || '',
      maxPages: intFrom(env.SUPPORT_MAINTENANCE_MAX_PAGES, 200),
      maxConversations: intFrom(env.SUPPORT_MAINTENANCE_MAX_CONVERSATIONS, 10000),
      maxArticles: intFrom(env.SUPPORT_MAINTENANCE_MAX_ARTICLES, 5000)
    },
    siteChat: {
      enabled: boolFrom(env.SITE_CHAT_ENABLED, true),
      accountId: intFrom(env.SITE_CHAT_ACCOUNT_ID || env.CHATWOOT_PILOT_ACCOUNT_ID, 0),
      inboxId: intFrom(env.SITE_CHAT_INBOX_ID, 0),
      inboxIdentifier: String(env.SITE_CHAT_INBOX_IDENTIFIER || '').trim(),
      proxySecret: env.SITE_CHAT_PROXY_SECRET || '',
      minRelevance: numberFrom(env.SITE_CHAT_MIN_RELEVANCE, 0.7, { min: 0, max: 1 })
    },
    memory: {
      enabled: boolFrom(env.MEMORY_ENABLED, true),
      qdrantUrl: stripTrailingSlash(env.QDRANT_URL || ''),
      qdrantApiKey: env.QDRANT_API_KEY || '',
      collection: env.QDRANT_MEMORY_COLLECTION || 'chatwoot_memory',
      tenantId: String(env.CHATWOOT_MEMORY_TENANT_ID || '').trim(),
      botId: String(env.CHATWOOT_MEMORY_BOT_ID || '').trim(),
      openRouterApiKey: openRouterMemoryApiKey,
      embeddingUrl: env.OPENROUTER_EMBEDDING_URL || 'https://openrouter.ai/api/v1/embeddings',
      embeddingModel: env.OPENROUTER_EMBEDDING_MODEL || 'intfloat/multilingual-e5-large',
      embeddingDims: intFrom(env.OPENROUTER_EMBEDDING_DIMS, 1024),
      searchLimit: intFrom(env.MEMORY_SEARCH_LIMIT, 5),
      storeMaxChars: intFrom(env.MEMORY_STORE_MAX_CHARS, 4000),
      rerankEnabled: boolFrom(env.MEMORY_RERANK_ENABLED, true),
      rerankUrl: env.OPENROUTER_RERANK_URL || 'https://openrouter.ai/api/v1/rerank',
      rerankModel: env.SUPPORT_RERANK_MODEL || 'cohere/rerank-4-pro',
      falkorEnabled: boolFrom(env.FALKORDB_ENABLED, true),
      falkorUrl: env.FALKORDB_URL || '',
      falkorGraph: env.FALKORDB_GRAPH || 'chatwoot_memory',
      timeoutMs: intFrom(env.MEMORY_TIMEOUT_MS, 20000)
    }
  };

  const pilotIds = [env.CHATWOOT_PILOT_ACCOUNT_ID, env.CHATWOOT_PILOT_INBOX_ID, env.CHATWOOT_PILOT_INBOX_IDS];
  const positiveIdList = value => String(value ?? '').split(',').every(id => /^[1-9]\d*$/.test(id.trim()) && Number.isSafeInteger(Number(id)));
  if (pilotIds.some(value => value !== undefined) && (!positiveIdList(env.CHATWOOT_PILOT_ACCOUNT_ID) || !positiveIdList(env.CHATWOOT_PILOT_INBOX_ID || env.CHATWOOT_PILOT_INBOX_IDS))) {
    throw new Error('CHATWOOT_PILOT_ACCOUNT_ID and CHATWOOT_PILOT_INBOX_ID or CHATWOOT_PILOT_INBOX_IDS must be positive integers');
  }
  if (cfg.chatwoot.pilotInboxIds.length && (!cfg.memory.enabled || !cfg.memory.tenantId || !cfg.memory.rerankEnabled || supportProvider !== 'openrouter')) {
    throw new Error('Chat pilot requires OpenRouter and isolated Qdrant memory with reranking');
  }

  const missing = [];
  if (!SUPPORT_AI_PROVIDERS.has(cfg.support.provider)) {
    throw new Error(`Unsupported SUPPORT_AI_PROVIDER: ${cfg.support.provider}`);
  }
  if (!secretPresent(cfg.webhookSecret)) missing.push('CHATWOOT_WEBHOOK_SECRET');
  if (!cfg.chatwoot.baseUrl) missing.push('CHATWOOT_BASE_URL');
  if (!secretPresent(cfg.chatwoot.apiAccessToken)) missing.push('CHATWOOT_API_ACCESS_TOKEN');
  if (cfg.support.provider === 'dracma') {
    if (!cfg.support.url) missing.push('VP_SUPPORT_AI_URL');
    if (!secretPresent(cfg.support.token)) missing.push('VP_SUPPORT_AI_TOKEN');
  }
  if (cfg.support.provider === 'openrouter') {
    if (!secretPresent(cfg.support.openRouter.apiKey)) missing.push('OPENROUTER_CHAT_API_KEY or OPENROUTER_API_KEY');
    if (!cfg.support.openRouter.chatUrl) missing.push('OPENROUTER_CHAT_URL');
    if (!cfg.support.openRouter.model) missing.push('OPENROUTER_CHAT_MODEL');
  }
  if (cfg.memory.enabled) {
    if (!secretPresent(cfg.memory.openRouterApiKey)) missing.push('OPENROUTER_MEMORY_API_KEY or OPENROUTER_API_KEY');
    if (!cfg.memory.qdrantUrl) missing.push('QDRANT_URL');
    if (cfg.memory.tenantId || cfg.memory.botId) {
      if (!cfg.memory.tenantId) missing.push('CHATWOOT_MEMORY_TENANT_ID');
      if (!/^[1-9]\d*$/.test(cfg.memory.botId)) missing.push('CHATWOOT_MEMORY_BOT_ID (positive integer)');
    } else if (cfg.memory.falkorEnabled && !urlConfigured(cfg.memory.falkorUrl)) {
      missing.push('FALKORDB_URL');
    }
  }
  if (missing.length > 0) {
    throw new Error(`Missing required env vars: ${missing.join(', ')}`);
  }
  if (cfg.tickets.autoCreate && (!cfg.tickets.accountId || !cfg.tickets.inboxId)) {
    throw new Error('SUPPORT_TICKET_AUTO_CREATE requires SUPPORT_TICKET_ACCOUNT_ID and SUPPORT_TICKET_INBOX_ID');
  }
  if (cfg.memory.tenantId) cfg.memory.falkorEnabled = false;
  if (cfg.chatwoot.pilotInboxIds.length) cfg.resolutionMemory.includePrivate = false;
  if (cfg.stress.concurrency > 4) cfg.stress.concurrency = 4;
  return cfg;
}

function stripTrailingSlash(value) {
  return String(value || '').replace(/\/+$/, '');
}

function intFrom(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function numberFrom(value, fallback, { min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

function boolFrom(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (TRUE_VALUES.has(normalized)) return true;
  if (FALSE_VALUES.has(normalized)) return false;
  return fallback;
}

function secretPresent(value) {
  const normalized = String(value || '').trim();
  return Boolean(normalized && normalized !== 'CHANGE_ME');
}

function urlConfigured(value) {
  const normalized = String(value || '').trim();
  return Boolean(normalized && !normalized.toUpperCase().includes('CHANGE_ME'));
}

function mapFrom(value) {
  const out = {};
  for (const pair of String(value).split(',')) {
    const [priority, teamId] = pair.split(':').map(part => part?.trim());
    if (!priority || !teamId) continue;
    const id = Number.parseInt(teamId, 10);
    if (Number.isFinite(id) && id > 0) out[priority.toLowerCase()] = id;
  }
  return out;
}

function idListFrom(value) {
  return Array.from(new Set(String(value || '').split(',').map(part => Number(part.trim())).filter(id => id > 0)));
}

function listFrom(value) {
  return Array.from(new Set(String(value || '')
    .split(',')
    .map(part => part.trim().toLowerCase())
    .filter(Boolean)));
}

function emailRoutesFrom(value) {
  const routes = JSON.parse(value);
  if (!Array.isArray(routes)) throw new Error('EMAIL_SUPPORT_ROUTES must be an array');
  const seen = new Set();
  return routes.map(route => {
    const requiredIds = ['accountId', 'inboxId', 'botId'];
    if (!route || requiredIds.some(key => !Number.isSafeInteger(route[key]) || route[key] <= 0) ||
        (route.teamId != null && (!Number.isSafeInteger(route.teamId) || route.teamId <= 0)) ||
        typeof route.companyName !== 'string' || !route.companyName.trim()) {
      throw new Error('Each EMAIL_SUPPORT_ROUTES entry needs accountId, inboxId, botId, companyName and an optional teamId');
    }
    const key = `${route.accountId}:${route.inboxId}`;
    if (seen.has(key)) throw new Error('Duplicate EMAIL_SUPPORT_ROUTES inbox');
    seen.add(key);
    return { accountId: route.accountId, inboxId: route.inboxId, teamId: route.teamId || null, botId: route.botId, companyName: route.companyName.trim().slice(0, 120) };
  });
}

function httpsOriginFrom(value) {
  if (!value) return '';
  let url;
  try { url = new URL(value); } catch { throw new Error('SUPPORT_TUTORIAL_ORIGIN must be an HTTPS origin'); }
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('SUPPORT_TUTORIAL_ORIGIN must be an HTTPS origin');
  }
  return url.origin;
}
