import http from 'node:http';
import { readConfig } from './config.js';
import { getHeader, verifyChatwootSignature } from './security.js';
import { WebhookProcessor } from './processor.js';
import { ConversationImporter } from './conversationImporter.js';
import { TicketManager, ValidationError } from './ticketManager.js';
import { runStressCorpus } from './stressCorpus.js';
import { MaintenanceError, MaintenanceManager } from './maintenance.js';
import { UnansweredQuestionCollector } from './unansweredQuestions.js';
import { WebhookInbox } from './webhookInbox.js';
import { SiteChat } from './siteChat.js';

const config = readConfig();
const processor = new WebhookProcessor(config);
const importer = new ConversationImporter(config);
const tickets = new TicketManager(config);
const maintenance = new MaintenanceManager(config);
const unansweredQuestions = new UnansweredQuestionCollector(config);
const siteChat = new SiteChat(config);
let webhookDrainScheduled = false;
const drainWebhookInbox = async () => {
  webhookDrainScheduled = false;
  return webhookInbox.drain((payload, deliveryId) => processor.process(payload, deliveryId));
};
const scheduleWebhookDrain = () => {
  if (webhookDrainScheduled || webhookInbox.running) return;
  webhookDrainScheduled = true;
  queueMicrotask(() => {
    drainWebhookInbox().catch(error =>
      console.error(JSON.stringify({ level: 'error', msg: 'webhook_queue_drain_failed', error: error.message })));
  });
};
const webhookInbox = new WebhookInbox({
  file: config.chatwoot.webhookInboxFile,
  onAccepted: scheduleWebhookDrain,
});

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/healthz') {
      return json(res, 200, {
        status: 'ok',
        memory: config.memory.enabled ? 'enabled' : 'disabled',
        emailSupport: { enabledInboxes: config.emailSupport.routes.length, mode: 'approved_knowledge_or_receipt' },
        siteChat: { enabled: siteChat.enabled() },
        support: {
          provider: config.support.provider,
          model: config.support.provider === 'openrouter' ? config.support.openRouter.model : 'dracma'
        }
      });
    }
    if (req.method === 'GET' && req.url.startsWith('/readyz')) {
      const url = new URL(req.url, 'http://127.0.0.1');
      const result = await processor.memory.check({ external: url.searchParams.get('external') === '1' });
      return json(res, result.status === 'error' ? 503 : 200, result);
    }

    if (req.method === 'POST' && req.url === '/memory/import') {
      if (!config.import.token || getBearerToken(req.headers) !== config.import.token) {
        return json(res, 401, { error: 'invalid_import_token' });
      }
      const rawBody = await readBody(req, config.maxBodyBytes);
      const options = rawBody ? JSON.parse(rawBody) : {};
      const result = await importer.run(options);
      return json(res, result.errors.length > 0 ? 207 : 200, result);
    }

    if (req.method === 'POST' && req.url === '/stress/questions') {
      return handleStressQuestions(req, res);
    }

    if (req.url.startsWith('/tickets')) {
      return handleTickets(req, res);
    }

    if (req.url.startsWith('/chat/')) {
      return handleSiteChat(req, res);
    }

    if (req.method === 'GET' && req.url.startsWith('/maintenance/unanswered')) {
      return handleUnansweredQuestions(req, res);
    }

    if (req.url.startsWith('/maintenance/')) {
      return handleMaintenance(req, res);
    }

    if (req.method !== 'POST' || req.url !== '/webhooks/chatwoot') {
      return json(res, 404, { error: 'not_found' });
    }

    const rawBody = await readBody(req, config.maxBodyBytes);
    const ok = verifyChatwootSignature({
      rawBody,
      headers: req.headers,
      secret: config.webhookSecret,
      toleranceSeconds: config.webhookToleranceSeconds
    });
    if (!ok) return json(res, 401, { error: 'invalid_signature' });

    const payload = JSON.parse(rawBody);
    const deliveryId = getHeader(req.headers, 'x-chatwoot-delivery');
    const existing = webhookInbox.pending().some(entry => entry.deliveryId && entry.deliveryId === deliveryId);
    if (existing) return json(res, 202, { status: 'accepted', duplicate: true });
    await webhookInbox.append(payload, deliveryId);
    return json(res, 202, { status: 'accepted' });
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', msg: 'request_failed', error: error.message }));
    return json(res, 500, { error: 'internal_error' });
  }
});

