import assert from 'node:assert/strict';
import test from 'node:test';
import { faqKnowledgeDocuments, matchPublicFaq, publicFaqKnowledge } from '../src/publicFaqs.js';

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
    ['no puedo ver el CVV', /15 segundos/],
    ['I cannot see my CVV', /15 seconds/],
    ['cuánto demora el kyc pendiente', /soporte@dracma\.club/i],
    ['mi kyc aparece pendiente', /48 horas/],
    ['How much do Dracma cards cost?', /10 USD/],
    ['How do I activate or issue a Dracma card?', /activate the card/i],
    ['What are the benefits of Dracma cards?', /supports online payments/i],
    ['What is the Dracma wallet?', /load and manage balance/i],
    ['How do I add funds to my wallet?', /add funds/i],
    ['How do gasless transfers work?', /covers the network fee/i],
    ['What are the card limits and fees?', /Limits depend/i],
    ['In which countries are the cards available?', /availability depends/i],
    ['What happens if my KYC says pending?', /48 hours/],
    ['How can I contact Dracma support?', /soporte@dracma\.club/i],
    ['What are the support hours?', /Monday through Friday/i],
    ['How long does physical card delivery take?', /45 business days/i]
  ]) {
    const faq = matchPublicFaq(text);
    assert.ok(faq, text);
    assert.match(faq.answer, expected, text);
  }
  for (const text of [
    'mi tarjeta fue rechazada',
    'mi KYC sigue pendiente y ya envié los documentos',
    'necesito ver mi saldo',
    'quiero un reembolso',
    'no me llega el código de verificación',
    'My KYC is still pending after 48 hours',
    'My card was rejected',
    'I need to check my balance'
  ]) {
    assert.equal(matchPublicFaq(text), null, text);
  }
});

test('exports bilingual canonical FAQ memory with English question variants', () => {
  const documents = faqKnowledgeDocuments();
  assert.equal(documents.length, 48);
  assert.equal(documents.reduce((total, doc) => total + doc.questions.length, 0), 182);

  for (const document of documents) {
    assert.ok(document.questions.length >= 3, document.id);
    for (const question of document.questions) {
      const faq = matchPublicFaq(question);
      assert.ok(faq, `${document.id}: ${question}`);
      assert.equal(faq.id, document.id.split(':')[1], question);
      assert.equal(faq.language, document.language, question);
    }
  }

  const englishKyc = documents.find(doc => doc.id === 'public-faq:kyc-pending:en');
  assert.ok(englishKyc.questions.includes('What happens if my KYC says pending?'));
  assert.match(englishKyc.answer, /48 hours/);
  assert.match(englishKyc.answer, /soporte@dracma\.club/);

  const details = documents.find(doc => doc.id === 'public-faq:card-details:es');
  assert.ok(details);
  assert.equal(details.video, 'https://tutorial.dracma.club/Tutorial-ver-datos-tarjeta-Dracma.mp4');
  const detailsHit = publicFaqKnowledge('¿Cómo veo el CVV de mi tarjeta?')[0];
  assert.equal(detailsHit.payload.kb_video_url, 'https://tutorial.dracma.club/Tutorial-ver-datos-tarjeta-Dracma.mp4');
  assert.equal(detailsHit.payload.kb_video_key, 'Tutorial-ver-datos-tarjeta-Dracma.mp4');

  const physical = documents.find(doc => doc.id === 'public-faq:physical-card-request:es');
  assert.ok(physical.questions.includes('¿Cómo pido la tarjeta física?'));
  assert.match(physical.answer, /55 USD/);
  assert.match(physical.answer, /45 días laborables/);
  assert.match(physical.answer, /app\.dracma\.club/);
  assert.match(physical.answer, /Tarjetas/);

  const value = documents.find(doc => doc.id === 'public-faq:physical-card-value:es');
  assert.ok(value.questions.includes('¿Vale la pena la tarjeta física de 55 USD?'));
  assert.match(value.answer, /55 USD/);
  assert.match(value.answer, /10 USD/);
  assert.match(value.answer, /45 días laborables/);
  assert.match(value.answer, /app\.dracma\.club/);

  const both = documents.find(doc => doc.id === 'public-faq:both-cards:es');
  assert.ok(both.questions.includes('¿Puedo pedir la tarjeta física si ya tengo la virtual?'));
  assert.match(both.answer, /complementarias/);
  assert.match(both.answer, /Solicita la física/);

  const abroad = documents.find(doc => doc.id === 'public-faq:international-use:es');
  assert.ok(abroad.questions.includes('¿Puedo usar la tarjeta física en el extranjero?'));
  assert.match(abroad.answer, /depende del país/);

  const missing = documents.find(doc => doc.id === 'public-faq:physical-card-not-arrived:es');
  assert.ok(missing.questions.includes('¿Qué pasa si mi tarjeta física no llega?'));
  assert.match(missing.answer, /soporte@dracma\.club/);
  assert.match(missing.answer, /45 días laborables/);

  const change = documents.find(doc => doc.id === 'public-faq:virtual-to-physical-replacement:es');
  assert.ok(change.questions.includes('¿Puedo pedir un reemplazo de mi tarjeta física?'));
  assert.match(change.answer, /sin perder la virtual/);
  assert.match(change.answer, /reemplazo/);
  assert.match(change.answer, /soporte@dracma\.club/);
});


test('attaches the card application tutorial video to card request answers', () => {
  const hits = publicFaqKnowledge('¿Cómo puedo solicitar mi tarjeta Dracma?');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].payload.kb_video_url, 'https://tutorial.dracma.club/Tutorial-solicitar-tarjeta-Dracma.mp4');
  assert.equal(hits[0].payload.kb_video_key, 'Tutorial-solicitar-tarjeta-Dracma.mp4');

  const docs = faqKnowledgeDocuments();
  assert.ok(docs.filter(doc => doc.id.startsWith('public-faq:card-activation:')).every(doc => doc.video === hits[0].payload.kb_video_url));
});
