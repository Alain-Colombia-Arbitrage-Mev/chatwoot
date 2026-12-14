import { fetchJson } from './http.js';

export class ChatwootClient {
  constructor(config) {
    this.baseUrl = config.baseUrl;
    this.token = config.apiAccessToken;
    this.timeoutMs = config.timeoutMs;
    this.forwardedProto = config.forwardedProto || '';
    this.authHeaders = config.authHeaders || {};
  }

  async recentMessages(accountId, conversationId) {
    const path = `/api/v1/accounts/${accountId}/conversations/${conversationId}/messages`;
    const data = await this.request(path);
    return Array.isArray(data?.payload) ? data.payload : Array.isArray(data) ? data : [];
  }

  async listConversations(accountId, { page = 1, status = 'all', inboxId, teamId, assigneeType = 'all', q = '', labels = [] } = {}) {
    const query = new URLSearchParams({
      page: String(page),
      status,
      assignee_type: assigneeType
    });
    if (inboxId) query.set('inbox_id', String(inboxId));
    if (teamId) query.set('team_id', String(teamId));
    if (q) query.set('q', q);
    for (const label of labels) query.append('labels[]', label);

    const data = await this.request(`/api/v1/accounts/${accountId}/conversations?${query}`);
    const payload = data?.data?.payload || data?.payload || [];
    const meta = data?.data?.meta || data?.meta || {};
    return { payload: Array.isArray(payload) ? payload : [], meta };
  }

