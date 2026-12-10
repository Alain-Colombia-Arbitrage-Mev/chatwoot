import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TicketManager,
  ValidationError,
  normalizeCreateTicket,
  normalizeEscalation,
  normalizeListOptions
} from '../src/ticketManager.js';

test('normalizes ticket list filters and maps closed to resolved', () => {
  const opts = normalizeListOptions({
    status: 'closed',
    page: '2',
    assignee_type: 'assigned',
    labels: 'otp, pagos '
  }, { accountId: 2 });

  assert.equal(opts.accountId, 2);
  assert.equal(opts.status, 'resolved');
  assert.equal(opts.page, 2);
  assert.deepEqual(opts.labels, ['otp', 'pagos']);
});

test('requires contact and inbox when creating a ticket', () => {
  assert.throws(() => normalizeCreateTicket({
    account_id: 2,
    content: 'No llega OTP'
  }, {}), ValidationError);
});

test('creates a ticket and resolves assignee by email', async () => {
  const calls = [];
  const chatwoot = {
    listAgents: async () => [{ id: 9, email: 'agent@example.com', name: 'Agent' }],
    searchContacts: async () => [],
    createContact: async (...args) => {
      calls.push(['contact', ...args]);
      return {
        id: 44,
        email: 'cliente@example.com',
        contact_inboxes: [{ inbox: { id: 7 }, source_id: 'contact-source-44' }]
      };
    },
    createConversation: async (...args) => {
      calls.push(['conversation', ...args]);
      return { id: 77, status: 'open', priority: 'high' };
    },
    addLabels: async (...args) => calls.push(['labels', ...args]),
    assignConversation: async (...args) => calls.push(['assign', ...args])
  };
  const manager = new TicketManager({
    tickets: { accountId: 2, inboxId: 7, labelPrefix: 'mb_ticket', maxContentChars: 8000 },
    chatwoot: {}
  }, { chatwoot });

  const result = await manager.create({
    email: 'cliente@example.com',
    name: 'Cliente',
    content: 'No puedo validar el codigo OTP',
    priority: 'high',
    category: 'auth',
    assignee_email: 'agent@example.com'
  });

  assert.equal(result.status, 'ticket_created');
  assert.equal(result.assignment.assignee_id, 9);
  assert.equal(calls.some(call => call[0] === 'assign' && call[3].assigneeId === 9), true);
  assert.equal(calls.some(call => call[0] === 'labels' && call[3].includes('mb_ticket_created')), true);
});

test('reuses an existing contact in the ticket inbox before creating a ticket', async () => {
  const calls = [];
  const chatwoot = {
    searchContacts: async () => [{ id: 44, email: 'cliente@example.com' }],
    createConversation: async (...args) => {
      calls.push(['conversation', ...args]);
      return { id: 78, status: 'open' };
    },
    addLabels: async () => {},
    updateConversationCustomAttributes: async () => {},
  };
  const manager = new TicketManager({
    tickets: { accountId: 2, inboxId: 7, labelPrefix: 'mb_ticket', maxContentChars: 8000 },
    chatwoot: {}
  }, { chatwoot });
  const result = await manager.create({
    email: 'cliente@example.com',
    content: 'Consulta sin respuesta',
    source_id: 'mb-auto-ticket-2-401',
  });
  assert.equal(result.ticket.id, 78);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2].contactId, 44);
  assert.equal(calls[0][2].sourceId, 'mb-auto-ticket-2-401');
});

