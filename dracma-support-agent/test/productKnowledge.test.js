import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEPOSIT_INCIDENT_ANSWER,
  DEPOSIT_INCIDENT_ANSWER_EN,
  SHIPPING_ANSWER,
  SHIPPING_ANSWER_EN,
  cardKnowledge,
  depositKnowledge,
  detectLanguage,
  isActivationIntent,
  isCardShippingQuestion,
  isDepositFeeQuestion,
  isDepositIncident,
  isPersonalCardIssue,
  isPersonalCardShippingQuestion,
  isProductInquiry,
  salesFollowup,
  shippingAnswer,
} from '../src/productKnowledge.js';

test('recognizes generic card and wallet inquiries without reclassifying personal cases', () => {
  for (const text of ['¿Cuánto cuesta la tarjeta virtual?', '¿Qué es la wallet?', 'What is the card price?']) {
    assert.equal(isProductInquiry(text), true, text);
  }
  for (const text of ['¿Cuánto cuesta si mi tarjeta fue rechazada?', '¿Qué es el error KYC de la wallet?', '¿Cuál es el saldo de la wallet?', '¿Qué beneficios tiene mi tarjeta?']) {
    assert.equal(isProductInquiry(text), false, text);
  }
});

test('card delivery states the fixed working-day period without disclaimers', () => {
  const delivery = cardKnowledge('tarjeta').find(({ payload }) =>
    payload.kb_answer.includes('45 días laborables')
  );
  assert.match(delivery.payload.kb_answer, /45 días laborables desde el despacho/);
  assert.doesNotMatch(delivery.payload.kb_answer, /estimaci[oó]n|fecha garantizada|sin garant[ií]a/i);
});

test('card answers reference the official help center and include English variants', () => {
  assert.equal(detectLanguage('How much do the Dracma cards cost?'), 'en');
  assert.equal(detectLanguage('¿Cuánto cuestan las tarjetas Dracma?'), 'es');

  assert.deepEqual(cardKnowledge('wallet'), []);
  assert.equal(cardKnowledge('tarjeta').length, 4);
  for (const { payload } of cardKnowledge('tarjeta')) {
    assert.match(payload.kb_answer, /https:\/\/ayuda\.dracma\.club\/hc\/user-guide\/articles\//);
  }
});

test('detects physical-card delivery questions and separates personal order cases', () => {
  for (const text of [
    '¿Cuánto demora el envío de la tarjeta?',
    '¿Cuánto tarda en llegar la tarjeta física?',
    '¿En cuánto tiempo se entrega la tarjeta física?',
    'When will my physical card arrive?'
  ]) {
    assert.equal(isCardShippingQuestion(text), true, text);
    assert.equal(isProductInquiry(text), false, text);
  }
  assert.equal(isPersonalCardShippingQuestion('¿Cuándo llega mi tarjeta física?'), true);
  assert.equal(isPersonalCardShippingQuestion('¿Cuánto demora el envío de la tarjeta?'), false);
  assert.equal(isPersonalCardShippingQuestion('When will my physical card arrive?'), true);
});

test('uses the approved short shipping message in Spanish and English', () => {
  for (const answer of [SHIPPING_ANSWER, SHIPPING_ANSWER_EN]) {
    assert.match(answer, /45 (?:días laborables|business days)/);
    assert.match(answer, /Q1 (?:de )?2027/);
    assert.match(answer, /menos de 100 horas|under 100 hours/);
    assert.match(answer, /tarjeta virtual|virtual card/);
  }
  assert.equal(shippingAnswer('es'), SHIPPING_ANSWER);
  assert.equal(shippingAnswer('en'), SHIPPING_ANSWER_EN);
});


test('recognizes card issuance and activation as product intent', () => {
  for (const text of [
    'como activo mi tarjeta virtual',
    'quiero emitir mi tarjeta',
    'como solicito la tarjeta fisica',
    'donde obtengo la tarjeta virtual'
  ]) {
    assert.equal(isProductInquiry(text), true, text);
    assert.equal(isActivationIntent(text), true, text);
  }
  assert.match(salesFollowup('es', { activation: true }), /emitirla y activarla/i);
  assert.doesNotMatch(salesFollowup('es', { activation: true }), /estimaci[oó]n|garant[ií]a/i);
  assert.match(salesFollowup('es', { product: 'physical' }), /opción completa/i);
  assert.match(salesFollowup('es', { product: 'physical' }), /45 días laborables/);
});

test('detects failed or missing deposits and answers with safe intake steps', () => {
  for (const text of [
    'Hice un depósito y no ha llegado',
    'Mi recarga falló y no se reflejó',
    'Deposité ayer y sigue pendiente',
    'My top up failed and was not credited'
  ]) {
    assert.equal(isDepositIncident(text), true, text);
  }
  for (const text of ['¿Cómo deposito en la billetera?', '¿Cuánto cuesta una recarga?', 'Tengo un recargo pendiente en mi compra']) {
    assert.equal(isDepositIncident(text), false, text);
  }
  for (const answer of [DEPOSIT_INCIDENT_ANSWER, DEPOSIT_INCIDENT_ANSWER_EN]) {
    assert.match(answer, /comprobante|receipt|ID de la transacción|transaction ID/i);
    assert.match(answer, /CVV|contraseñas|passwords/i);
    assert.match(answer, /prioritario|priority/i);
    assert.doesNotMatch(answer, /reembolso inmediato|garantizado|guaranteed/i);
  }
});

test('answers the 1% wallet deposit fee without card prices', () => {
  const question = '¿Qué comisión se cobra al depositar en la billetera?';
  assert.equal(isDepositFeeQuestion(question), true);
  const docs = depositKnowledge(question);
  assert.equal(docs.length, 1);
  assert.match(docs[0].payload.kb_answer, /comisión del 1 %/);
  assert.doesNotMatch(docs[0].payload.kb_answer, /10 USD|55 USD/);
});

test('detects English personal card incidents', () => {
  for (const text of ['My card was rejected', 'My card was declined', 'My card is blocked']) {
    assert.equal(isPersonalCardIssue(text), true, text);
  }
});
