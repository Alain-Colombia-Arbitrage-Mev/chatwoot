# Mindbliss Support Agent

Bridge between Chatwoot and AI support agents for Dracma.

Flow:

1. Chatwoot sends a signed `message_created` webhook from the dedicated AgentBot.
2. This bridge verifies `X-Chatwoot-Signature`.
3. Non-support or private/outgoing messages are ignored.
4. Support messages can be enriched with Qdrant memories from the same chat.
5. The bridge adds labels, priority and a private note for the human support team.
6. The bridge routes the conversation to a Chatwoot team or support agent.
7. If configured, it stores redacted vector memory in Qdrant for that chat.
8. When a case is resolved, it can store a redacted transcript for that same chat.

Public replies are disabled by default. Use `CHATWOOT_AI_PUBLIC_REPLIES=true` only after QA.

## Mandatory human handoff

Questions about how long a card shipment or delivery takes are not answered by
the bot. The bridge records a private escalation note, opens the conversation,
and leaves the reply to a human support agent. This applies to wording such as
"cuánto demora el envío de la tarjeta" even when the card is not described as
physical. Price and product questions remain on the grounded FAQ path.

## AI answer provider

Use OpenRouter for the support AI agent:

```env
SUPPORT_AI_PROVIDER=openrouter
OPENROUTER_API_KEY=...
OPENROUTER_CHAT_URL=https://openrouter.ai/api/v1/chat/completions
OPENROUTER_CHAT_MODEL=upstage/solar-pro4
OPENROUTER_HTTP_REFERER=https://soporte.mindblisspower.com
OPENROUTER_APP_TITLE=Mindbliss Chatwoot Support Agent
OPENROUTER_CHAT_TIMEOUT_MS=90000
OPENROUTER_CHAT_MAX_TOKENS=700
OPENROUTER_CHAT_TEMPERATURE=0.2
OPENROUTER_CHAT_MAX_ANSWER_CHARS=1800
```

The agent asks the model for strict JSON with `answer`, `escalate` and `sources`.
If the model returns free text or uncertain output, the bridge marks the case for
human escalation instead of trusting the response. The `user` field sent to
OpenRouter is a stable hash, not the contact email.

The legacy provider still works when needed:

```env
SUPPORT_AI_PROVIDER=mindbliss
VP_SUPPORT_AI_URL=http://mindbrain-vp-support:9096
VP_SUPPORT_AI_TOKEN=...
```

## Automatic support routing

The bridge includes a deterministic router for assigning conversations to the
right support team or responsible agent. It does not ask the LLM to choose the
agent; the model only classifies and answers, while routing follows explicit
rules.

```env
SUPPORT_ROUTING_ENABLED=true
SUPPORT_ROUTING_RULES=[{"name":"auth","categories":["auth"],"priorities":["high","urgent"],"team_id":12,"agent_emails":["soporte-auth@example.com"]},{"name":"payments","categories":["payments"],"team_id":13,"agent_emails":["pagos@example.com"]}]
SUPPORT_ROUTING_DEFAULT_TEAM_ID=10
SUPPORT_ROUTING_DEFAULT_ASSIGNEE_EMAIL=
SUPPORT_ROUTING_PRIORITY_TEAM_MAP=urgent:10,high:11
SUPPORT_ROUTING_STICKY_RETURNING_AGENT=true
SUPPORT_ROUTING_PREFER_AVAILABLE_AGENTS=true
SUPPORT_ROUTING_ALLOWED_AGENT_ROLES=agent
```

Rules can match `categories`, `priorities`, `labels` and `keywords`. The first
highest-score match wins. If the conversation already has a human assignee and
`SUPPORT_ROUTING_STICKY_RETURNING_AGENT=true`, the router keeps that agent so a
returning customer reaches the same responsible person. If an escalation is
required, routing metadata sets `support_escalated=true` after assignment, so
Chatwoot emails the assigned agent and team members through the existing
escalation notification service.

## Local test

```bash
cd mindbliss-support-agent
npm test
```

## Support EC2 deploy shape

Run the bridge only on the support EC2:

```bash
docker compose -f docker-compose.production.yaml -f docker-compose.mindbliss-support.yaml up -d mindbliss-support-agent
```

The compose overlay joins Chatwoot's default network and the support-only `ai-memory_default`
network. On soporte, Qdrant, FalkorDB, `vp-support` and `vp-kb-indexer` live in `/opt/ai-memory`;
the bridge reaches memory services as `http://mindbrain-qdrant:6333` and
`redis://:<FALKORDB_PASSWORD>@mindbrain-falkordb:6379` inside that private Docker network.
`vp-support` is only required when `SUPPORT_AI_PROVIDER=mindbliss`.

Chatwoot's own `REDIS_URL` is separate and should stay pointed at Chatwoot Redis
(`redis:6379`) for Rails/Sidekiq. Do not reuse it for FalkorDB memory; FalkorDB
only shares the Redis wire protocol.

Preferred production URLs:

