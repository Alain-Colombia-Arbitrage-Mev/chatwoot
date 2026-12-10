import assert from 'node:assert/strict';
import test from 'node:test';
import { readConfig } from '../src/config.js';

test('email routes require explicit company, inbox, bot and team identifiers', () => {
  const env = {
    CHATWOOT_WEBHOOK_SECRET: 'webhook-secret', CHATWOOT_API_ACCESS_TOKEN: 'api-token',
    SUPPORT_AI_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'llm-token', MEMORY_ENABLED: 'false'
  };
  const route = { accountId: 2, inboxId: 3, teamId: 1, botId: 1, companyName: 'Company Two' };
  assert.deepEqual(readConfig(env).emailSupport.routes, []);
  assert.deepEqual(readConfig({ ...env, EMAIL_SUPPORT_ROUTES: JSON.stringify([route]) }).emailSupport.routes, [route]);
  for (const invalid of [{ ...route, accountId: 0 }, { ...route, inboxId: '3' }, { ...route, companyName: '' }]) {
    assert.throws(() => readConfig({ ...env, EMAIL_SUPPORT_ROUTES: JSON.stringify([invalid]) }), /EMAIL_SUPPORT_ROUTES/);
  }
  assert.throws(() => readConfig({ ...env, EMAIL_SUPPORT_ROUTES: JSON.stringify([route, route]) }), /Duplicate/);
});

test('rejects placeholder secrets instead of booting half-configured', () => {
  assert.throws(
    () =>
      readConfig({
        CHATWOOT_WEBHOOK_SECRET: 'CHANGE_ME',
        CHATWOOT_API_ACCESS_TOKEN: 'CHANGE_ME',
        CHATWOOT_BASE_URL: 'http://rails:3000',
        VP_SUPPORT_AI_URL: 'http://vp-support:9096',
        VP_SUPPORT_AI_TOKEN: 'CHANGE_ME',
        MEMORY_ENABLED: 'true',
        OPENROUTER_API_KEY: 'CHANGE_ME',
        QDRANT_URL: 'http://mindbliss-qdrant:6333',
        FALKORDB_URL: 'redis://mindbliss-falkordb:6379',
      }),
    /Missing required env vars/
  );
});

test('allows local qdrant without api key when network is private', () => {
  const cfg = readConfig({
    CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
    CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
    CHATWOOT_BASE_URL: 'http://rails:3000',
    VP_SUPPORT_AI_URL: 'http://vp-support:9096',
    VP_SUPPORT_AI_TOKEN: 'support-token',
    MEMORY_ENABLED: 'true',
    OPENROUTER_API_KEY: 'openrouter-token',
    QDRANT_URL: 'http://mindbliss-qdrant:6333',
    QDRANT_API_KEY: '',
    FALKORDB_ENABLED: 'true',
    FALKORDB_URL: 'redis://mindbliss-falkordb:6379',
  });

  assert.equal(cfg.memory.qdrantApiKey, '');
  assert.equal(cfg.chatwoot.webhookInboxFile, '/app/data/webhook-inbox');
  assert.equal(cfg.memory.qdrantUrl, 'http://mindbliss-qdrant:6333');
  assert.equal(cfg.resolutionMemory.enabled, true);
  assert.equal(cfg.resolutionMemory.includePrivate, false);
  assert.equal(cfg.resolutionMemory.maxMessages, 150);
  assert.equal(cfg.tickets.accountId, 0);
  assert.equal(cfg.tickets.labelPrefix, 'mb_ticket');
});

