import { cleanText } from './triage.js';
import { unansweredLabel, unansweredQuestionKey } from './answerLearning.js';
import { ChatwootClient } from './chatwootClient.js';

export class UnansweredQuestionCollector {
  constructor(config, deps = {}) {
    this.config = config;
    this.chatwoot =
      deps.chatwoot ||
      new ChatwootClient({
        ...config.chatwoot,
        apiAccessToken:
          config.chatwoot.supportApiAccessToken || config.chatwoot.apiAccessToken,
      });
  }

  async list({ accountId, limit = 100 } = {}) {
    const id = Number(accountId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('account_id must be a positive integer');
    const labels = new Set([unansweredLabel(this.config.chatwoot.labelPrefix)]);
    if (this.config.chatwoot.labelPrefix === 'dracma_ai') labels.add(unansweredLabel('mb_ai'));
    const conversations = [];
    for (const label of labels) {
      conversations.push(...await this.chatwoot.listConversationsByLabel(id, label, { maxPages: 100 }));
    }
    const keys = new Map();
    for (const conversation of conversations.slice(0, Math.min(limit, 500))) {
      const { payload } = await this.chatwoot.conversationMessages(id, conversation.id);
      for (const message of payload) {
        if (message.private !== true || !String(message.content || '').includes('MB-UNANSWERED: 1')) continue;
        const question = extractMarker(message.content, 'Pregunta:');
        if (!question) continue;
        const key = unansweredQuestionKey(question);
        const existing = keys.get(key);
        keys.set(key, {
          key,
          question,
          count: (existing?.count || 0) + 1,
          last_seen: message.created_at || conversation.updated_at || null,
          conversation_id: conversation.id
        });
      }
    }
    return Array.from(keys.values())
      .sort((a, b) => b.count - a.count || String(b.last_seen).localeCompare(String(a.last_seen)))
      .slice(0, Math.min(limit, 500));
  }
}

function extractMarker(content, marker) {
  const line = String(content || '')
    .split(/\r?\n/)
    .find(item => item.startsWith(marker));
  return cleanText(line ? line.slice(marker.length) : '').slice(0, 900);
}