server.listen(config.port, '0.0.0.0', () => {
  console.log(JSON.stringify({ level: 'info', msg: 'dracma_support_agent_ready', port: config.port }));
  setInterval(() => {
    drainWebhookInbox()
      .catch(error => console.error(JSON.stringify({ level: 'error', msg: 'webhook_queue_drain_failed', error: error.message })));
  }, 500).unref();
  drainWebhookInbox().catch(() => {});
});

async function handleSiteChat(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  const route = SITE_CHAT_ROUTES[`${req.method} ${url.pathname}`];
  if (!route) return json(res, 404, { error: 'No encontrado.' });

  const headers = normalizeHeaders(req.headers);
  let result;
  try {
    const body = route.body ? JSON.parse((await readBody(req, config.maxBodyBytes)) || '{}') : undefined;
    result = await siteChat[route.handler](headers, body);
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', msg: 'site_chat_failed', error: error.message }));
    result = { status: 502, error: 'No se pudo conectar con el chat. Inténtalo más tarde.' };
  }
  if (result.status !== 200) return json(res, result.status, { error: result.error });
  return json(res, 200, result.body);
}

function normalizeHeaders(headers) {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), Array.isArray(value) ? value[0] : value])
  );
}

const SITE_CHAT_ROUTES = {
  'GET /chat/questions': { handler: 'questions' },
  'POST /chat/session': { handler: 'createSession', body: true },
  'GET /chat/messages': { handler: 'listMessages' },
  'POST /chat/messages': { handler: 'postMessage', body: true }
};

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

async function readBody(req, maxBytes) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('request_body_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function getBearerToken(headers) {
  const auth = getHeader(headers, 'authorization');
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  if (getHeader(headers, 'x-dracma-ticket-token')) return getHeader(headers, 'x-dracma-ticket-token');
  return getHeader(headers, 'x-dracma-import-token');
}

async function handleStressQuestions(req, res) {
  if (!config.stress.enabled || !config.stress.token) {
    return json(res, 404, { error: 'not_found' });
  }
  if (getBearerToken(req.headers) !== config.stress.token) {
    return json(res, 401, { error: 'invalid_stress_token' });
  }
  const rawBody = await readBody(req, config.maxBodyBytes);
  const body = rawBody ? JSON.parse(rawBody) : {};
  if (!Array.isArray(body.questions) || body.questions.length === 0) {
    return json(res, 400, { error: 'questions_required' });
  }
  if (body.questions.length > config.stress.maxQuestions) {
    return json(res, 400, { error: 'too_many_questions' });
  }
  const runId = cleanRunId(body.run_id) || new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const result = await runStressCorpus({
    questions: body.questions,
    accountId: config.chatwoot.pilotAccountId,
    inboxId: config.chatwoot.pilotInboxIds[0],
    conversationId: Number(body.conversation_id || 990000000),
    contactId: Number(body.contact_id || 990000001),
    runId,
    memory: processor.memory,
    supportBrain: processor.supportBrain,
    minRelevance: config.knowledge.chatMinRelevance,
    tutorialOrigin: config.knowledge.tutorialOrigin,
    concurrency: Number(body.concurrency || config.stress.concurrency)
  });
  return json(
    res,
    result.processed === result.requested && result.memoryStored === result.requested ? 200 : 207,
    result
  );
}

function cleanRunId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : '';
}

async function handleTickets(req, res) {
  const authError = ticketAuthError(req);
  if (authError) return json(res, authError.status, { error: authError.error });

  const url = new URL(req.url, 'http://127.0.0.1');
  const path = url.pathname;
  try {
    if (req.method === 'GET' && path === '/tickets') {
      const params = Object.fromEntries(url.searchParams.entries());
      params.labels = url.searchParams.getAll('labels[]').concat(url.searchParams.getAll('labels'));
      return json(res, 200, await tickets.list(params));
    }
    if (req.method === 'POST' && path === '/tickets') {
      const rawBody = await readBody(req, config.maxBodyBytes);
      return json(res, 200, await tickets.create(rawBody ? JSON.parse(rawBody) : {}));
    }
    if (req.method === 'GET' && path === '/tickets/agents') {
      return json(res, 200, await tickets.agents(Object.fromEntries(url.searchParams.entries())));
    }
    if (req.method === 'GET' && path === '/tickets/teams') {
      return json(res, 200, await tickets.teams(Object.fromEntries(url.searchParams.entries())));
    }
    if (req.method === 'GET' && path === '/tickets/inboxes') {
      return json(res, 200, await tickets.inboxes(Object.fromEntries(url.searchParams.entries())));
    }

    const action = path.match(/^\/tickets\/(\d+)\/(close|escalate)$/);
    if (req.method === 'POST' && action) {
      const conversationId = Number.parseInt(action[1], 10);
      const rawBody = await readBody(req, config.maxBodyBytes);
      const body = rawBody ? JSON.parse(rawBody) : {};
      const result = action[2] === 'close'
        ? await tickets.close(conversationId, body)
        : await tickets.escalate(conversationId, body);
      return json(res, 200, result);
    }

    return json(res, 404, { error: 'not_found' });
  } catch (error) {
    if (error instanceof SyntaxError) return json(res, 400, { error: 'invalid_json' });
    if (error instanceof ValidationError) return json(res, error.statusCode, { error: error.code });
    console.error(JSON.stringify({ level: 'error', msg: 'ticket_request_failed', error: error.message }));
    return json(res, 502, { error: 'ticket_operation_failed' });
  }
}