test('configures ticket operations from dedicated env without making token boot-critical', () => {
  const cfg = readConfig({
    CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
    CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
    CHATWOOT_BASE_URL: 'http://rails:3000',
    VP_SUPPORT_AI_URL: 'http://vp-support:9096',
    VP_SUPPORT_AI_TOKEN: 'support-token',
    MEMORY_ENABLED: 'false',
    MEMORY_IMPORT_ACCOUNT_ID: '2',
    SUPPORT_TICKET_ACCOUNT_ID: '3',
    SUPPORT_TICKET_INBOX_ID: '7',
    SUPPORT_TICKET_TOKEN: 'ticket-token',
  });

  assert.equal(cfg.tickets.enabled, true);
  assert.equal(cfg.tickets.accountId, 3);
  assert.equal(cfg.tickets.inboxId, 7);
  assert.equal(cfg.tickets.token, 'ticket-token');
  assert.equal(cfg.tickets.autoCreate, true);
  assert.equal(cfg.tickets.defaultPriority, 'high');
  assert.equal(cfg.tickets.defaultCategory, 'sin_respuesta');
});

test('automatic CRM tickets require an explicit ticket inbox', () => {
  const env = {
    CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
    CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
    CHATWOOT_BASE_URL: 'http://rails:3000',
    VP_SUPPORT_AI_URL: 'http://vp-support:9096',
    VP_SUPPORT_AI_TOKEN: 'support-token',
    MEMORY_ENABLED: 'false',
    SUPPORT_TICKET_AUTO_CREATE: 'true',
  };
  assert.throws(() => readConfig(env), /SUPPORT_TICKET_AUTO_CREATE/);
  assert.throws(() => readConfig({ ...env, SUPPORT_TICKET_ACCOUNT_ID: '3' }), /SUPPORT_TICKET_AUTO_CREATE/);
  const disabled = readConfig({ ...env, SUPPORT_TICKET_AUTO_CREATE: 'false' });
  assert.equal(disabled.tickets.autoCreate, false);
});

test('configures automatic support routing', () => {
  const cfg = readConfig({
    CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
    CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
    CHATWOOT_BASE_URL: 'http://rails:3000',
    VP_SUPPORT_AI_URL: 'http://vp-support:9096',
    VP_SUPPORT_AI_TOKEN: 'support-token',
    MEMORY_ENABLED: 'false',
    SUPPORT_ROUTING_ENABLED: 'true',
    SUPPORT_ROUTING_RULES:
      '[{"name":"auth","categories":["auth"],"team_id":12,"agent_emails":["agent@example.com"]}]',
    SUPPORT_ROUTING_DEFAULT_TEAM_ID: '10',
    SUPPORT_ROUTING_DEFAULT_ASSIGNEE_EMAIL: 'fallback@example.com',
    SUPPORT_ROUTING_PRIORITY_TEAM_MAP: 'urgent:9,high:8',
    SUPPORT_ROUTING_ALLOWED_AGENT_ROLES: 'agent',
  });

  assert.equal(cfg.routing.enabled, true);
  assert.equal(cfg.routing.rules.includes('"auth"'), true);
  assert.equal(cfg.routing.defaultTeamId, 10);
  assert.equal(cfg.routing.defaultAssigneeEmail, 'fallback@example.com');
  assert.deepEqual(cfg.routing.priorityTeamMap, { urgent: 9, high: 8 });
  assert.deepEqual(cfg.routing.allowedAgentRoles, ['agent']);
});

test('configures OpenRouter support brain without legacy VP service', () => {
  const cfg = readConfig({
    CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
    CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
    CHATWOOT_BASE_URL: 'http://rails:3000',
    SUPPORT_AI_PROVIDER: 'openrouter',
    OPENROUTER_API_KEY: 'openrouter-token',
    OPENROUTER_CHAT_MODEL: 'upstage/solar-pro4',
    OPENROUTER_HTTP_REFERER: 'https://soporte.mindblisspower.com',
    MEMORY_ENABLED: 'false',
  });

  assert.equal(cfg.support.provider, 'openrouter');
  assert.equal(cfg.support.url, '');
  assert.equal(cfg.support.openRouter.apiKey, 'openrouter-token');
  assert.equal(
    cfg.support.openRouter.chatUrl,
    'https://openrouter.ai/api/v1/chat/completions'
  );
  assert.equal(cfg.support.openRouter.model, 'upstage/solar-pro4');
  assert.equal(
    cfg.support.openRouter.referer,
    'https://soporte.mindblisspower.com'
  );
  assert.equal(cfg.support.openRouter.maxTokens, 700);
  assert.equal(cfg.support.openRouter.temperature, 0.2);
});