```env
SUPPORT_AI_PROVIDER=openrouter
OPENROUTER_CHAT_URL=https://openrouter.ai/api/v1/chat/completions
OPENROUTER_CHAT_MODEL=upstage/solar-pro4
QDRANT_URL=http://mindbrain-qdrant:6333
FALKORDB_URL=redis://:<FALKORDB_PASSWORD>@mindbrain-falkordb:6379
OPENROUTER_RERANK_URL=https://openrouter.ai/api/v1/rerank
SUPPORT_RERANK_MODEL=cohere/rerank-4-pro
RESOLUTION_MEMORY_ENABLED=true
RESOLUTION_MEMORY_INCLUDE_PRIVATE=false
RESOLUTION_MEMORY_MAX_MESSAGES=150
RESOLUTION_MEMORY_CHUNK_MAX_CHARS=3500
```

## Text pilot in one inbox

Set `CHATWOOT_PILOT_ACCOUNT_ID` and `CHATWOOT_PILOT_INBOX_ID` on a dedicated
bridge instance, alongside the isolated memory settings below. Both IDs are
required. `CHATWOOT_PILOT_INBOX_ID` accepts a comma-separated list (for example
`1,3` for the main widget and the Help Center ticket widget). The AgentBot must
also be assigned to each listed inbox in Chatwoot. Only signed webhooks from
that account and those inboxes are accepted.
In that inbox, publish customer-safe FAQs via a private agent note beginning
with `#kb`. Relevant approved workspace FAQs are added to the prompt separately
from the chat history. The pilot produces private drafts only and opens the
conversation for human review if no FAQ qualifies or model generation fails.

## Automatic CRM tickets for unanswered questions

Set an explicit ticket account and inbox to create a new CRM conversation when
the grounded agent cannot answer. Automatic creation is deduplicated by the
private ticket marker and the source message. The new ticket keeps the customer
question and points back to the original conversation:

```env
SUPPORT_TICKETS_ENABLED=true
SUPPORT_TICKET_AUTO_CREATE=true
SUPPORT_TICKET_ACCOUNT_ID=3
SUPPORT_TICKET_INBOX_ID=4
SUPPORT_TICKET_PUBLIC_INBOX_IDENTIFIER=<api-inbox-identifier>
SUPPORT_TICKET_EMAIL_TO=soporte@dracma.club
SUPPORT_TICKET_DEFAULT_PRIORITY=high
SUPPORT_TICKET_DEFAULT_CATEGORY=sin_respuesta
SUPPORT_TICKET_LABEL_PREFIX=mb_ticket
```

The original conversation remains escalated and receives a private note linking
to the new ticket. Pricing, FAQ, sensitive-payment, account and identity cases
follow their existing safety rules; this automatic CRM handoff applies only to
the explicit `unanswered` result.

Each created ticket sends a Chatwoot transcript containing the customer request
to `SUPPORT_TICKET_EMAIL_TO`. Transcript delivery uses the account's configured
email channel SMTP, so API tickets can reach the support mailbox even though the
ticket inbox has no AgentBot. A successful delivery is stored in the persistent
ticket ledger and is not repeated on webhook retries.

## Fast public replies and timing

Deterministic card and public-FAQ answers are posted before memory enrichment,
labels, priority updates and persistence. The optional Chatwoot work runs after
the public message without delaying the next webhook. A single ordered spool
still serializes customer messages, retries failed deliveries and drains new
arrivals without waiting for the 500 ms safety interval.

Runtime logs include `support_message_timing` events with
`reply_selection_ms`, `public_reply_ms`, `total_ms` and
`background_enrichment_ms`. Filter the support-agent logs by
`support_message_timing` when investigating slow responses.

## Isolated chat memory

Configure one bridge per AgentBot, with its dedicated webhook secret and API token:

```env
SUPPORT_AI_PROVIDER=openrouter
MEMORY_ENABLED=true
CHATWOOT_MEMORY_TENANT_ID=installation-a
CHATWOOT_MEMORY_BOT_ID=7
QDRANT_URL=http://qdrant:6333
QDRANT_MEMORY_COLLECTION=chatwoot_memory
```

Use a stable tenant ID unique to each Chatwoot installation sharing Qdrant. The
bridge reads the workspace (Chatwoot account), contact and conversation IDs from
signed webhooks, not from the model or message text. A missing identity skips
conversational memory. Use Qdrant 1.10+ on a private network; the application
filters and verifies tenant, account, bot, contact and conversation on every
chat lookup. A Qdrant credential with collection-wide access can still read
all points, so only trusted services should have it.

This mode does not read old unscoped chat points or FalkorDB. Approved email
knowledge is separate and must be published explicitly for the tenant/account
before it can be selected. Existing points are not migrated or deleted. Keep
private transcripts disabled (`RESOLUTION_MEMORY_INCLUDE_PRIVATE=false`).
Historical imports do not populate isolated chat memory: they do not prove
which bot handled the historical chat. Review collection retention and contact
deletion procedures before enabling memory with production data.

Check runtime wiring:

```bash
curl -fsS http://127.0.0.1:9108/healthz
curl -fsS http://127.0.0.1:9108/readyz
```

