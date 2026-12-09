import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatwootClient } from '../src/chatwootClient.js';

test('conversationMessages explicitly sends after=0 for full-history imports', async () => {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), headers: init.headers || {} });
    return new Response('{"payload":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const client = new ChatwootClient({
      baseUrl: 'http://rails:3000',
      apiAccessToken: 'token',
      timeoutMs: 1000,
      forwardedProto: 'https'
    });
    await client.conversationMessages(1, 55);
    assert.match(requests[0].url, /after=0$/);
    assert.equal(requests[0].headers['X-Forwarded-Proto'], 'https');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sends a transcript request to the account-scoped conversation endpoint', async () => {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), method: init.method, body: JSON.parse(init.body || '{}') });
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const client = new ChatwootClient({
      baseUrl: 'http://rails:3000',
      apiAccessToken: 'token',
      timeoutMs: 1000
    });
    await client.sendTranscript(3, 77, 'soporte@dracma.club');
    assert.match(requests[0].url, /\/api\/v1\/accounts\/3\/conversations\/77\/transcript$/);
    assert.equal(requests[0].method, 'POST');
    assert.deepEqual(requests[0].body, { email: 'soporte@dracma.club' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('createConversation sends assignment and subject fields', async () => {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), body: JSON.parse(init.body || '{}') });
    return new Response('{"id":77}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const client = new ChatwootClient({
      baseUrl: 'http://rails:3000',
      apiAccessToken: 'token',
      timeoutMs: 1000
    });
    await client.createConversation(2, {
      sourceId: 'cliente@example.com',
      inboxId: 7,
      contactId: 44,
      subject: 'OTP no llega',
      content: 'No llega el codigo',
      priority: 'normal',
      assigneeId: 9
    });

    assert.match(requests[0].url, /\/api\/v1\/accounts\/2\/conversations$/);
    assert.equal(requests[0].body.assignee_id, 9);
    assert.equal(requests[0].body.additional_attributes.mail_subject, 'OTP no llega');
    assert.equal(requests[0].body.message.message_type, 'incoming');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('preserves existing labels and does not rewrite labels on a repeat or failed read', async () => {
  const client = new ChatwootClient({});
  const calls = [];
  let labels = ['human-review'];
  client.request = async (_path, options) => {
    if (options) {
      calls.push(options);
      labels = options.body.labels;
    }
    return { payload: labels };
  };
  await client.addLabels(3, 5, ['mb_ticket']);
  await client.addLabels(3, 5, ['mb_ticket']);
  assert.deepEqual(labels, ['human-review', 'mb_ticket']);
  assert.equal(calls.length, 1);
  client.request = async (_path, options) => {
    assert.equal(options, undefined);
    throw new Error('cannot read labels');
  };
  await assert.rejects(client.addLabels(3, 5, ['mb_ticket']), /cannot read labels/);
});

test('deletes a conversation through the account-scoped Chatwoot endpoint', async () => {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), method: init.method });
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const client = new ChatwootClient({
      baseUrl: 'http://rails:3000',
      apiAccessToken: 'token',
      timeoutMs: 1000
    });
    await client.deleteConversation(2, 55);
    assert.equal(requests[0].method, 'DELETE');
    assert.match(requests[0].url, /\/api\/v1\/accounts\/2\/conversations\/55$/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('loads every published help center article page', async () => {
  const client = new ChatwootClient({ baseUrl: 'http://rails:3000', apiAccessToken: 'token' });
  const pages = [];
  client.request = async path => {
    pages.push(path);
    if (path.includes('page=1')) {
      return {
        payload: [{ id: 1, title: 'One' }],
        meta: { articles_count: 2 }
      };
    }
    return {
      payload: [{ id: 2, title: 'Two' }],
      meta: { articles_count: 2 }
    };
  };

  const articles = await client.listPublishedArticles(2, 'guia-dracma');

  assert.deepEqual(articles.map(article => article.id), [1, 2]);
  assert.equal(pages.length, 2);
  assert.match(pages[0], /status=published/);
});