test('rejects OpenRouter support provider without api key', () => {
  assert.throws(
    () =>
      readConfig({
        CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
        CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
        CHATWOOT_BASE_URL: 'http://rails:3000',
        SUPPORT_AI_PROVIDER: 'openrouter',
        OPENROUTER_API_KEY: 'CHANGE_ME',
        MEMORY_ENABLED: 'false',
      }),
    /OPENROUTER_CHAT_API_KEY or OPENROUTER_API_KEY/
  );
});

test('rejects unsupported support provider', () => {
  assert.throws(
    () =>
      readConfig({
        CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
        CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
        CHATWOOT_BASE_URL: 'http://rails:3000',
        SUPPORT_AI_PROVIDER: 'unknown',
        MEMORY_ENABLED: 'false',
      }),
    /Unsupported SUPPORT_AI_PROVIDER/
  );
});

test('rejects placeholder credentials inside falkordb url', () => {
  assert.throws(
    () =>
      readConfig({
        CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
        CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
        CHATWOOT_BASE_URL: 'http://rails:3000',
        VP_SUPPORT_AI_URL: 'http://vp-support:9096',
        VP_SUPPORT_AI_TOKEN: 'support-token',
        MEMORY_ENABLED: 'true',
        OPENROUTER_API_KEY: 'openrouter-token',
        QDRANT_URL: 'http://qdrant:6333',
        FALKORDB_ENABLED: 'true',
        FALKORDB_URL: 'redis://:CHANGE_ME@falkordb:6379',
      }),
    /FALKORDB_URL/
  );
});

test('requires explicit production service urls when memory is enabled', () => {
  assert.throws(
    () =>
      readConfig({
        CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
        CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
        CHATWOOT_BASE_URL: 'http://rails:3000',
        VP_SUPPORT_AI_TOKEN: 'support-token',
        MEMORY_ENABLED: 'true',
        OPENROUTER_API_KEY: 'openrouter-token',
        FALKORDB_ENABLED: 'true',
      }),
    /VP_SUPPORT_AI_URL.*QDRANT_URL.*FALKORDB_URL/
  );
});

test('requires both tenant and bot identities for isolated Qdrant memory', () => {
  const fixture = 'test-value';
  const env = {
    CHATWOOT_WEBHOOK_SECRET: fixture, CHATWOOT_API_ACCESS_TOKEN: fixture,
    SUPPORT_AI_PROVIDER: 'openrouter', OPENROUTER_API_KEY: fixture,
    QDRANT_URL: 'http://qdrant:6333'
  };
  assert.throws(() => readConfig({ ...env, CHATWOOT_MEMORY_TENANT_ID: 'installation-a' }), /CHATWOOT_MEMORY_BOT_ID/);
  assert.throws(() => readConfig({ ...env, CHATWOOT_MEMORY_BOT_ID: '7' }), /CHATWOOT_MEMORY_TENANT_ID/);
  const { memory } = readConfig({ ...env, CHATWOOT_MEMORY_TENANT_ID: 'installation-a', CHATWOOT_MEMORY_BOT_ID: '7' });
  assert.equal(memory.tenantId, 'installation-a');
  assert.equal(memory.botId, '7');
  assert.equal(memory.falkorEnabled, false);
});