`/readyz?external=1` also calls the configured reranker provider. Use it manually because it
can consume paid OpenRouter/Cohere requests.

Provision the AgentBot inside the Chatwoot Rails container:

```bash
MINDBLISS_AGENT_ACCOUNT_ID=2 \
MINDBLISS_AGENT_INBOX_IDS=all \
bundle exec rails runner deployment/mindbliss_support_agent_setup.rb
```

## Ticket operations

The bridge also exposes a localhost-only ticket API backed by Chatwoot
conversations. Protect it with `SUPPORT_TICKET_TOKEN`; set
`SUPPORT_TICKET_ACCOUNT_ID=2` and optionally `SUPPORT_TICKET_INBOX_ID` for the
default inbox used when creating tickets.

List tickets:

```bash
curl -fsS 'http://127.0.0.1:9108/tickets?status=open&account_id=2' \
  -H "Authorization: Bearer $SUPPORT_TICKET_TOKEN"

curl -fsS 'http://127.0.0.1:9108/tickets?status=closed&account_id=2' \
  -H "Authorization: Bearer $SUPPORT_TICKET_TOKEN"
```

List routing targets:

```bash
curl -fsS 'http://127.0.0.1:9108/tickets/agents?account_id=2' \
  -H "Authorization: Bearer $SUPPORT_TICKET_TOKEN"

curl -fsS 'http://127.0.0.1:9108/tickets/teams?account_id=2' \
  -H "Authorization: Bearer $SUPPORT_TICKET_TOKEN"

curl -fsS 'http://127.0.0.1:9108/tickets/inboxes?account_id=2' \
  -H "Authorization: Bearer $SUPPORT_TICKET_TOKEN"
```

Create a ticket and route it to a responsible agent. Assignment uses Chatwoot's
native notification settings, including email notifications when enabled for the
agent:

```bash
curl -fsS -X POST http://127.0.0.1:9108/tickets \
  -H "Authorization: Bearer $SUPPORT_TICKET_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "account_id": 2,
    "inbox_id": 1,
    "email": "cliente@example.com",
    "name": "Cliente",
    "subject": "OTP no llega",
    "content": "El usuario no puede validar el codigo OTP.",
    "category": "auth",
    "priority": "high",
    "assignee_email": "agente@example.com"
  }'
```

Close or escalate an existing ticket:

```bash
curl -fsS -X POST http://127.0.0.1:9108/tickets/123/close \
  -H "Authorization: Bearer $SUPPORT_TICKET_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"account_id":2,"note":"Validado y resuelto."}'

curl -fsS -X POST http://127.0.0.1:9108/tickets/123/escalate \
  -H "Authorization: Bearer $SUPPORT_TICKET_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"account_id":2,"priority":"urgent","assignee_email":"lider@example.com","note":"Requiere revision manual."}'
```

## Import existing conversations

Historical import can still be used as a dry run to estimate the number of
support chunks. It does not write them to conversational memory because the
historical API does not establish the identity of the receiving bot:

```bash
docker compose -f docker-compose.production.yaml -f docker-compose.mindbliss-support.yaml exec \
  mindbliss-support-agent node src/importConversations.js \
  --account-id 2 \
  --max-conversations 10 \
  --dry-run
```

## Add documentation from Chatwoot

Agents can add support knowledge without opening Qdrant/FalkorDB directly. In any
Chatwoot conversation, create a private note that starts with `#kb`, `#memoria`
or `/kb`:

```text
#kb OTP por SMS
Categoria: auth
Tags: otp, telefono
Pregunta: El usuario no recibe el codigo OTP por correo.
Respuesta: Validar el telefono del usuario y usar reenvio por SMS cuando el correo falle.
```

The bridge stores the note as account-level knowledge in Qdrant (and FalkorDB
only outside isolated mode),
adds labels to the conversation, and replies with a private confirmation note
containing `MB-KB-ID`. Public customer messages are never created by this flow.


## FAQ and memory maintenance

Set `SUPPORT_MAINTENANCE_ENABLED=true` and a long random
`SUPPORT_MAINTENANCE_TOKEN` on the support agent. Set the same token and
`SUPPORT_AGENT_INTERNAL_URL=http://mindbliss-support-agent:9108` on the Chatwoot
web container. The **Support CRM** page then shows these admin-only actions:

- **Update FAQs** reads published Help Center articles and upserts them into Qdrant.
  It also publishes the versioned bilingual Dracma FAQ catalog as
  `dracma_public_faq` documents. Each Spanish or English answer includes its
  canonical question variants, so exact FAQ phrases and semantic paraphrases
  share one source of truth. Stale managed FAQ entries are removed per source;
  manual `chatwoot_kb_note` knowledge is preserved.
- **Clear memory** removes learned conversation memories while preserving FAQ
  knowledge and Chatwoot conversations.
- **Delete conversations** first queues every account conversation for Chatwoot
  deletion, then clears learned conversation memory. It requires the exact
  confirmation phrase shown in the dialog and never runs from a one-click action.

The destructive actions use the authenticated Chatwoot administrator session.
The browser never receives either the Chatwoot API token or the maintenance token.
