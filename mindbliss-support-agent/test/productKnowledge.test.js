import assert from 'node:assert/strict';
import test from 'node:test';
import { cardKnowledge, isProductInquiry } from '../src/productKnowledge.js';

test('recognizes generic card and wallet inquiries without reclassifying personal cases', () => {
  for (const text of ['¿Cuánto cuesta la tarjeta virtual?', '¿Qué es la wallet?', 'What is the card price?']) {
    assert.equal(isProductInquiry(text), true, text);
  }
  for (const text of ['¿Cuánto cuesta si mi tarjeta fue rechazada?', '¿Qué es el error KYC de la wallet?', '¿Cuál es el saldo de la wallet?', '¿Qué beneficios tiene mi tarjeta?']) {
    assert.equal(isProductInquiry(text), false, text);
  }
});

test('card answers reference the official help center', () => {
  assert.deepEqual(cardKnowledge('wallet'), []);
  assert.equal(cardKnowledge('tarjeta').length, 2);
  for (const { payload } of cardKnowledge('tarjeta')) {
    assert.match(payload.kb_answer, /https:\/\/ayuda\.dracma\.club\/hc\/user-guide\/articles\//);
  }
});