test('creates a CRM ticket through the public inbox API when configured', async () => {
  const calls = [];
  const chatwoot = {
    createPublicInboxContact: async (...args) => {
      calls.push(['contact', ...args]);
      return { id: 44, source_id: 'public-source' };
    },
    createPublicConversation: async (...args) => {
      calls.push(['conversation', ...args]);
      return { id: 77, display_id: 17, status: 'open' };
    },
    createPublicMessage: async (...args) => {
      calls.push(['message', ...args]);
      return { id: 88 };
    },
    addLabels: async () => {},
    setPriority: async () => {},
    createMessage: async () => {},
  };
  const manager = new TicketManager({
    tickets: {
      accountId: 2,
      inboxId: 2,
      publicInboxIdentifier: 'api-inbox-id',
      labelPrefix: 'mb_ticket',
    },
    chatwoot: {},
  }, { chatwoot });

  const result = await manager.create({
    account_id: 2,
    inbox_id: 2,
    source_id: 'mb-auto-ticket-2-401',
    source_conversation_id: 20,
    name: 'Cliente',
    email: 'cliente@example.com',
    subject: 'Consulta sin respuesta',
    content: 'Pregunta original',
    priority: 'high',
    category: 'sin_respuesta',
  });

  assert.equal(result.ticket.id, 77);
  assert.equal(result.ticket.display_id, 17);
  assert.equal(calls[0][0], 'contact');
  assert.equal(calls[0][2].sourceId, 'mb-auto-ticket-2-401');
  assert.equal(calls[1][3].sourceConversationId, 20);
  assert.deepEqual(calls[2].slice(2), ['public-source', 17, 'Pregunta original']);
});

test('closes a ticket with resolved status and private note', async () => {
  const calls = [];
  const chatwoot = {
    createMessage: async (...args) => calls.push(['message', ...args]),
    addLabels: async (...args) => calls.push(['labels', ...args]),
    closeConversation: async (...args) => {
      calls.push(['close', ...args]);
      return { id: 77, status: 'resolved' };
    },
    updateConversationCustomAttributes: async (...args) => calls.push(['attrs', ...args])
  };
  const manager = new TicketManager({
    tickets: { accountId: 2, labelPrefix: 'mb_ticket' },
    chatwoot: {}
  }, { chatwoot });

  const result = await manager.close(77, { note: 'Caso verificado y resuelto.' });

  assert.equal(result.status, 'ticket_closed');
  assert.equal(result.ticket.id, 77);
  assert.equal(result.ticket.status, 'resolved');
  assert.equal(calls.some(call => call[0] === 'message' && call[3].privateMessage === true), true);
  assert.equal(calls.some(call => call[0] === 'close'), true);
  const attrsCall = calls.find(call => call[0] === 'attrs');
  assert.equal(attrsCall[3].support_resolution_reviewed, true);
  assert.equal(attrsCall[3].support_resolution_complete, true);
  assert.equal(attrsCall[3].support_conversation_ended, true);
});

test('escalates a ticket and marks it not resolved or ended', async () => {
  const calls = [];
  const chatwoot = {
    listAgents: async () => [{ id: 9, email: 'agent@example.com', name: 'Agent' }],
    openConversation: async (...args) => calls.push(['open', ...args]),
    setPriority: async (...args) => calls.push(['priority', ...args]),
    assignConversation: async (...args) => calls.push(['assign', ...args]),
    addLabels: async (...args) => calls.push(['labels', ...args]),
    createMessage: async (...args) => calls.push(['message', ...args]),
    updateConversationCustomAttributes: async (...args) => calls.push(['attrs', ...args])
  };
  const manager = new TicketManager({
    tickets: { accountId: 2, labelPrefix: 'mb_ticket' },
    chatwoot: {}
  }, { chatwoot });

  const result = await manager.escalate(77, {
    assignee_email: 'agent@example.com',
    note: 'Needs billing validation'
  });

  assert.equal(result.status, 'ticket_escalated');
  assert.equal(calls.some(call => call[0] === 'assign' && call[3].assigneeId === 9), true);
  const attrsCall = calls.find(call => call[0] === 'attrs');
  assert.equal(attrsCall[3].support_resolution_reviewed, true);
  assert.equal(attrsCall[3].support_resolution_complete, false);
  assert.equal(attrsCall[3].support_conversation_ended, false);
});

test('escalation rejects unknown assignee email', async () => {
  const manager = new TicketManager({
    tickets: { accountId: 2, labelPrefix: 'mb_ticket' },
    chatwoot: {}
  }, {
    chatwoot: { listAgents: async () => [] }
  });

  assert.throws(() => normalizeEscalation({ priority: 'critical' }, { accountId: 2 }), ValidationError);
  await assert.rejects(
    () => manager.escalate(77, { assignee_email: 'missing@example.com' }),
    /No Chatwoot agent found/
  );
});
