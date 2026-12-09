import assert from 'node:assert/strict';
import test from 'node:test';
import { matchPublicFaq } from '../src/publicFaqs.js';

test('answers safe common FAQs and keeps account incidents for humans', () => {
  for (const [text, expected] of [
    ['cuanto cuestan las tarjetas', /10 USD/],
    ['cuanto cuesta la tarjeta fisica', /55 USD/],
    ['que beneficios tiene la tarjeta virtual', /pagos en línea/i],
    ['como activo mi tarjeta', /desde la plataforma/i],
    ['como recargo mi billetera', /cargar saldo/i],
    ['que es una transferencia sin gas', /BNB, USDT y USDC/],
    ['cuanto demora el envio de la tarjeta', /45 días laborables/i],
    ['como contacto soporte', /soporte@dracma\.club/i],
    ['horario de atencion', /lunes a viernes/i],
    ['¿Qué pasa si mi KYC dice pendiente?', /48 horas/],
    ['cuánto demora el kyc pendiente', /soporte@dracma\.club/i],
    ['mi kyc aparece pendiente', /48 horas/]
  ]) {
    const faq = matchPublicFaq(text);
    assert.ok(faq, text);
    assert.match(faq.answer, expected, text);
  }
  for (const text of [
    'mi tarjeta fue rechazada',
    'mi KYC sigue pendiente y ya envié los documentos',
    'no puedo ver el CVV',
    'necesito ver mi saldo',
    'quiero un reembolso',
    'no me llega el código de verificación'
  ]) {
    assert.equal(matchPublicFaq(text), null, text);
  }
});