function ticketAuthError(req) {
  if (!config.tickets.enabled) return { status: 404, error: 'not_found' };
  if (!config.tickets.token) return { status: 503, error: 'tickets_not_configured' };
  if (getBearerToken(req.headers) !== config.tickets.token) return { status: 401, error: 'invalid_ticket_token' };
  return null;
}


async function handleMaintenance(req, res) {
  const authError = maintenanceAuthError(req);
  if (authError) return json(res, authError.status, { error: authError.error });

  if (req.method !== 'POST') return json(res, 404, { error: 'not_found' });
  try {
    const rawBody = await readBody(req, config.maxBodyBytes);
    const body = rawBody ? JSON.parse(rawBody) : {};
    if (req.url === '/maintenance/conversations/purge') {
      return json(res, 200, await maintenance.purgeConversations(body));
    }
    if (req.url === '/maintenance/memory/purge') {
      return json(res, 200, await maintenance.purgeMemory(body));
    }
    if (req.url === '/maintenance/faq/sync') {
      return json(res, 200, await maintenance.syncFaqs(body));
    }
    if (req.url === '/maintenance/faq/suggest') {
      return json(res, 200, await suggestFaqs(body));
    }
    return json(res, 404, { error: 'not_found' });
  } catch (error) {
    if (error instanceof SyntaxError) return json(res, 400, { error: 'invalid_json' });
    if (error instanceof MaintenanceError) return json(res, error.statusCode, { error: error.code });
    console.error(JSON.stringify({ level: 'error', msg: 'maintenance_request_failed', error: error.message }));
    return json(res, 502, { error: 'maintenance_operation_failed' });
  }
}

async function suggestFaqs(raw = {}) {
  const accountId = Number(raw.account_id);
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    throw new MaintenanceError('account_id_required', 400);
  }
  const limit = Math.min(Math.max(1, Number(raw.limit) || 10), 20);
  const language = raw.language === 'en' ? 'en' : 'es';
  const questions = await unansweredQuestions.list({ accountId, limit });
  const suggestions = [];
  for (const question of questions.slice(0, limit)) {
    const hits = await processor.memory.approvedKnowledge({
      content: question.question,
      account: { id: accountId },
      conversation: { id: question.conversation_id },
      sender: {}
    }).catch(() => []);
    const draft = await processor.supportBrain.suggestFaq(question.question, hits, { language }).catch(error => {
      console.warn(JSON.stringify({ level: 'warn', msg: 'faq_suggestion_failed', error: error.message }));
      return null;
    });
    if (draft) {
      suggestions.push({
        ...draft,
        source_key: question.key,
        occurrences: question.count,
        last_seen: question.last_seen
      });
    }
  }
  return { account_id: accountId, questions: questions.length, suggestions };
}

function maintenanceAuthError(req) {
  if (!config.maintenance.enabled) return { status: 404, error: 'not_found' };
  if (!config.maintenance.token) return { status: 503, error: 'maintenance_not_configured' };
  if (getBearerToken(req.headers) !== config.maintenance.token) {
    return { status: 401, error: 'invalid_maintenance_token' };
  }
  return null;
}


async function handleUnansweredQuestions(req, res) {
  const authError = maintenanceAuthError(req);
  if (authError) return json(res, authError.status, { error: authError.error });
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const accountId = Number(url.searchParams.get('account_id'));
    const limit = Number(url.searchParams.get('limit') || 100);
    return json(res, 200, {
      account_id: accountId,
      questions: await unansweredQuestions.list({ accountId, limit })
    });
  } catch (error) {
    if (String(error.message).includes('account_id')) {
      return json(res, 400, { error: 'account_id_required' });
    }
    console.error(JSON.stringify({ level: 'error', msg: 'unanswered_questions_failed', error: error.message }));
    return json(res, 502, { error: 'unanswered_questions_failed' });
  }
}
