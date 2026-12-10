#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../src/config.js';
import { MemoryStore } from '../src/memoryStore.js';
import { runStressCorpus } from '../src/stressCorpus.js';
import { SupportBrain } from '../src/supportBrain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const corpusPath = path.join(root, 'stress', 'questions-without-question-marks.json');

function positiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

const config = readConfig();
if (process.env.ALLOW_PRODUCTION_STRESS_TEST !== 'YES') {
  throw new Error('Set ALLOW_PRODUCTION_STRESS_TEST=YES to run the stress test');
}
const questions = JSON.parse(await readFile(corpusPath, 'utf8'));
const limit = positiveInt(process.env.STRESS_QUESTION_LIMIT, questions.length);
const summary = await runStressCorpus({
  questions: questions.slice(0, Math.min(limit, questions.length)),
  accountId: config.chatwoot.pilotAccountId,
  inboxId: config.chatwoot.pilotInboxIds[0],
  conversationId: Number(process.env.STRESS_CONVERSATION_ID || 990000000),
  contactId: Number(process.env.STRESS_CONTACT_ID || 990000001),
  runId: new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14),
  memory: new MemoryStore(config.memory),
  supportBrain: new SupportBrain(config.support),
  minRelevance: config.knowledge.chatMinRelevance,
  tutorialOrigin: config.knowledge.tutorialOrigin,
  concurrency: positiveInt(process.env.STRESS_CONCURRENCY, 2)
});
console.log(JSON.stringify(summary, null, 2));
if (summary.processed !== summary.requested || summary.memoryStored !== summary.requested) {
  process.exitCode = 1;
}
