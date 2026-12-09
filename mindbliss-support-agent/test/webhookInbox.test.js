import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WebhookInbox } from '../src/webhookInbox.js';

test('acknowledges webhooks through a persistent serial queue', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dracma-webhook-inbox-'));
  const file = path.join(dir, 'queue');
  const queue = new WebhookInbox({ file });
  await queue.append({ event: 'message_created', id: 1 }, 'd1');
  await queue.append({ event: 'message_created', id: 2 }, 'd2');

  const order = [];
  const result = await queue.drain(async (payload, deliveryId) => order.push(`${payload.id}:${deliveryId}`));
  assert.deepEqual(result, { processed: 2, failed: 0 });
  assert.deepEqual(order, ['1:d1', '2:d2']);
  assert.deepEqual(queue.pending(), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('keeps failed webhooks for a later retry', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dracma-webhook-inbox-'));
  const file = path.join(dir, 'queue');
  const queue = new WebhookInbox({ file });
  await queue.append({ event: 'message_created', id: 1 }, 'd1');
  const result = await queue.drain(async () => { throw new Error('temporary'); });
  assert.deepEqual(result, { processed: 0, failed: 1 });
  assert.equal(queue.pending().length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});


test('does not lose webhooks appended while a batch is being processed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dracma-webhook-inbox-'));
  const file = path.join(dir, 'queue');
  const queue = new WebhookInbox({ file });
  await queue.append({ id: 1 }, 'd1');
  const seen = [];
  const draining = queue.drain(async payload => {
    seen.push(payload.id);
    if (payload.id === 1) await queue.append({ id: 2 }, 'd2');
  });
  await draining;
  await queue.drain(async payload => seen.push(payload.id));
  assert.deepEqual(seen, [1, 2]);
  assert.deepEqual(queue.pending(), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
