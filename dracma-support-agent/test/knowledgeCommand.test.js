import assert from 'node:assert/strict';
import test from 'node:test';
import { buildKnowledgeAck, buildKnowledgePayload, isKnowledgeCommandWebhook, parseKnowledgeCommand } from '../src/knowledgeCommand.js';

test('parses private kb command with metadata', () => {
  const command = parseKnowledgeCommand(`#kb Reenvio de OTP
Categoria: auth
Tags: otp, telefono
Pregunta: El usuario no recibe codigo OTP.
Respuesta: Validar telefono, correo y usar reenvio por SMS si el correo falla.`);

  assert.equal(command.valid, true);
  assert.equal(command.title, 'Reenvio de OTP');
  assert.equal(command.category, 'auth');
  assert.deepEqual(command.tags, ['otp', 'telefono']);
  assert.match(command.content, /reenvio por SMS/);
});

test('detects only private Chatwoot knowledge commands', () => {
  assert.equal(isKnowledgeCommandWebhook({
    event: 'message_created',
    private: true,
    content_type: 'text',
    content: '#memoria Validar pago exitoso antes de posicionar en arbol binario.'
  }), true);
  assert.equal(isKnowledgeCommandWebhook({
    event: 'message_created',
    private: false,
    content_type: 'text',
    content: '#kb texto publico'
  }), false);
});

test('builds account-scoped knowledge payload', () => {
  const command = parseKnowledgeCommand('#kb OTP\nEl codigo OTP por SMS se debe solicitar cuando falla el correo.');
  const payload = buildKnowledgePayload({
    id: 77,
    account: { id: 2 },
    conversation: { id: 15 },
    sender: { email: 'agent@example.com' }
  }, command, 'kb:77');

  assert.equal(payload.source, 'chatwoot_kb_note');
  assert.equal(payload.kb_scope, 'account');
  assert.equal(payload.kb_title, 'OTP');
  assert.equal(payload.sender.identifier, 'kb:account:2');
});


test('keeps the approved answer and video key separate from the indexed question', () => {
  const note = '#kb Mi perfil\nPregunta: ¿Dónde está mi perfil?\nRespuesta: Abre el menú y elige Mi perfil.\nVideo: perfil/abrir.mp4';
  const command = parseKnowledgeCommand(note);
  const payload = buildKnowledgePayload({ account: { id: 3 } }, command, 'kb:1');
  assert.equal(command.valid, true);
  assert.equal(payload.kb_answer, 'Abre el menú y elige Mi perfil.');
  assert.equal(payload.kb_video_key, 'perfil/abrir.mp4');
  assert.match(payload.content, /Pregunta:/);
  assert.doesNotMatch(payload.content, /abrir\.mp4/);
  for (const key of ['https://otro.example/a.mp4', '../a.mp4', 'perfil/a.mp4?token=abc', 'perfil/a.html']) {
    assert.equal(parseKnowledgeCommand(note.replace('perfil/abrir.mp4', key)).valid, false);
  }
});


test('records the approved answer language without translating it', () => {
  const note = '#kb Contact hours\nLanguage: en\nQuestion: When are you open?\nAnswer: We are open on weekdays.';
  const command = parseKnowledgeCommand(note);
  const payload = buildKnowledgePayload({ account: { id: 3 } }, command, 'kb:2');
  assert.equal(payload.kb_language, 'en');
  assert.equal(payload.kb_answer, 'We are open on weekdays.');
  assert.equal(parseKnowledgeCommand(note.replace('Language: en', 'Language: fr')).valid, false);
});


test('brands all knowledge acknowledgements with the configured name', () => {
  for (const [valid, stored] of [[true, true], [true, false], [false, false]]) {
    const command = { valid, title: 'FAQ', tags: [] };
    const note = buildKnowledgeAck({ command, stored, notePrefix: 'Dracma Soporte' });
    assert.match(note, /^\*\*Dracma Soporte - memoria\*\*/);
  }
});
