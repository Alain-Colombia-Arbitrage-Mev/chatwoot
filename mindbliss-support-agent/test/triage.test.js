import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSupportPrompt,
  classifySupportText,
  normalizeCustomerCopy,
  redactPromptSensitiveText,
  shouldProcessWebhook,
} from '../src/triage.js';

test('detects support category and priority', () => {
  assert.deepEqual(
    classifySupportText('No puedo validar mi codigo OTP del telefono').support,
    true
  );
  assert.equal(
    classifySupportText('No puedo validar mi codigo OTP del telefono').category,
    'auth'
  );
  assert.equal(
    classifySupportText('Tengo un cargo no reconocido en mi tarjeta').priority,
    'urgent'
  );
});

test('ignores non support content', () => {
  assert.equal(
    classifySupportText('Tenemos una propuesta comercial de publicidad')
      .support,
    false
  );
});

test('processes only incoming public message_created events', () => {
  assert.equal(
    shouldProcessWebhook({
      event: 'message_created',
      private: false,
      message_type: 'incoming',
      content_type: 'text',
      content: 'Mi pago no activa el arbol',
    }),
    true
  );
  assert.equal(
    shouldProcessWebhook({
      event: 'message_created',
      private: true,
      message_type: 'incoming',
      content_type: 'text',
      content: 'nota privada',
    }),
    false
  );
});

test('support prompt requests missing intake data and redacts long numbers', () => {
  const prompt = buildSupportPrompt(
    {
      content: 'No llega el codigo OTP al telefono 3001234567',
      conversation: { id: 15, custom_attributes: {} },
      sender: {},
    },
    {
      category: 'auth',
      priority: 'high',
    },
    []
  );

  assert.match(prompt, /Datos faltantes: nombre completo, telefono o WhatsApp/);
  assert.match(prompt, /telefono \[numero-redactado\]/);
  assert.doesNotMatch(prompt, /3001234567/);
});


test('redacts private numbers without damaging help center article URLs', () => {
  const text = 'Tarjeta 4111111111111111 en https://ayuda.dracma.club/hc/user-guide/articles/1796759347-cuanto-cuesta-la-tarjeta-virtual';

  const redacted = redactPromptSensitiveText(text);

  assert.match(redacted, /Tarjeta \[numero-redactado\]/);
  assert.match(redacted, /articles\/1796759347-cuanto-cuesta-la-tarjeta-virtual/);
});

test('accepts natural support questions without punctuation', () => {
  for (const text of [
    'horario de atencion',
    'como puedo contactar soporte',
    'cuanto cuesta la tarjeta virtual',
    'cuanto demora el envio de la tarjeta',
    'en que paises esta disponible',
    'como activo mi tarjeta'
  ]) {
    const triage = classifySupportText(text);
    assert.equal(triage.support, true, text);
  }
});


test('normalizes customer copy without legal or delivery disclaimers', () => {
  const text = 'Mindbliss Power informa: La entrega se estima en 45 días hábiles desde el despacho. Es una estimación, no una fecha garantizada. Sin garantía de entrega a tiempo.';
  const normalized = normalizeCustomerCopy(text);
  assert.doesNotMatch(normalized, /mindbliss|estimaci|fecha garantizada|sin garant/i);
  assert.match(normalized, /Dracma/);
  assert.match(normalized, /45 días laborables desde el despacho/);
});


test('treats general pending KYC timing as informational but keeps personal KYC cases sensitive', () => {
  for (const text of [
    '¿Qué pasa si mi KYC dice pendiente?',
    'cuánto demora el kyc pendiente',
    'mi kyc aparece pendiente'
  ]) {
    const triage = classifySupportText(text);
    assert.equal(triage.support, true, text);
    assert.equal(triage.category, 'general', text);
    assert.equal(triage.priority, 'normal', text);
  }

  for (const text of [
    'mi kyc sigue pendiente de validación',
    'mi KYC sigue pendiente y ya envié los documentos',
    'quiero consultar el estado de mi KYC'
  ]) {
    const triage = classifySupportText(text);
    assert.equal(triage.category, 'account', text);
  }
});

test('keeps informational card questions out of sensitive payment triage', () => {
  for (const text of [
    'cuanto cuesta la tarjeta virtual',
    'que beneficios tiene la tarjeta fisica',
    'como activo mi tarjeta virtual',
    'cuales son los limites de la tarjeta',
    'puedo usar la tarjeta en colombia',
    'quiero una tarjeta virtual'
  ]) {
    const triage = classifySupportText(text);
    assert.equal(triage.category, 'general', text);
    assert.equal(triage.priority, 'normal', text);
  }
  for (const text of ['mi tarjeta fue rechazada', 'tengo un cargo no reconocido', 'quiero solicitar un reembolso']) {
    const triage = classifySupportText(text);
    assert.equal(triage.category, 'payments', text);
  }
});