test('pilot requires an explicit account and inbox and excludes private resolution notes', () => {
  const fixture = 'test-value';
  const env = {
    CHATWOOT_WEBHOOK_SECRET: fixture, CHATWOOT_API_ACCESS_TOKEN: fixture, OPENROUTER_API_KEY: fixture,
    SUPPORT_AI_PROVIDER: 'openrouter', QDRANT_URL: 'http://qdrant:6333',
    CHATWOOT_MEMORY_TENANT_ID: 'installation-a', CHATWOOT_MEMORY_BOT_ID: '7',
    CHATWOOT_PILOT_ACCOUNT_ID: '3'
  };
  assert.throws(() => readConfig(env), /CHATWOOT_PILOT_INBOX_ID/);
  assert.throws(() => readConfig({ ...env, CHATWOOT_PILOT_INBOX_ID: '10-invalid' }), /positive integers/);
  const { chatwoot, resolutionMemory, support } = readConfig({ ...env, CHATWOOT_PILOT_INBOX_ID: '10', RESOLUTION_MEMORY_INCLUDE_PRIVATE: 'true' });
  assert.deepEqual(chatwoot.pilotInboxIds, [10]);
  assert.deepEqual(readConfig({ ...env, CHATWOOT_PILOT_INBOX_ID: '1, 3' }).chatwoot.pilotInboxIds, [1, 3]);
  assert.throws(() => readConfig({ ...env, CHATWOOT_PILOT_INBOX_ID: '1,x' }), /positive integers/);
  assert.equal(support.openRouter.model, 'nvidia/nemotron-3.5-lightning');
  assert.equal(readConfig({ ...env, CHATWOOT_PILOT_INBOX_ID: '10', OPENROUTER_CHAT_MODEL: 'upstage/solar-pro4' }).support.openRouter.model, 'upstage/solar-pro4');
  assert.equal(resolutionMemory.includePrivate, false);
});


test('tutorial origin must be HTTPS without credentials or an object path', () => {
  const fixture = 'test-value';
  const env = { CHATWOOT_WEBHOOK_SECRET: fixture, CHATWOOT_API_ACCESS_TOKEN: fixture,
    VP_SUPPORT_AI_URL: 'http://support', VP_SUPPORT_AI_TOKEN: fixture, MEMORY_ENABLED: 'false' };
  assert.equal(readConfig({ ...env, SUPPORT_TUTORIAL_ORIGIN: 'https://tutoriales.example.com/' }).knowledge.tutorialOrigin, 'https://tutoriales.example.com');
  for (const origin of ['http://tutoriales.example.com', 'https://user:pass@tutoriales.example.com', 'https://tutoriales.example.com/a.mp4']) {
    assert.throws(() => readConfig({ ...env, SUPPORT_TUTORIAL_ORIGIN: origin }), /HTTPS origin/);
  }
});

test('keeps the stress endpoint disabled by default and bounds concurrency', () => {
  const base = {
    CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
    CHATWOOT_API_ACCESS_TOKEN: 'chatwoot-token',
    CHATWOOT_BASE_URL: 'http://rails:3000',
    VP_SUPPORT_AI_URL: 'http://vp-support:9096',
    VP_SUPPORT_AI_TOKEN: 'support-token',
    MEMORY_ENABLED: 'false'
  };
  assert.equal(readConfig(base).stress.enabled, false);
  const cfg = readConfig({ ...base, STRESS_TEST_ENABLED: 'true', STRESS_TEST_TOKEN: 'token', STRESS_TEST_CONCURRENCY: '20', STRESS_TEST_MAX_QUESTIONS: '75' });
  assert.equal(cfg.stress.enabled, true);
  assert.equal(cfg.stress.concurrency, 4);
  assert.equal(cfg.stress.maxQuestions, 75);
});


test('email routes may omit teamId when the account has no teams', () => {
  const env = {
    CHATWOOT_WEBHOOK_SECRET: 'webhook-secret',
    CHATWOOT_API_ACCESS_TOKEN: 'api-token',
    SUPPORT_AI_PROVIDER: 'openrouter',
    OPENROUTER_API_KEY: 'llm-token',
    MEMORY_ENABLED: 'false',
    EMAIL_SUPPORT_ROUTES: JSON.stringify([
      { accountId: 3, inboxId: 2, botId: 2, companyName: 'Dracma' }
    ])
  };

  assert.deepEqual(readConfig(env).emailSupport.routes, [
    { accountId: 3, inboxId: 2, teamId: null, botId: 2, companyName: 'Dracma' }
  ]);
});