  async getConversation(accountId, conversationId) {
    return this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}`);
  }

  async deleteConversation(accountId, conversationId) {
    return this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}`, {
      method: 'DELETE'
    });
  }

  async listPortals(accountId) {
    const data = await this.request(`/api/v1/accounts/${accountId}/portals`);
    return Array.isArray(data?.payload) ? data.payload : [];
  }

  async listPublishedArticles(accountId, portalSlug) {
    const articles = [];
    for (let page = 1; ; page += 1) {
      const query = new URLSearchParams({
        page: String(page),
        status: 'published'
      });
      const data = await this.request(`/api/v1/accounts/${accountId}/portals/${encodeURIComponent(portalSlug)}/articles?${query}`);
      const payload = Array.isArray(data?.payload) ? data.payload : [];
      articles.push(...payload);
      const total = Number(data?.meta?.articles_count);
      if (payload.length === 0 || (Number.isSafeInteger(total) && articles.length >= total)) break;
    }
    return articles;
  }

  async searchContacts(accountId, q) {
    const query = new URLSearchParams({ q: String(q || '') });
    const data = await this.request(`/api/v1/accounts/${accountId}/contacts/search?${query}`);
    const payload = data?.payload || data?.data?.payload || data || [];
    return Array.isArray(payload) ? payload : [];
  }

  async createContact(accountId, { inboxId, sourceId, name, email, phoneNumber, identifier, customAttributes = {} }) {
    const data = await this.request(`/api/v1/accounts/${accountId}/contacts`, {
      method: 'POST',
      body: {
        inbox_id: inboxId,
        source_id: sourceId,
        name,
        email,
        phone_number: phoneNumber,
        identifier,
        custom_attributes: customAttributes,
        blocked: false
      }
    });
    return unwrapPayload(data);
  }

  async createPublicInboxContact(identifier, { sourceId, name, email, phoneNumber, identifier: contactIdentifier }) {
    const data = await this.request(`/public/api/v1/inboxes/${encodeURIComponent(identifier)}/contacts`, {
      method: 'POST',
      body: {
        source_id: sourceId,
        name,
        email,
        phone_number: phoneNumber,
        identifier: contactIdentifier,
      }
    });
    return data;
  }

  async createPublicConversation(identifier, contactSourceId, { subject, priority, category, sourceConversationId } = {}) {
    return this.request(
      `/public/api/v1/inboxes/${encodeURIComponent(identifier)}/contacts/${encodeURIComponent(contactSourceId)}/conversations`,
      {
        method: 'POST',
        body: {
          custom_attributes: {
            support_ticket_subject: subject,
            support_ticket_priority: priority,
            support_ticket_category: category,
            support_source_conversation_id: sourceConversationId,
          }
        }
      }
    );
  }

  async createPublicMessage(identifier, contactSourceId, conversationDisplayId, content) {
    return this.request(
      `/public/api/v1/inboxes/${encodeURIComponent(identifier)}/contacts/${encodeURIComponent(contactSourceId)}/conversations/${encodeURIComponent(conversationDisplayId)}/messages`,
      {
        method: 'POST',
        body: { content },
      }
    );
  }

  async publicConversationMessages(identifier, contactSourceId, conversationDisplayId) {
    return this.request(
      `/public/api/v1/inboxes/${encodeURIComponent(identifier)}/contacts/${encodeURIComponent(contactSourceId)}/conversations/${encodeURIComponent(conversationDisplayId)}/messages`
    );
  }

  async createConversation(accountId, {
    sourceId,
    inboxId,
    contactId,
    subject,
    content,
    status = 'open',
    priority,
    assigneeId,
    teamId,
    privateMessage = false
  }) {
    const body = {
      source_id: sourceId,
      inbox_id: inboxId,
      contact_id: contactId,
      status,
      assignee_id: assigneeId,
      team_id: assigneeId ? undefined : teamId,
      additional_attributes: subject ? { mail_subject: subject } : undefined,
      message: content ? {
        content,
        private: privateMessage,
        message_type: privateMessage ? 'outgoing' : 'incoming',
        content_type: 'text'
      } : undefined
    };
    Object.keys(body).forEach(key => body[key] === undefined && delete body[key]);
    const conversation = await this.request(`/api/v1/accounts/${accountId}/conversations`, {
      method: 'POST',
      body
    });
    const conversationId = responseId(conversation);
    if (priority && priority !== 'normal' && conversationId) {
      await this.setPriority(accountId, conversationId, priority).catch(() => null);
    }
    return conversation;
  }

  async conversationMessages(accountId, conversationId, { after = 0 } = {}) {
    const query = new URLSearchParams();
    if (Number(after) >= 0) query.set('after', String(after));
    const suffix = query.toString() ? `?${query}` : '';
    const data = await this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}/messages${suffix}`);
    return {
      payload: Array.isArray(data?.payload) ? data.payload : Array.isArray(data) ? data : [],
      meta: data?.meta || {}
    };
  }

  async hasNoteMarker(accountId, conversationId, marker) {
    const messages = await this.recentMessages(accountId, conversationId);
    return messages.some(message => message.private === true && String(message.content || '').includes(marker));
  }

  async sendTranscript(accountId, conversationId, email) {
    return this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}/transcript`, {
      method: 'POST',
      body: { email },
    });
  }

  async createMessage(accountId, conversationId, { content, privateMessage = true, sourceId, botId, contentAttributes, attachments = [] }) {
    const path = `/api/v1/accounts/${accountId}/conversations/${conversationId}/messages`;
    const body = {
      content,
      private: privateMessage,
      message_type: 'outgoing',
      content_type: 'text',
      source_id: sourceId,
      ...(botId ? { sender_type: 'AgentBot', sender_id: botId } : {}),
      ...(contentAttributes ? { content_attributes: contentAttributes } : {})
    };

    if (!attachments.length) {
      return this.request(path, { method: 'POST', body });
    }

    const form = new FormData();
    for (const [key, value] of Object.entries(body)) {
      if (value === undefined || value === null) continue;
      form.append(key, key === 'content_attributes' ? JSON.stringify(value) : String(value));
    }
    for (const attachment of attachments) {
      const blob = new Blob([attachment.data], { type: attachment.contentType || 'application/octet-stream' });
      form.append('attachments[]', blob, attachment.filename || 'attachment');
    }
    return this.requestForm(path, form);
  }

  async setPriority(accountId, conversationId, priority) {
    if (!priority || priority === 'normal') return null;
    return this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}/toggle_priority`, {
      method: 'POST',
      body: { priority }
    });
  }

  async openConversation(accountId, conversationId) {
    return this.setStatus(accountId, conversationId, 'open');
  }

  async closeConversation(accountId, conversationId) {
    return this.setStatus(accountId, conversationId, 'resolved');
  }

  async updateConversationCustomAttributes(accountId, conversationId, customAttributes, { merge = true } = {}) {
    return this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}/custom_attributes`, {
      method: 'POST',
      body: {
        custom_attributes: customAttributes,
        merge
      }
    });
  }

  async setStatus(accountId, conversationId, status) {
    return this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}/toggle_status`, {
      method: 'POST',
      body: { status }
    });
  }

  async assignTeam(accountId, conversationId, teamId) {
    if (!teamId) return null;
    return this.assignConversation(accountId, conversationId, { teamId });
  }

  async assignConversation(accountId, conversationId, { assigneeId, teamId } = {}) {
    if (!assigneeId && !teamId) return null;
    return this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}/assignments`, {
      method: 'POST',
      body: {
        assignee_id: assigneeId,
        team_id: assigneeId ? undefined : teamId
      }
    });
  }

  async listAgents(accountId) {
    const data = await this.request(`/api/v1/accounts/${accountId}/agents`);
    const payload = data?.payload || data?.data?.payload || data || [];
    return Array.isArray(payload) ? payload : [];
  }

  async listAssignableAgents(accountId, inboxId) {
    const query = new URLSearchParams([['inbox_ids[]', inboxId]]);
    const data = await this.request(`/api/v1/accounts/${accountId}/assignable_agents?${query}`);
    return data.payload;
  }

  async listTeams(accountId) {
    const data = await this.request(`/api/v1/accounts/${accountId}/teams`);
    const payload = data?.payload || data?.data?.payload || data || [];
    return Array.isArray(payload) ? payload : [];
  }

  async listTeamMembers(accountId, teamId) {
    const data = await this.request(`/api/v1/accounts/${accountId}/teams/${teamId}/team_members`);
    return Array.isArray(data) ? data : data?.payload || [];
  }

  async getInbox(accountId, inboxId) {
    return this.request(`/api/v1/accounts/${accountId}/inboxes/${inboxId}`);
  }

  async listConversationsByLabel(accountId, label, { maxPages = 50 } = {}) {
    const conversations = [];
    const seen = new Set();
    for (let page = 1; page <= maxPages; page += 1) {
      const { payload, meta } = await this.listConversations(accountId, {
        page,
        status: 'all',
        assigneeType: 'all',
        labels: [label]
      });
      let added = 0;
      for (const conversation of payload) {
        const id = Number(conversation?.id);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        conversations.push(conversation);
        added += 1;
      }
      const total = Number(meta?.all_count);
      if (Number.isSafeInteger(total) && conversations.length >= total) break;
      if (!payload.length || added === 0) break;
    }
    return conversations;
  }

  async listInboxes(accountId) {
    const data = await this.request(`/api/v1/accounts/${accountId}/inboxes`);
    const payload = data?.payload || data?.data?.payload || data || [];
    return Array.isArray(payload) ? payload : [];
  }

  async addLabels(accountId, conversationId, newLabels) {
    if (!newLabels.length) return null;
    const existing = await this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}/labels`);
    const currentLabels = existing?.payload || existing;
    const labels = Array.from(new Set([...currentLabels, ...newLabels]));
    if (labels.length === currentLabels.length) return existing;
    return this.request(`/api/v1/accounts/${accountId}/conversations/${conversationId}/labels`, {
      method: 'POST',
      body: { labels }
    });
  }

  requestForm(path, formData) {
    const headers = {};
    if (this.authHeaders['access-token']) {
      Object.assign(headers, this.authHeaders);
    } else {
      headers.api_access_token = this.token;
    }
    if (this.forwardedProto) headers['X-Forwarded-Proto'] = this.forwardedProto;

    return fetchJson(`${this.baseUrl}${path}`, {
      method: 'POST',
      body: formData,
      timeoutMs: Math.max(this.timeoutMs || 0, 60000),
      headers
    });
  }

  request(path, { method = 'GET', body } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.authHeaders['access-token']) {
      Object.assign(headers, this.authHeaders);
    } else {
      headers.api_access_token = this.token;
    }
    if (this.forwardedProto) headers['X-Forwarded-Proto'] = this.forwardedProto;

    return fetchJson(`${this.baseUrl}${path}`, {
      method,
      body,
      timeoutMs: this.timeoutMs,
      headers
    });
  }
}

function unwrapPayload(data) {
  if (Array.isArray(data?.payload)) return data.payload[0] || data;
  if (data?.payload?.contact) return data.payload.contact;
  if (data?.payload && typeof data.payload === 'object') return data.payload;
  return data;
}

function responseId(data) {
  return Number(data?.id || data?.payload?.id || data?.data?.id) || 0;
}
