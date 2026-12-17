import { detectLanguage, normalizeIntentText } from './productKnowledge.js';

const HELP_CENTER = 'https://ayuda.dracma.club/hc/user-guide';

const KYC_PENDING_MATCH = /\b(?:que pasa si|que ocurre si|que significa|cuanto demora|cuanto tarda|cuanto tiempo demora|cuanto tiempo tarda|que hago si|verificacion)\b.*\bkyc\b.*\b(?:pendiente|verificacion)?\b|\b(?:mi )?kyc (?:dice|aparece|sale) pendiente\b/;
const KYC_PENDING_MATCH_EN = /\b(?:what happens if|what does it mean if|what should i do if|how long does|how long does it take|when will)\b.*\bkyc\b.*\b(?:pending|in review|verification)\b|\b(?:my )?kyc (?:says|shows|appears|is|has been) pending\b/;
const KYC_GENERAL_MATCH = /\b(?:kyc|verificaci[oó]n de identidad)\b.*\b(?:documentos?|requisitos?|b[aá]sico|sin|todos los productos|visa|mastercard|tarjeta de d[eé]bito|virtual|f[ií]sica|costo|cuesta|por qu[eé]|piden|seguridad|datos)\b|\b(?:documentos? necesito|requisitos|sin kyc|todos los productos|por qu[eé] (?:me )?piden kyc|kyc b[aá]sico|tarjeta de d[eé]bito visa|tarjeta de d[eé]bito mastercard)\b/i;
const KYC_GENERAL_MATCH_EN = /\b(?:kyc|identity verification)\b.*\b(?:documents?|requirements?|basic|without|all products|visa|mastercard|debit card|virtual|physical|cost|why|ask|security|data)\b|\b(?:what documents|requirements|without kyc|all products|why.*kyc|basic kyc|debit card visa|debit card mastercard)\b|\b(?:all|every)\b.*\b(?:visa|mastercard|products?|cards?)\b.*\b(?:kyc|verification)\b/i;
const KYC_HIGH_ATM_MATCH = /\b(?:extractos? bancarios?|prueba de residencia|residencia|l[ií]mite (?:alto|elevado) de retiro|high(?:er)? atm withdrawal limit)\b|\b(?:retiros?|atm|cajeros?|l[ií]mite (?:alto |elevado )?de retiro)\b.*\b(?:kyc|verificaci[oó]n|extractos?|residencia|alto|elevado)\b|\b(?:kyc|verificaci[oó]n)\b.*\b(?:retiros?|atm|extractos?|residencia)\b/i;
const KYC_HIGH_ATM_MATCH_EN = /\b(?:bank statements?|proof of residence|residence|high(?:er)? atm withdrawal limit)\b|\b(?:withdrawals?|atm|cash withdrawals?|withdrawal limit)\b.*\b(?:kyc|verification|bank statements?|residence|high|higher|increase)\b|\b(?:kyc|verification)\b.*\b(?:withdrawals?|atm|bank statements?|residence)\b/i;
const KYC_PERSONAL_MATCH = /\b(?:mi (?:kyc|cuenta|caso)|my (?:kyc|account|case)|sigue pendiente|still pending|ya envi[eé]|already sent|rechazad[oa]?|rejected)\b/i;
const CARD_DETAILS_MATCH = /\b(?:ver|veo|revisar|reviso|consultar|consulto|mostrar|muestro|obtener|obtengo|sacar|saco|mirar|miro|encontrar|encuentro|desbloquear|desbloqueo|autorizar|autorizo|revelar|revelo|copiar|copio)\b.*\b(?:datos|n[uú]mero|cvv|reverso|vencimiento|detalles|codigo de seguridad)\b|\b(?:datos|n[uú]mero|cvv|reverso|vencimiento|detalles|codigo de seguridad)\b.*\b(?:tarjeta|ver|mostrar|desbloquear|autorizar|donde|como)\b|\b(?:no (?:me )?(?:aparece|veo|encuentro|sale|salen)|se (?:ocultan|ocultaron)|desapareci\w*)\b.*\b(?:cvv|datos|n[uú]mero|tarjeta|reverso|vencimiento|codigo de seguridad)\b|\b(?:cvv|datos|n[uú]mero|tarjeta|reverso|vencimiento|codigo de seguridad)\b.*\b(?:no (?:me )?(?:aparece|veo|encuentro|sale|salen)|se (?:ocultan|ocultaron)|desapareci\w*)\b|\b(?:huella|rostro|pin|biometr[ií]a)\b.*\b(?:datos|tarjeta|cvv|n[uú]mero)\b|\b(?:datos|tarjeta|cvv|n[uú]mero)\b.*\b(?:huella|rostro|pin|biometr[ií]a)\b|\b(?:como|usar|uso|datos|n[uú]mero|cvv)\b.*\b(?:apple pay|google pay)\b|\b(?:apple pay|google pay)\b.*\b(?:como|usar|uso|datos|n[uú]mero|cvv)\b|\b(?:15|quince) segundos\b.*\b(?:datos|n[uú]mero|cvv|tarjeta)\b|\b(?:datos|n[uú]mero|cvv|tarjeta)\b.*\b(?:15|quince) segundos\b/i;
const CARD_DETAILS_MATCH_EN = /\b(?:view|see|check|show|find|unlock|reveal|display|get|copy)\b.*\b(?:details|number|card number|cvv|reverse|expiry|expiration|back|security code)\b|\b(?:details|number|card number|cvv|reverse|expiry|expiration|security code)\b.*\b(?:card|view|show|unlock|reveal|where|how)\b|\b(?:not (?:showing|visible|found)|hidden|disappear\w*)\b.*\b(?:cvv|details|number|card|reverse|expiry|expiration|security code)\b|\b(?:cvv|details|number|card|reverse|expiry|expiration|security code)\b.*\b(?:not (?:showing|visible|found)|hidden|disappear\w*)\b|\b(?:fingerprint|face|pin|biometrics)\b.*\b(?:details|card|cvv|number)\b|\b(?:details|card|cvv|number)\b.*\b(?:fingerprint|face|pin|biometrics)\b|\b(?:how|use|using|details|number|cvv)\b.*\b(?:apple pay|google pay)\b|\b(?:apple pay|google pay)\b.*\b(?:how|use|using|details|number|cvv)\b|\b(?:15|fifteen) seconds\b.*\b(?:details|number|cvv|card)\b|\b(?:details|number|cvv|card)\b.*\b(?:15|fifteen) seconds\b/i;
const WALLET_INTERNAL_MATCH = /\b(?:billetera interna|alchemy pay|efecty|bancolombia|bnb smart chain|usdt|conectar (?:mi )?billetera|pago en efectivo|referencia de pago)\b.*\b(?:que es|es|por que|como|donde|usar|recargar|conectar|pagar|efectivo|red|tarda|demora|llega|referencia|identidad|alchemy|billetera|bnb|usdt)\b|\b(?:que es|es|por que|como|donde|usar|recargar|conectar|pagar|efectivo|red|tarda|demora|llega|referencia|identidad|alchemy|billetera)\b.*\b(?:billetera interna|alchemy pay|efecty|bancolombia|bnb smart chain|usdt|pago en efectivo|referencia de pago)\b/i;
const WALLET_INTERNAL_MATCH_EN = /\b(?:internal wallet|alchemy pay|efecty|bancolombia|bnb smart chain|usdt|cash payment|payment reference)\b.*\b(?:what is|is|why|how|where|use|recharge|connect|pay|cash|network|long|arrive|reference|identity|alchemy|wallet|bnb|usdt)\b|\b(?:what is|is|why|how|where|use|recharge|connect|pay|cash|network|long|arrive|reference|identity|alchemy|wallet)\b.*\b(?:internal wallet|alchemy pay|efecty|bancolombia|bnb smart chain|usdt|cash payment|payment reference)\b/i;
const VIRTUAL_ACTIVATION_MATCH = /\b(?:solicitudes por activar|verificar identidad|verificacion de identidad|identidad pendiente|pago confirmado|reenviar verificacion|pasaporte|cedula|selfie|ya pague|pagar otra vez|volver a pagar|datos personales|verificacion fallo|cuanto tarda la verificacion)\b|\b(?:activar|activo)\b.*\b(?:identidad|pago|verificacion)\b|\b(?:identidad|pago|verificacion)\b.*\b(?:activar|activo|virtual|tarjeta)\b|\b(?:tarjetas? virtuales?)\b.*\b(?:pago|pague|pagar|identidad|verificar|verificacion|selfie|documento|pasaporte|cedula|solicitudes por activar)\b|\b(?:pago|pague|pagar|identidad|verificar|verificacion|selfie|documento|pasaporte|cedula|solicitudes por activar)\b.*\b(?:tarjetas? virtuales?)\b|\bdocumentos?\b.*\b(?:verificar|identidad|verificacion)\b/i;
const VIRTUAL_ACTIVATION_MATCH_EN = /\b(?:pending activation|verify identity|identity verification|identity pending|payment confirmed|resubmit verification|passport|national id|selfie|already paid|pay again|personal data|verification failed|how long does verification take)\b|\b(?:activate|activation)\b.*\b(?:identity|payment|paid|pay|paying|verification)\b|\b(?:identity|payment|verification)\b.*\b(?:activate|activation|virtual|card)\b|\b(?:virtual cards?)\b.*\b(?:payment|paid|pay|paying|identity|verify|verification|selfie|document|passport|national id|pending activation)\b|\b(?:payment|paid|pay|paying|identity|verify|verification|selfie|document|passport|national id|pending activation)\b.*\b(?:virtual cards?)\b|\bdocuments?\b.*\b(?:verify|identity|verification)\b/i;
const DELIVERY_ISSUE_MATCH = /\b(?:no llega|no llego|no ha llegado|no recibi|no he recibido|pasaron|reporto|reportar|reclamo)\b/;
const DELIVERY_ISSUE_MATCH_EN = /\b(?:not arrive|did not arrive|has not arrived|not received|have not received|report|missing)\b/;

const FAQ_TEXT = {
  'otp-code': {
    titleEs: 'No llega el código OTP',
    titleEn: 'OTP code not arriving',
    questionsEs: [
      '¿Qué hago si no llega mi código OTP?',
      'No recibo el OTP de Dracma',
      '¿Por qué no recibo el OTP de Dracma?'
    ],
    questionsEn: [
      'What should I do if my OTP code does not arrive?',
      'I am not receiving the OTP code',
      'Why is the Dracma OTP not arriving?'
    ]
  },
  'login-access': {
    titleEs: 'No puedo entrar o recuperar mi cuenta',
    titleEn: 'Cannot log in or recover my account',
    questionsEs: [
      '¿Cómo recupero el acceso a mi cuenta?',
      'Olvidé mi contraseña de Dracma',
      '¿Por qué mi login no funciona?'
    ],
    questionsEn: [
      'How do I recover access to my account?',
      'I forgot my Dracma password',
      'Why is my login not working?'
    ]
  },
  'virtual-to-physical-replacement': {
    titleEs: 'Cambiar de virtual a física o pedir reemplazo',
    titleEn: 'Switch to physical or request a replacement',
    questionsEs: [
      '¿Puedo cambiar de la tarjeta virtual a la física?',
      '¿Puedo pedir un reemplazo de mi tarjeta física?',
      '¿Qué hago si mi tarjeta física se perdió o llegó dañada?'
    ],
    questionsEn: [
      'Can I switch from the virtual card to the physical card?',
      'Can I request a replacement physical card?',
      'What should I do if my physical card is lost or damaged?'
    ]
  },
  'both-cards': {
    titleEs: 'Tarjeta virtual y física al mismo tiempo',
    titleEn: 'Virtual and physical card together',
    questionsEs: [
      '¿Puedo tener la tarjeta virtual y la física al mismo tiempo?',
      '¿Puedo pedir la tarjeta física si ya tengo la virtual?',
      '¿Las dos tarjetas Dracma se complementan?'
    ],
    questionsEn: [
      'Can I have the virtual and physical card at the same time?',
      'Can I request the physical card if I already have the virtual one?',
      'Do the two Dracma cards complement each other?'
    ]
  },
  'international-use': {
    titleEs: 'Uso de la tarjeta en el extranjero',
    titleEn: 'Using the card abroad',
    questionsEs: [
      '¿Puedo usar la tarjeta física en el extranjero?',
      '¿La tarjeta Dracma sirve para compras internacionales?',
      '¿Puedo pagar en el exterior con mi tarjeta física?'
    ],
    questionsEn: [
      'Can I use the physical card abroad?',
      'Does the Dracma card work for international purchases?',
      'Can I pay overseas with my physical card?'
    ]
  },
  'physical-card-not-arrived': {
    titleEs: 'Tarjeta física no recibida',
    titleEn: 'Physical card not received',
    questionsEs: [
      '¿Qué pasa si mi tarjeta física no llega?',
      '¿Cómo reporto una tarjeta física que no llegó?',
      '¿Qué hago si pasaron los 45 días y no recibí la tarjeta?'
    ],
    questionsEn: [
      'What happens if my physical card does not arrive?',
      'How do I report a physical card that did not arrive?',
      'What should I do if 45 business days passed and I have not received the card?'
    ]
  },
  'physical-card-value': {
    titleEs: '¿Vale la pena la tarjeta física?',
    titleEn: 'Is the physical card worth it?',
    questionsEs: [
      '¿Vale la pena la tarjeta física de 55 USD?',
      '¿Por qué cuesta 55 USD la tarjeta física?',
      '¿La tarjeta física justifica su precio?'
    ],
    questionsEn: [
      'Is the 55 USD physical card worth it?',
      'Why does the physical card cost 55 USD?',
      'Does the physical card justify its price?'
    ]
  },
  'card-overview': {
    titleEs: 'Tarjetas Dracma: opciones y precios',
    titleEn: 'Dracma cards: options and pricing',
    questionsEs: [
      '¿Cuánto cuestan las tarjetas Dracma?',
      '¿Cuál es el precio de la tarjeta virtual y de la física?',
      'Quiero saber cuánto vale emitir una tarjeta Dracma.'
    ],
    questionsEn: [
      'How much do Dracma cards cost?',
      'What are the virtual and physical card prices?',
      'How much does it cost to issue a Dracma card?'
    ]
  },
  'card-activation': {
    titleEs: 'Cómo activar o emitir una tarjeta',
    titleEn: 'How to activate or issue a card',
    questionsEs: [
      '¿Cómo activo o emito una tarjeta Dracma?',
      '¿Dónde puedo solicitar una tarjeta?',
      'Quiero obtener una tarjeta Dracma.'
    ],
    questionsEn: [
      'How do I activate or issue a Dracma card?',
      'Where can I request a Dracma card?',
      'How can I get a Dracma card?'
    ]
  },
  'card-details': {
    titleEs: 'Cómo ver los datos y el CVV de la tarjeta',
    titleEn: 'How to view card details and CVV',
    questionsEs: [
      '¿Cómo veo el número de mi tarjeta?',
      '¿Dónde veo el CVV de mi tarjeta?',
      'No me aparece el CVV',
      '¿Cómo veo los datos de mi tarjeta?',
      '¿Cómo desbloqueo los datos de mi tarjeta?',
      '¿Cómo uso mi tarjeta en Apple Pay o Google Pay?',
      '¿Por qué se ocultan los datos a los 15 segundos?',
      '¿Cómo veo el reverso de mi tarjeta?',
      '¿Cómo veo la fecha de vencimiento de mi tarjeta?',
      '¿Cómo veo el código de seguridad de mi tarjeta?',
      '¿Por qué me pide huella para ver los datos?'
    ],
    questionsEn: [
      'How do I see my card number?',
      'Where can I see my card CVV?',
      'The CVV is not showing',
      'How do I view my card details?',
      'How do I unlock my card details?',
      'How do I use my card with Apple Pay or Google Pay?',
      'Why do the details hide after 15 seconds?',
      'How do I see the back of my card?',
      'How do I see my card expiry date?',
      'How do I see my card security code?',
      'Why does it ask for my fingerprint to view the details?'
    ]
  },
  'physical-card-request': {
    titleEs: 'Cómo pedir la tarjeta física',
    titleEn: 'How to request the physical card',
    questionsEs: [
      '¿Cómo pido la tarjeta física?',
      '¿Dónde solicito la tarjeta física Dracma?',
      '¿Qué necesito para pedir la tarjeta física?'
    ],
    questionsEn: [
      'How do I request the physical card?',
      'Where can I order the Dracma physical card?',
      'What do I need to get the physical card?'
    ]
  },
  'card-benefits': {
    titleEs: 'Beneficios y uso de las tarjetas',
    titleEn: 'Card benefits and usage',
    questionsEs: [
      '¿Qué beneficios tienen las tarjetas Dracma?',
      '¿Cuál es la diferencia entre la tarjeta virtual y la física?',
      '¿Para qué sirve cada tarjeta Dracma?',
      '¿Por qué elegir la tarjeta Dracma?',
      '¿Qué gano con la tarjeta Dracma?'
    ],
    questionsEn: [
      'What are the benefits of Dracma cards?',
      'What is the difference between the virtual and physical cards?',
      'What can I use each Dracma card for?',
      'Why choose the Dracma card?',
      'What do I gain with the Dracma card?'
    ]
  },
  'wallet-overview': {
    titleEs: 'Qué es la billetera Dracma',
    titleEn: 'What is the Dracma wallet?',
    questionsEs: [
      '¿Qué es la billetera Dracma?',
      '¿Cómo funciona la wallet Dracma?',
      '¿Para qué sirve la billetera Dracma?'
    ],
    questionsEn: [
      'What is the Dracma wallet?',
      'How does the Dracma wallet work?',
      'What is the Dracma wallet used for?'
    ]
  },
  'wallet-recharge': {
    titleEs: 'Recarga de la billetera',
    titleEn: 'How to top up the wallet',
    questionsEs: [
      '¿Cómo recargo mi billetera Dracma?',
      '¿Qué métodos puedo usar para cargar saldo?',
      '¿Cómo deposito dinero en la wallet?'
    ],
    questionsEn: [
      'How do I add funds to my Dracma wallet?',
      'Which methods can I use to top up my wallet?',
      'How do I deposit money into the Dracma wallet?'
    ]
  },
  'wallet-internal': {
    titleEs: 'Billetera interna y recarga en efectivo',
    titleEn: 'Internal wallet and cash top-up',
    questionsEs: [
      '¿Qué es la billetera interna Dracma?',
      '¿Cómo conecto mi billetera interna?',
      '¿Cómo recargo mi billetera interna?',
      '¿Cómo recargo en efectivo con Efecty o Bancolombia?',
      '¿Qué red usa la billetera interna?',
      '¿Cómo recibo USDT en mi billetera interna?',
      '¿Dónde veo mis saldos de DRACMA, USDT y BNB?',
      '¿Qué es Alchemy Pay y cómo genero mi referencia?',
      '¿Por qué me pide validar identidad en Alchemy Pay?',
      '¿Cuánto tarda en llegar la recarga a la billetera interna?'
    ],
    questionsEn: [
      'What is the Dracma internal wallet?',
      'How do I connect my internal wallet?',
      'How do I top up my internal wallet?',
      'How do I top up with cash using Efecty or Bancolombia?',
      'Which network does the internal wallet use?',
      'How do I receive USDT in my internal wallet?',
      'Where can I see my DRACMA, USDT and BNB balances?',
      'What is Alchemy Pay and how do I generate my payment reference?',
      'Why does Alchemy Pay ask me to verify my identity?',
      'How long does the internal wallet top-up take to arrive?'
    ]
  },
  'virtual-activation': {
    titleEs: 'Activar tarjetas virtuales y verificar identidad',
    titleEn: 'Activate virtual cards and verify identity',
    questionsEs: [
      '¿Cómo activo mis tarjetas virtuales después de pagar?',
      'Ya pagué, ¿tengo que pagar otra vez?',
      '¿Dónde verifico mi identidad para activar la tarjeta virtual?',
      '¿Qué documentos necesito para verificar mi identidad?',
      '¿Cómo debo tomar la selfie con el documento?',
      '¿Qué datos personales me piden?',
      '¿Cuánto tarda la verificación?',
      '¿Qué hago si la verificación falló?',
      '¿Dónde activo mi tarjeta cuando aprueben la identidad?',
      '¿Por qué me piden identidad si ya pagué?'
    ],
    questionsEn: [
      'How do I activate my virtual cards after paying?',
      'I already paid; do I have to pay again?',
      'Where do I verify my identity to activate the virtual card?',
      'What documents do I need to verify my identity?',
      'How should I take the selfie with my document?',
      'What personal data do you ask for?',
      'How long does verification take?',
      'What should I do if verification failed?',
      'Where do I activate my card after identity approval?',
      'Why do you ask for identity if I already paid?'
    ]
  },
  gasless: {
    titleEs: 'Transferencias sin gas',
    titleEn: 'Gasless transfers',
    questionsEs: [
      '¿Cómo funcionan las transferencias sin gas?',
      '¿Dracma cubre las comisiones de red?',
      '¿Necesito BNB para transferir USDT o USDC?'
    ],
    questionsEn: [
      'How do gasless transfers work?',
      'Does Dracma cover network fees?',
      'Do I need BNB to transfer USDT or USDC?'
    ]
  },
  'card-limits': {
    titleEs: 'Límites y recargos',
    titleEn: 'Card limits and fees',
    questionsEs: [
      '¿Cuáles son los límites y recargos de las tarjetas?',
      '¿Puedo retirar en cajeros con la tarjeta?',
      '¿La tarjeta funciona con Apple Pay o Google Pay?'
    ],
    questionsEn: [
      'What are the card limits and fees?',
      'Can I withdraw cash from an ATM with the card?',
      'Does the card work with Apple Pay or Google Pay?'
    ]
  },
  'card-countries': {
    titleEs: 'Disponibilidad por país',
    titleEn: 'Card availability by country',
    questionsEs: [
      '¿En qué países están disponibles las tarjetas?',
      '¿Dracma está disponible en Colombia?',
      '¿Puedo solicitar una tarjeta desde Venezuela o Estados Unidos?'
    ],
    questionsEn: [
      'In which countries are the cards available?',
      'Is Dracma available in Colombia?',
      'Can I request a card from Venezuela or the United States?'
    ]
  },
  'kyc-pending': {
    titleEs: 'KYC pendiente: tiempo de validación',
    titleEn: 'Pending KYC: validation time',
    questionsEs: [
      '¿Qué pasa si mi KYC dice pendiente?',
      '¿Cuánto demora la verificación KYC?',
      '¿Qué hago si pasaron 48 horas con el KYC pendiente?'
    ],
    questionsEn: [
      'What happens if my KYC says pending?',
      'How long does KYC verification take?',
      'What should I do if my KYC has been pending for 48 hours?'
    ]
  },
  'kyc-basic': {
    titleEs: 'KYC básico para tarjetas Visa y Mastercard',
    titleEn: 'Basic KYC for Visa and Mastercard cards',
    questionsEs: [
      '¿Qué KYC necesito para una tarjeta de débito Visa o Mastercard?',
      '¿Todos los productos Visa y Mastercard piden KYC?',
      '¿Puedo obtener una tarjeta de débito sin KYC?',
      '¿Qué documentos necesito para el KYC básico?'
    ],
    questionsEn: [
      'What KYC do I need for a Visa or Mastercard debit card?',
      'Do all Visa and Mastercard products require KYC?',
      'Can I get a debit card without KYC?',
      'What documents do I need for basic KYC?'
    ]
  },
  'kyc-high-atm': {
    titleEs: 'KYC para retiros altos en ATM',
    titleEn: 'KYC for high ATM withdrawals',
    questionsEs: [
      '¿Para qué tarjetas piden extractos bancarios o prueba de residencia?',
      '¿Por qué me piden extractos bancarios para una tarjeta?',
      '¿Qué sirve como prueba de residencia?',
      '¿Puedo pedir un límite alto de retiro en ATM?'
    ],
    questionsEn: [
      'Which cards require bank statements or proof of residence?',
      'Why do you ask for bank statements for a card?',
      'What counts as proof of residence?',
      'Can I request a higher ATM withdrawal limit?'
    ]
  },
  'support-contact': {
    titleEs: 'Contacto y soporte',
    titleEn: 'Support and contact',
    questionsEs: [
      '¿Cómo puedo contactar a soporte?',
      '¿Cómo abro un ticket de soporte?',
      '¿A qué correo puedo escribir para recibir ayuda?'
    ],
    questionsEn: [
      'How can I contact Dracma support?',
      'How do I open a support ticket?',
      'Which email address should I use for help?'
    ]
  },
  'support-hours': {
    titleEs: 'Horario de atención',
    titleEn: 'Support hours',
    questionsEs: [
      '¿Cuál es el horario de atención?',
      '¿Qué días atiende soporte?',
      '¿Cuándo hay una persona disponible para ayudarme?'
    ],
    questionsEn: [
      'What are the support hours?',
      'Which days is customer support available?',
      'When can I speak with a support agent?'
    ]
  },
  delivery: {
    titleEs: 'Entrega de la tarjeta física',
    titleEn: 'Physical card delivery',
    questionsEs: [
      '¿Cuánto demora la entrega de la tarjeta física?',
      '¿Cuándo llega la tarjeta a mi dirección?',
      '¿Cuál es el plazo de envío de la tarjeta?'
    ],
    questionsEn: [
      'How long does physical card delivery take?',
      'When will the physical card arrive?',
      'What is the shipping time for the physical card?'
    ]
  }
};

const FAQS = [
  {
    id: 'otp-code',
    title: 'No llega el código OTP',
    match: /\b(?:otp|codigo|token|cvv)\b.*\b(?:no llega|no recibo|no funciona|problema|error|reenviar|reenvio|tarda|demora)\b|\b(?:no llega|no recibo|no funciona|problema|error|reenviar|reenvio)\b.*\b(?:otp|codigo|token|cvv)\b/,
    matchEn: /\b(?:otp|code|token|cvv)\b.*\b(?:not arrive|not arriving|not receiving|not received|not working|problem|error|resend|delay)\b|\b(?:not arrive|not arriving|not receiving|not received|not working|problem|error|resend)\b.*\b(?:otp|code|token|cvv)\b/,
    answer: 'Si no llega tu código OTP, revisa que el teléfono o correo registrado sea el correcto, espera unos minutos y revisa spam. Si la plataforma ofrece reenviar, usa esa opción una vez. No compartas el código con nadie: el equipo de Dracma nunca te lo pedirá. Si después de varios intentos sigue sin llegar, abre un ticket urgente con tu correo o teléfono, la hora del intento y el mensaje de error. Guía completa: [No llega mi código de verificación](https://ayuda.dracma.club/hc/user-guide/articles/no-llega-codigo-de-verificacion).',
    answerEn: 'If your OTP code does not arrive, check that the registered phone or email is correct, wait a few minutes and check spam. If the platform offers a resend option, use it once. Never share the code with anyone: the Dracma team will never ask for it. If it still does not arrive after several attempts, open an urgent ticket with your email or phone, the time of the attempt and the error message. Full guide: [Verification code not arriving](https://ayuda.dracma.club/hc/user-guide/articles/no-llega-codigo-de-verificacion).',
    followup: '**Abre tu ticket urgente aquí:** [Centro de ayuda](https://ayuda.dracma.club/hc/user-guide/articles/crear-un-ticket) o escribe a soporte@dracma.club.',
    followupEn: '**Open your urgent ticket here:** [Help Center](https://ayuda.dracma.club/hc/user-guide/articles/crear-un-ticket) or email soporte@dracma.club.'
  },
  {
    id: 'login-access',
    title: 'No puedo entrar o recuperar mi cuenta',
    match: /\b(?:login|entrar|acceso|contrasena|password|sesion|cuenta)\b.*\b(?:no funciona|problema|error|olvide|recuper\w*|bloquead|no me deja|falla)\b|\b(?:no funciona|problema|error|olvide|recuper\w*|bloquead|no me deja|falla)\b.*\b(?:login|entrar|acceso|contrasena|password|sesion|cuenta)\b/,
    matchEn: /\b(?:login|log in|sign in|access|password|session|account)\b.*\b(?:not working|problem|error|forgot|recover\w*|blocked|fails|failing)\b|\b(?:not working|problem|error|forgot|recover\w*|blocked|fails|failing)\b.*\b(?:login|log in|sign in|access|password|session|account)\b/,
    answer: 'Si no puedes entrar, verifica que el correo o teléfono sea el correcto, usa la opción de recuperar contraseña si está disponible y prueba otro navegador o red. No compartas contraseñas ni códigos: el equipo de Dracma nunca te los pedirá. Si el login sigue fallando, abre un ticket urgente con tu correo o teléfono, la hora del intento y el mensaje de error; revisaremos tu acceso y te diremos el siguiente paso. Guía: [Contactar soporte](https://ayuda.dracma.club/hc/user-guide/articles/contactar-soporte-dracma).',
    answerEn: 'If you cannot log in, check that your email or phone is correct, use the password recovery option if available, and try another browser or network. Never share passwords or codes: the Dracma team will never ask for them. If login keeps failing, open an urgent ticket with your email or phone, the time of the attempt and the error message; we will review your access and tell you the next step. Guide: [Contact support](https://ayuda.dracma.club/hc/user-guide/articles/contactar-soporte-dracma).',
    followup: '**Abre tu ticket urgente aquí:** [Centro de ayuda](https://ayuda.dracma.club/hc/user-guide/articles/crear-un-ticket) o escribe a soporte@dracma.club.',
    followupEn: '**Open your urgent ticket here:** [Help Center](https://ayuda.dracma.club/hc/user-guide/articles/crear-un-ticket) or email soporte@dracma.club.'
  },
  {
    id: 'virtual-to-physical-replacement',
    title: 'Cambiar de virtual a física o pedir reemplazo',
    match: /(?!(?:.*\b(?:ya tengo|si tengo|tengo la virtual)\b))(?:\b(?:cambiar|pasar|reemplaz\w*|reponer|reposici\w*|perdi\w*|perdid\w*|robar|robad\w*|dañad\w*|danad\w*|defectuos\w*)\b.*\b(?:tarjeta|card)\b|\b(?:tarjeta|card)\b.*\b(?:cambiar|pasar|reemplaz\w*|reponer|reposici\w*|perdi\w*|perdid\w*|robar|robad\w*|dañad\w*|danad\w*|defectuos\w*)\b|\b(?:virtual)\b.*\b(?:fisica)\b.*\b(?:cambiar|pasar|pedir|solicitar|reemplaz\w*)\b)/,
    matchEn: /(?!(?:.*\b(?:already have|have the virtual|have virtual)\b))(?:\b(?:switch|change|replacement|replace|lost|stolen|damaged|defective)\b.*\b(?:card)\b|\b(?:card)\b.*\b(?:switch|change|replacement|replace|lost|stolen|damaged|defective)\b|\bvirtual\b.*\bphysical\b.*\b(?:switch|change|request|order|replacement)\b)/,
    answer: 'Depende de lo que necesites. Para sumar la física sin perder la virtual: solicítala en app.dracma.club → Tarjetas → Solicitar tarjetas, paga 55 USD y recíbela en 45 días laborables desde el despacho; la virtual sigue activa para compras online. Para un reemplazo porque la física se perdió, fue robada o llegó dañada: abre un ticket o escribe a soporte@dracma.club con tu número de solicitud y una descripción; el equipo revisa si aplica, el costo y el tiempo. Por seguridad, bloquea la tarjeta desde la plataforma si tienes esa opción y no compartas el número completo ni códigos.',
    answerEn: 'It depends on what you need. To add the physical card without losing the virtual one: request it at app.dracma.club → Cards → Request cards, pay 55 USD and receive it in 45 business days from dispatch; the virtual card stays active for online purchases. For a replacement because the physical card was lost, stolen or arrived damaged: open a ticket or email soporte@dracma.club with your request number and a description; the team will review whether it applies, the cost and the timing. For safety, block the card from the platform if that option is available and never share the full number or codes.',
    followup: '**Solicita la física o abre tu ticket aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas → Solicitar tarjetas · [Centro de ayuda](https://ayuda.dracma.club/hc/user-guide/articles/crear-un-ticket).',
    followupEn: '**Request the physical card or open your ticket here:** [app.dracma.club](https://app.dracma.club) → Cards → Request cards · [Help Center](https://ayuda.dracma.club/hc/user-guide/articles/crear-un-ticket).'
  },
  {
    id: 'both-cards',
    title: 'Tarjeta virtual y física al mismo tiempo',
    match: /(?:(?=.*\b(?:virtual)\b)(?=.*\b(?:fisica|physical)\b)(?=.*\b(?:tener|pedir|solicitar|puedo|complementan|ambas|dos|tengo|mismo|juntas|tambien)\b))|\b(?:dos|ambas) tarjetas?\b/,
    matchEn: /(?:(?=.*\bvirtual\b)(?=.*\bphysical\b)(?=.*\b(?:have|request|get|both|same time|complement|two)\b))|\b(?:both|two)\b.*\bcards?\b/,
    answer: 'Sí. La virtual y la física son complementarias: la virtual te permite comprar online y empezar hoy; la física te da presencia, retiros en cajeros compatibles y también pagos online. Puedes solicitar la física aunque ya tengas la virtual; cada una cubre un momento distinto. Si quieres una sola tarjeta para todo, la física es la recomendación. La entrega física es de 45 días laborables desde el despacho.',
    answerEn: 'Yes. The virtual and physical cards complement each other: the virtual card lets you buy online and start today; the physical card gives you presence, eligible ATM withdrawals and online payments too. You can request the physical card even if you already have the virtual one; each covers a different moment. If you want one card for everything, the physical card is the recommendation. Physical delivery takes 45 business days from dispatch.',
    followup: '**Solicita la física aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas → Solicitar tarjetas. Te guío paso a paso para sumarla a tu cuenta.',
    followupEn: '**Request the physical card here:** [app.dracma.club](https://app.dracma.club) → Cards → Request cards. I can guide you step by step to add it to your account.'
  },
  {
    id: 'international-use',
    title: 'Uso de la tarjeta en el extranjero',
    match: /\b(?:extranjero|exterior|internacional(?:es)?|fuera del pais|viaje|viajar|otro pais)\b.*\b(?:tarjeta|card)\b|\b(?:tarjeta|card)\b.*\b(?:extranjero|exterior|internacional(?:es)?|fuera del pais|viaje|viajar|otro pais)\b/,
    matchEn: /\b(?:abroad|international|overseas|foreign|travel)\b.*\b(?:card)\b|\b(?:card)\b.*\b(?:abroad|international|overseas|foreign|travel)\b/,
    answer: 'La tarjeta física Dracma está pensada para compras presenciales y retiros en cajeros compatibles; el uso internacional depende del país, del comercio y de las condiciones de la red. Antes de viajar, revisa en la plataforma la disponibilidad por país y las condiciones de uso internacional. Si tu destino no aparece o tienes una duda concreta, soporte puede confirmarlo contigo. Lleva siempre una alternativa de pago y no compartas datos completos de la tarjeta. Si quieres una tarjeta para viajar y usar en todo, la física es la opción más completa; la virtual cubre compras online.',
    answerEn: 'The Dracma physical card is designed for in-person purchases and eligible ATM withdrawals; international use depends on the country, the merchant and the card network terms. Before traveling, review the country availability and international-use terms in the platform. If your destination is not listed or you have a specific doubt, support can confirm it with you. Always carry a backup payment method and never share full card details. If you want one card for travel and everyday use, the physical card is the complete option; the virtual card covers online purchases.',
    followup: '**Revisa disponibilidad y solicita aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas → Solicitar tarjetas.',
    followupEn: '**Review availability and request here:** [app.dracma.club](https://app.dracma.club) → Cards → Request cards.'
  },
  {
    id: 'physical-card-not-arrived',
    title: 'Tarjeta física no recibida',
    match: /\b(?:no llega|no llego|no ha llegado|no recibi|no he recibido|pasaron|reporto|reportar|reclamo)\b.*\b(?:tarjeta|card)\b|\b(?:tarjeta|card)\b.*\b(?:no llega|no llego|no ha llegado|no recibi|no he recibido|pasaron|reporto|reportar|reclamo)\b/,
    matchEn: /\b(?:not arrive|did not arrive|has not arrived|not received|have not received|report|missing)\b.*\b(?:card)\b|\b(?:card)\b.*\b(?:not arrive|did not arrive|has not arrived|not received|have not received|report|missing)\b/,
    answer: 'Si ya pasaron 45 días laborables desde el despacho y no recibiste tu tarjeta física, escríbenos a **soporte@dracma.club** o abre un ticket con el número de solicitud y la dirección de entrega. Revisaremos el estado del envío contigo y te diremos el siguiente paso. No compartas datos completos de la tarjeta, códigos ni contraseñas. Si aún no han pasado los 45 días laborables, es normal que el envío siga en proceso.',
    answerEn: 'If 45 business days have passed since dispatch and you have not received your physical card, email **soporte@dracma.club** or open a ticket with your request number and delivery address. We will review the shipment with you and tell you the next step. Never share full card details, codes or passwords. If 45 business days have not passed yet, it is normal for the shipment to still be in progress.',
    followup: '**Abre tu ticket aquí:** [Centro de ayuda](https://ayuda.dracma.club/hc/user-guide/articles/crear-un-ticket) o escribe a soporte@dracma.club.',
    followupEn: '**Open your ticket here:** [Help Center](https://ayuda.dracma.club/hc/user-guide/articles/crear-un-ticket) or email soporte@dracma.club.'
  },
  {
    id: 'physical-card-value',
    title: '¿Vale la pena la tarjeta física?',
    match: /\b(?:vale la pena|merece la pena|justifica|por que cuesta|por que vale|conviene pagar)\b.*\b(?:tarjeta|card)\b.*\b(?:55|fisica|physical)\b|\b(?:tarjeta|card)\b.*\b(?:fisica|physical)\b.*\b(?:55|justifica|vale la pena|merece la pena)\b/,
    matchEn: /\b(?:worth it|justify|justifies|why does.*cost|why pay)\b.*\b(?:55|physical|card)\b|\b(?:55|physical|card)\b.*\b(?:worth it|justify|justifies|why does.*cost|why pay)\b/,
    answer: 'Si tu tarjeta va a usarse en compras presenciales, retiros en cajeros compatibles o quieres una sola tarjeta para todo, la **tarjeta física de 55 USD** concentra ese valor: presencia, efectivo y también pagos online. La **virtual de 10 USD** es la opción más rápida si solo compras en línea o necesitas empezar hoy. No se trata de pagar más por pagar: se trata de elegir la tarjeta que cubre tu forma real de usar el dinero. La entrega física es de 45 días laborables desde el despacho. Si tu uso incluye presencial y cajeros, la física es la recomendación.',
    answerEn: 'If you will use the card for in-person purchases, eligible ATM withdrawals, or want one card for everything, the **55 USD physical card** concentrates that value: presence, cash access and online payments too. The **10 USD virtual card** is the fastest option if you only buy online or need to start today. It is not about paying more for its own sake: it is about choosing the card that covers how you actually use money. Physical delivery takes 45 business days from dispatch. If your use includes in-person and ATMs, the physical card is the recommendation.',
    followup: '**Solicita la física aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas → Solicitar tarjetas. Te guío paso a paso para dejar tu solicitud lista.',
    followupEn: '**Request the physical card here:** [app.dracma.club](https://app.dracma.club) → Cards → Request cards. I can guide you step by step to leave your application ready.'
  },
  {
    id: 'card-overview',
    title: 'Tarjetas Dracma: opciones y precios',
    match: /(?!(?:.*\b(?:demora|tarda|entrega|envio|plazo)\b.*\b(?:tarjeta|tarjetas|card|cards)\b|.*\b(?:tarjeta|tarjetas|card|cards)\b.*\b(?:demora|tarda|entrega|envio|plazo)\b)).*\b(?:tarjeta|tarjetas|card|cards|virtual o fisica|diferencia entre|beneficios? de la tarjeta)\b.*\b(?:cuanto|precio|vale|sale|cobra|cost[oe]|price)\b|\b(?:cuanto|precio|vale|sale|cobra|cost[oe]|price)\b.*\b(?:tarjeta|tarjetas|card|cards)\b/,
    matchEn: /\b(?:card|cards|virtual card|physical card)\b.*\b(?:price|prices|pricing|cost|costs|how much)\b|\b(?:price|prices|pricing|cost|costs|how much)\b.*\b(?:card|cards|virtual card|physical card)\b/,
    answer: 'La **tarjeta física Dracma cuesta 55 USD** y es la opción más completa: te permite comprar en establecimientos, retirar en cajeros compatibles y también pagar online. La **tarjeta virtual cuesta 10 USD** y es la forma más rápida de empezar a comprar en línea. La entrega física es de 45 días laborables desde el despacho. Si quieres una tarjeta para usarla en todo, la física es mi recomendación; si necesitas empezar hoy, la virtual te cubre lo digital.',
    answerEn: 'The **Dracma physical card costs 55 USD** and is the complete option: in-person purchases, eligible ATM withdrawals and online payments. The **virtual card costs 10 USD** and is the fastest way to start buying online. Physical delivery takes 45 business days from dispatch. If you want one card for everything, the physical card is my recommendation; if you need to start today, the virtual card covers your digital use.',
    followup: '**Solicita la física aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas → Solicitar tarjetas. Si prefieres empezar online, también puedes emitir la virtual en el mismo lugar.',
    followupEn: '**Request the physical card here:** [app.dracma.club](https://app.dracma.club) → Cards → Request cards. If you prefer to start online, you can also issue the virtual card there.'
  },
  {
    id: 'physical-card-request',
    title: 'Cómo pedir la tarjeta física',
    match: /\b(?:como|donde|cuando|quiero|necesito|puedo|debo)\b.*\b(?:pedir|pido|solicitar|solicito|obtener|obtengo|comprar|compro|adquirir)\b.*\b(?:tarjeta|card)\b.*\b(?:fisica|presencial|plastica)\b|\b(?:tarjeta|card)\b.*\b(?:fisica|presencial|plastica)\b.*\b(?:pedir|pido|solicitar|solicito|obtener|obtengo|comprar|compro|adquirir)\b/,
    matchEn: /\b(?:how|where|when|want|need|can|should)\b.*\b(?:request|order|get|obtain|apply)\b.*\b(?:physical|plastic)\b.*\b(?:card)\b|\b(?:physical|plastic)\b.*\b(?:card)\b.*\b(?:request|order|get|obtain|apply)\b/,
    answer: 'Pedir tu **tarjeta física Dracma** es sencillo y claro: ingresa a **app.dracma.club**, abre el menú **Tarjetas** y elige **Solicitar tarjetas**. Antes de confirmar verás el costo de **55 USD** y las condiciones; completa el pago y tu solicitud quedará registrada. Después del despacho, la tarjeta llega en **45 días laborables** a la dirección que indiques. Así tendrás una tarjeta física para compras presenciales y retiros en cajeros compatibles, con el respaldo de Dracma. Si quieres, te guío paso a paso para que tu solicitud quede bien registrada desde el primer intento.',
    answerEn: 'Requesting your **Dracma physical card** is simple: sign in to **app.dracma.club**, open **Cards**, and choose **Request cards**. You will see the **55 USD** cost and the terms before confirming; complete the payment and your request is registered. After dispatch, the card arrives in **45 business days** at the address you provide. You get a physical card for in-person purchases and eligible ATM withdrawals, backed by Dracma. I can guide you step by step so your request is registered correctly the first time.',
    followup: '**Solicítala aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas → Solicitar tarjetas. Te guío paso a paso para dejar tu solicitud lista.',
    followupEn: '**Request it here:** [app.dracma.club](https://app.dracma.club) → Cards → Request cards. I can guide you step by step to leave your application ready.'
  },
  {
    id: 'card-details',
    title: 'Cómo ver los datos y el CVV de la tarjeta',
    video: 'https://tutorial.dracma.club/Tutorial-ver-datos-tarjeta-Dracma.mp4',
    match: CARD_DETAILS_MATCH,
    matchEn: CARD_DETAILS_MATCH_EN,
    answer: 'Abre **Tarjetas → Mis tarjetas** y elige la tarjeta que quieres consultar. Pulsa **Ver detalles**. Luego pulsa **Desbloquear con mi dispositivo** y autoriza con tu huella, tu rostro o tu PIN. Verás el número de la tarjeta y la fecha de vencimiento; por seguridad, se ocultan a los **15 segundos**. Para ver el CVV, pulsa **Ver reverso** y después **Mostrar CVV**; autoriza de nuevo con tu huella. Con esos datos puedes usar tu tarjeta en Apple Pay o Google Pay.',
    answerEn: 'Open **Cards → My cards** and choose the card you want to check. Tap **View details**. Then tap **Unlock with my device** and authorize with your fingerprint, face or PIN. You will see the card number and expiry date; for security, they hide after **15 seconds**. To see the CVV, tap **View back** and then **Show CVV**; authorize again with your fingerprint. You can use those details with Apple Pay or Google Pay.',
    followup: '**Mira el video con el paso a paso.** Si no puedes desbloquear, revisa que la biometría o el PIN del dispositivo estén activos. No compartas el número completo, el CVV ni códigos OTP por el chat.',
    followupEn: '**Watch the step-by-step video.** If you cannot unlock, check that the device biometrics or PIN are enabled. Do not share the full card number, CVV or OTP codes in chat.'
  },
  {
    id: 'card-activation',
    title: 'Cómo activar o emitir una tarjeta',
    video: 'https://tutorial.dracma.club/Tutorial-solicitar-tarjeta-Dracma.mp4',
    match: /\b(?:activar|activo|activacion|emitir|emito|solicitar|solicito|pedir|pido|obtener|obtengo|sacar|saco|adquirir|adquiero|crear|creo|abrir|abro|quiero|necesito)\b.*\b(?:tarjeta|card)\b|\b(?:tarjeta|card)\b.*\b(?:activar|activacion|emitir|solicitar|pedir|obtener|sacar|adquirir|crear|abrir|quiero|necesito)\b/,
    matchEn: /\b(?:activate|activation|issue|issuing|request|requesting|get|obtain|apply for|want|need|open|create|order)\b.*\b(?:card)\b|\b(?:card)\b.*\b(?:activate|activation|issue|issuing|request|requesting|get|obtain|apply for|want|need|open|create|order)\b/,
    answer: 'Puedes solicitar la tarjeta física desde app.dracma.club: abre Tarjetas, elige Solicitar tarjetas, revisa el costo de 55 USD y confirma. La física es la opción completa para compras presenciales, retiros en cajeros compatibles y uso online. Puedes emitir y activar la tarjeta virtual desde la plataforma Dracma al instante para compras digitales. Revisa siempre el costo y las condiciones antes de confirmar.',
    answerEn: 'You can request the physical card from app.dracma.club: open Cards, choose Request cards, review the 55 USD cost and confirm. The physical card is the complete option for in-person purchases, eligible ATM withdrawals and online use. If you need to start today, the virtual card is issued and activated instantly for digital purchases. Always review the cost and terms before confirming. You can issue and activate the card from the same interface.',
    followup: '**Empieza aquí:** [app.dracma.club](https://app.dracma.club) → Tarjetas. Te acompaño a emitirla y activarla.',
    followupEn: '**Start here:** [app.dracma.club](https://app.dracma.club) → Cards. I can guide you through issuing and activating it.'
  },
  {
    id: 'card-benefits',
    title: 'Beneficios y uso de las tarjetas',
    match: /\b(?:beneficios?|ventajas?|para que sirve|como funciona|diferencia|comparar|puedo usar|elegir|conviene|recomiendas|por que|gano|ganar|ganancia)\b.*\b(?:tarjeta|tarjetas|card)\b|\b(?:tarjeta|tarjetas|card)\b.*\b(?:beneficios?|ventajas?|para que sirve|como funciona|diferencia|comparar|usar|elegir|conviene|recomiendas)\b/,
    matchEn: /\b(?:benefits?|advantages?|what is it for|how does it work|difference|compare|use|choose|worth it|recommend|gain)\b.*\b(?:card|cards)\b|\b(?:card|cards)\b.*\b(?:benefits?|advantages?|for|use|choose|worth it|recommend|gain)\b/,
    answer: 'La tarjeta física es la opción más completa: suma compras presenciales y retiros en cajeros compatibles a los pagos en línea y suscripciones. La virtual es la forma más rápida de empezar en digital y no permite retiros. No es una limitación: es elegir la herramienta correcta para cada momento; si quieres una tarjeta para todo, la física es la recomendación. Confirma límites y condiciones en la plataforma antes de usarla.',
    answerEn: 'The physical card is the complete option: it supports online payments and subscriptions and adds in-person purchases and eligible ATM withdrawals. The virtual card is the fastest way to start online and does not support ATM withdrawals. That is not a drawback: it helps you choose the right tool for each moment; if you want one card for everything, the physical card is the recommendation. Confirm the terms and limits shown in the platform before use.',
    followup: '**Mi recomendación:** la física para usarla en todo. [Solicítala aquí](https://app.dracma.club) → Tarjetas → Solicitar tarjetas.',
    followupEn: '**My recommendation:** the physical card for everything. [Request it here](https://app.dracma.club) → Cards → Request cards.'
  },
  {
    id: 'virtual-activation',
    title: 'Activar tarjetas virtuales y verificar identidad',
    video: 'https://tutorial.dracma.club/Tutorial-activar-tarjetas-virtuales-Dracma.mp4',
    match: VIRTUAL_ACTIVATION_MATCH,
    matchEn: VIRTUAL_ACTIVATION_MATCH_EN,
    answer: 'Entra al menú superior **Activar tarjetas virtuales**. En **Solicitudes por activar** verás las tarjetas que ya pagaste; tu solicitud muestra **Pago confirmado** e **Identidad pendiente**. Pulsa **Verificar identidad**. Tu pago ya está confirmado: **no vuelves a pagar**. Ten a mano tu pasaporte o cédula, donde se vea tu nacionalidad. La verificación tiene tres partes. **1)** Elige tu país de residencia, tu nacionalidad y el país que emitió tu documento; elige el tipo de documento, por ejemplo cédula; revisa la tarjeta que vas a activar y pulsa **Continuar**. **2)** Completa tus datos tal como aparecen en tu documento: departamento, ciudad, dirección, código postal y móvil; agrega WhatsApp o Telegram para que puedan contactarte y pulsa **Continuar**. **3)** Sube fotos claras, sin brillo y con el texto legible: frente y reverso de tu documento y una foto tuya sosteniéndolo; escribe tu número de documento. Para la selfie, sostén el documento junto a tu mejilla y deja tu rostro y el documento completos en la foto. Pulsa **Enviar verificación**; si una verificación anterior falló, el botón dice **Reenviar verificación**. El emisor revisará tus fotos y datos; puede tardar hasta **48 horas hábiles**. Cuando la aprueben, vuelve a **Activar tarjetas virtuales** y activa tu tarjeta.',
    answerEn: 'Open **Activate virtual cards** in the top menu. Under **Pending activation** you will see the cards you already paid for; your request shows **Payment confirmed** and **Identity pending**. Tap **Verify identity**. Your payment is already confirmed: **you do not pay again**. Have your passport or national ID ready, showing your nationality. Verification has three parts. **1)** Choose your country of residence, nationality and the country that issued your document; choose the document type, for example national ID; review the card you are activating and tap **Continue**. **2)** Complete your data exactly as it appears on your document: department, city, address, postal code and mobile; add WhatsApp or Telegram so they can contact you and tap **Continue**. **3)** Upload clear photos without glare and with legible text: front and back of your document and a photo of you holding it; enter your document number. For the selfie, hold the document next to your cheek and keep your face and the document fully in the photo. Tap **Submit verification**; if a previous verification failed, the button says **Resubmit verification**. The issuer will review your photos and data; it can take up to **48 business hours**. When approved, return to **Activate virtual cards** and activate your card.',
    followup: '**Mira el video con el paso a paso.** No envíes documentos ni datos sensibles por el chat: usa siempre el formulario de la app. Si la verificación falló, revisa la legibilidad y el brillo de las fotos antes de reenviar.',
    followupEn: '**Watch the step-by-step video.** Do not send documents or sensitive data in chat: always use the app form. If verification failed, check photo legibility and glare before resubmitting.'
  },
  {
    id: 'wallet-internal',
    title: 'Billetera interna y recarga en efectivo',
    video: 'https://tutorial.dracma.club/Tutorial-billetera-interna-recarga-Dracma.mp4',
    match: WALLET_INTERNAL_MATCH,
    matchEn: WALLET_INTERNAL_MATCH_EN,
    answer: 'Abre **Billetera → Abrir billetera**. Tu billetera interna está en **BNB Smart Chain**. Pulsa **Conectar billetera interna**; escribe tu correo, aprueba el enlace de inicio de sesión y el código de 6 dígitos. Verás tus saldos de **DRACMA, USDT y BNB**. Para recibir fondos, comparte tu dirección o QR y usa **solo BNB Smart Chain**. Para recargar en efectivo: pulsa **Recargar**, elige la moneda que quieres recibir (por ejemplo USDT), selecciona **Banco y métodos locales**, tu país y **Pago en efectivo**; escribe el monto en pesos y pulsa **Ir al pago**. En **Alchemy Pay** revisa la cotización y pulsa **Proceder**; la primera vez escribe tu correo, acepta los términos y el código que llega al correo. Elige **Cash → Efecty** (o Bancolombia) y pulsa **Proceder** para generar tu referencia. La primera vez la pasarela valida tu identidad, una sola vez por pasarela. Paga en Efecty con la referencia y tus USDT llegan a tu billetera interna.',
    answerEn: 'Open **Wallet → Open wallet**. Your internal wallet is on **BNB Smart Chain**. Tap **Connect internal wallet**; enter your email, approve the login link and the 6-digit code. You will see your **DRACMA, USDT and BNB** balances. To receive funds, share your address or QR code and use **BNB Smart Chain only**. To top up with cash: tap **Top up**, choose the currency you want to receive (for example USDT), select **Bank and local methods**, your country and **Cash payment**; enter the amount in local currency and tap **Go to payment**. In **Alchemy Pay**, review the quote and tap **Proceed**; the first time enter your email, accept the terms and the code sent to your email. Choose **Cash → Efecty** (or Bancolombia) and tap **Proceed** to generate your reference. The first time the gateway verifies your identity, once per gateway. Pay at Efecty with the reference and your USDT arrives in your internal wallet.',
    followup: '**Mira el video con el paso a paso.** No compartas claves, códigos de acceso ni datos sensibles por el chat. Si pagaste y no ves el saldo, abre un ticket con la referencia de pago y la hora.',
    followupEn: '**Watch the step-by-step video.** Do not share passwords, login codes or sensitive data in chat. If you paid and do not see the balance, open a ticket with the payment reference and time.'
  },
  {
    id: 'wallet-overview',
    title: 'Qué es la billetera Dracma',
    match: /\b(?:que es|como funciona|para que sirve)\b.*\b(?:wallet|billetera)\b|\b(?:wallet|billetera)\b.*\b(?:que es|como funciona|para que sirve)\b/,
    matchEn: /\b(?:what is|how does|what is it for)\b.*\b(?:wallet)\b|\b(?:wallet)\b.*\b(?:what is|how does|what is it for)\b/,
    answer: 'La billetera Dracma sirve para cargar y gestionar saldo dentro de la plataforma. Puedes consultar los métodos de recarga habilitados y sus condiciones antes de confirmar una operación.',
    answerEn: 'The Dracma wallet is used to load and manage balance inside the platform. You can review the available top-up methods and their terms before confirming a transaction.',
    followup: `Guía completa: [Billetera Dracma](${HELP_CENTER}/articles/como-funciona-la-billetera-dracma).`,
    followupEn: `Full guide: [Dracma wallet](${HELP_CENTER}/articles/como-funciona-la-billetera-dracma).`
  },
  {
    id: 'wallet-recharge',
    title: 'Recarga de la billetera',
    match: /\b(?:recargar|recargo|recarga|cargar saldo|cargar|meter plata|depositar|deposito|anadir|agregar)\b.*\b(?:wallet|billetera|saldo|dinero)\b|\b(?:wallet|billetera|saldo|dinero)\b.*\b(?:recargar|recargo|recarga|cargar|meter|depositar|deposito|anadir|agregar)\b/,
    matchEn: /\b(?:top[ -]?up|recharge|add funds|add money|deposit|load)\b.*\b(?:wallet|balance)\b|\b(?:wallet|balance)\b.*\b(?:top[ -]?up|recharge|add funds|add money|deposit|load)\b/,
    answer: 'Puedes cargar saldo a la billetera Dracma desde los métodos habilitados en tu cuenta, como pasarelas locales, tarjeta de crédito o débito, transferencia bancaria o una wallet Web3 compatible. Revisa el método, sus condiciones y el saldo antes de confirmar.',
    answerEn: 'You can add funds to the Dracma wallet using the methods enabled for your account, such as local payment gateways, a credit or debit card, a bank transfer, or a compatible Web3 wallet. Review the method, its terms, and the balance before confirming.',
    followup: `Guía completa: [Billetera Dracma](${HELP_CENTER}/articles/como-funciona-la-billetera-dracma). No compartas claves, códigos ni datos completos de tarjetas.`,
    followupEn: `Full guide: [Dracma wallet](${HELP_CENTER}/articles/como-funciona-la-billetera-dracma). Never share passwords, verification codes, or full card details.`
  },
  {
    id: 'gasless',
    title: 'Transferencias sin gas',
    match: /\b(?:gasless|sin gas|gas|bnb|usdt|usdc|comisiones?)\b.*\b(?:transferencia|transferencias|wallet|billetera|red|fee)\b|\b(?:transferir|transferencia|transferencias|wallet|billetera|bnb|usdt|usdc)\b.*\b(?:gasless|sin gas|gas|comision|comisiones|red|usdt|usdc)\b/,
    matchEn: /\b(?:gasless|no gas|gas fee|gas fees|gas|network fees?|bnb|usdt|usdc|cover)\b.*\b(?:transfers?|wallet|network|fees?)\b|\b(?:transfers?|wallet|bnb|usdt|usdc)\b.*\b(?:gasless|no gas|gas fee|gas fees|gas|fees?)\b/,
    answer: 'En las transferencias de BNB, USDT y USDC que Dracma indique como patrocinadas, Dracma cubre la tarifa de red. No necesitas mantener el activo nativo solo para pagar ese gas. Otras operaciones pueden tener condiciones o comisiones distintas.',
    answerEn: 'For BNB, USDT, and USDC transfers that Dracma identifies as sponsored, Dracma covers the network fee. You do not need to hold the native asset solely to pay that gas. Other operations may have different terms or fees.',
    followup: `Consulta [transferencias sin gas](${HELP_CENTER}/articles/transferencias-sin-gas).`,
    followupEn: `See [gasless transfers](${HELP_CENTER}/articles/transferencias-sin-gas).`
  },
  {
    id: 'kyc-high-atm',
    title: 'KYC para retiros altos en ATM',
    match: /\b(?:extractos? bancarios?|prueba de residencia|residencia|l[ií]mite (?:alto|elevado) de retiro|high(?:er)? atm withdrawal limit)\b|\b(?:retiros?|atm|cajeros?|l[ií]mite (?:alto |elevado )?de retiro)\b.*\b(?:kyc|verificaci[oó]n|extractos?|residencia|alto|elevado)\b|\b(?:kyc|verificaci[oó]n)\b.*\b(?:retiros?|atm|extractos?|residencia)\b/i,
    matchEn: /\b(?:bank statements?|proof of residence|residence|high(?:er)? atm withdrawal limit)\b|\b(?:withdrawals?|atm|cash withdrawals?|withdrawal limit)\b.*\b(?:kyc|verification|bank statements?|residence|high|higher|increase)\b|\b(?:kyc|verification)\b.*\b(?:withdrawals?|atm|bank statements?|residence)\b/i,
    answer: 'Para tarjetas con retiros altos en ATM o límites de retiro elevados, además del KYC básico se solicitan extractos bancarios recientes o una prueba de residencia. Es una verificación adicional por riesgo y límite, no un cobro. La app o soporte te dirá qué documento acepta; no envíes documentos sensibles por el chat. Si no estás solicitando un límite alto, el KYC básico puede ser suficiente. El aumento de límite no está garantizado.',
    answerEn: 'For cards with high ATM withdrawals or elevated withdrawal limits, recent bank statements or proof of residence are requested in addition to basic KYC. This is additional risk/limit verification, not a fee. The app or support will tell you which document is accepted; do not send sensitive documents in chat. If you are not requesting a high limit, basic KYC may be enough. A limit increase is not guaranteed.',
    followup: '**Si necesitas revisar tu caso:** [Contactar soporte](https://ayuda.dracma.club/hc/user-guide/articles/contactar-soporte-dracma). No compartas contraseñas, códigos OTP ni documentos por el chat.',
    followupEn: '**If you need your case reviewed:** [Contact support](https://ayuda.dracma.club/hc/user-guide/articles/contactar-soporte-dracma). Do not share passwords, OTP codes or documents in chat.'
  },
  {
    id: 'kyc-basic',
    title: 'KYC básico para tarjetas Visa y Mastercard',
    match: /\b(?:kyc|verificaci[oó]n de identidad)\b.*\b(?:documentos?|requisitos?|b[aá]sico|sin|todos los productos|visa|mastercard|tarjeta de d[eé]bito|virtual|f[ií]sica|costo|cuesta|por qu[eé]|piden|seguridad|datos)\b|\b(?:documentos? necesito|requisitos|sin kyc|todos los productos|por qu[eé] (?:me )?piden kyc|kyc b[aá]sico|tarjeta de d[eé]bito visa|tarjeta de d[eé]bito mastercard)\b/i,
    matchEn: /\b(?:kyc|identity verification)\b.*\b(?:documents?|requirements?|basic|without|all products|visa|mastercard|debit card|virtual|physical|cost|why|ask|security|data)\b|\b(?:what documents|requirements|without kyc|all products|why.*kyc|basic kyc|debit card visa|debit card mastercard)\b|\b(?:all|every)\b.*\b(?:visa|mastercard|products?|cards?)\b.*\b(?:kyc|verification)\b/i,
    answer: 'Todos los productos Visa y Mastercard que emiten tarjeta de débito requieren KYC básico antes de emitir o activar la tarjeta. El KYC básico valida tu identidad y tus datos personales; la app muestra los documentos exactos (normalmente documento de identidad vigente y verificación de identidad). Aplica también a la tarjeta virtual. No se puede obtener ni activar una tarjeta sin aprobar el KYC. No es un cobro: nunca pagues a nadie por "liberar" un KYC ni compartas contraseñas o códigos OTP.',
    answerEn: 'All Visa and Mastercard products that issue a debit card require basic KYC before the card is issued or activated. Basic KYC verifies your identity and personal data; the app shows the exact documents (normally a valid identity document and identity verification). It also applies to the virtual card. You cannot obtain or activate a card without KYC approval. It is not a fee: never pay anyone to "release" a KYC or share passwords or OTP codes.',
    followup: '**Si tu KYC está pendiente o fue rechazado:** [Revisar KYC](https://ayuda.dracma.club/hc/user-guide/articles/kyc-invalido-o-pendiente) o abre un ticket. No envíes documentos sensibles por el chat.',
    followupEn: '**If your KYC is pending or was rejected:** [Review KYC](https://ayuda.dracma.club/hc/user-guide/articles/kyc-invalido-o-pendiente) or open a ticket. Do not send sensitive documents in chat.'
  },
  {
    id: 'card-limits',
    title: 'Límites y recargos',
    match: /\b(?:limite|limites|recargo|recargos|apple pay|google pay|comision|comisiones|cajero|cajeros|retirar|retiro|atm)\b.*\b(?:tarjeta|tarjetas|atm|cajero|cajeros)?\b/,
    matchEn: /\b(?:limit|limits|surcharge|surcharges|apple pay|google pay|fees?|atm|withdraw(?:al)?s?)\b/,
    answer: 'Los límites dependen del producto y la red de la tarjeta. La virtual está diseñada para compras digitales y no permite retiros ATM; si necesitas efectivo, la tarjeta física compatible es la opción correcta. Así cada tarjeta hace bien su trabajo. Revisa el límite y la comisión exactos que muestra la plataforma antes de operar.',
    answerEn: 'Limits depend on the card product and network. The virtual card is built for digital purchases and does not support ATM withdrawals; if you need cash, the compatible physical card is the right choice. Each card is designed to do its job well. Review the exact limit and fee shown in the platform before each transaction.',
    followup: '¿Tu consulta es sobre una tarjeta virtual, física o un retiro en cajero?',
    followupEn: 'Is your question about a virtual card, a physical card, or an ATM withdrawal?'
  },
  {
    id: 'card-countries',
    title: 'Disponibilidad por país',
    match: /\b(?:pais|paises|colombia|venezuela|estados unidos|permitido|disponible|disponibilidad|desde)\b/,
    matchEn: /\b(?:country|countries|colombia|venezuela|united states|usa|allowed|available|availability)\b/,
    answer: 'La disponibilidad depende del producto y del país de residencia. Colombia figura entre los países permitidos para Visa; Venezuela y Estados Unidos tienen restricciones. Revisa la lista completa y las excepciones en el Centro de ayuda.',
    answerEn: 'Availability depends on the product and country of residence. Colombia is listed as allowed for Visa; Venezuela and the United States have restrictions. Review the complete list and exceptions in the Help Center.',
    followup: `Consulta la [disponibilidad de Visa](${HELP_CENTER}/articles/disponibilidad-de-tarjetas-por-pais) y [Mastercard](${HELP_CENTER}/articles/disponibilidad-mastercard-y-billetera).`,
    followupEn: `See [Visa availability](${HELP_CENTER}/articles/disponibilidad-de-tarjetas-por-pais) and [Mastercard availability](${HELP_CENTER}/articles/disponibilidad-mastercard-y-billetera).`
  },
  {
    id: 'kyc-pending',
    title: 'KYC pendiente: tiempo de validación',
    match: KYC_PENDING_MATCH,
    matchEn: KYC_PENDING_MATCH_EN,
    answer: 'Normalmente, el KYC puede demorar hasta **48 horas** una vez se complete el pago y la validación de la identidad. Si ya pasó ese tiempo, genera un ticket de soporte o escríbenos a **soporte@dracma.club**.',
    answerEn: 'KYC normally takes up to **48 hours** after payment completion and identity validation. If that time has passed, create a support ticket or email **soporte@dracma.club**.'
  },
  {
    id: 'support-contact',
    title: 'Contacto y soporte',
    match: /\b(?:soporte|contacto|contactar|hablar con una persona|abrir un ticket|crear ticket|ayuda)\b/,
    matchEn: /\b(?:support|contact|contacting|speak to a person|create a ticket|open a ticket|help)\b/,
    answer: 'Puedes escribir a **soporte@dracma.club** o abrir un ticket desde el Centro de ayuda. Incluye una descripción breve del problema y el texto del error sin datos sensibles.',
    answerEn: 'You can email **soporte@dracma.club** or open a ticket from the Help Center. Include a short description of the issue and the error text without sensitive data.',
    followup: `[Crear un ticket](${HELP_CENTER}/articles/crear-un-ticket). Nunca envíes contraseñas, códigos de verificación, CVV ni fotos de documentos por chat o correo.`,
    followupEn: `[Create a ticket](${HELP_CENTER}/articles/crear-un-ticket). Never send passwords, verification codes, CVV numbers, or document photos by chat or email.`
  },
  {
    id: 'support-hours',
    title: 'Horario de atención',
    match: /\b(?:horario|atienden|atencion|en que horario|que dias|cuando hay|persona disponible)\b/,
    matchEn: /\b(?:hours|opening hours|support hours|business hours|when are you open|which days|available|speak with a support agent)\b/,
    answer: 'Atendemos de lunes a viernes. Puedes dejar tu consulta en el chat o abrir un ticket y el equipo de soporte la revisará.',
    answerEn: 'We are available Monday through Friday. You can leave your question in the chat or open a ticket and the support team will review it.',
    followup: 'Si es urgente, abre un ticket con una descripción del problema y evita enviar datos sensibles.',
    followupEn: 'If it is urgent, open a ticket with a description of the issue and avoid sending sensitive data.'
  },
  {
    id: 'delivery',
    title: 'Entrega de la tarjeta física',
    match: /\b(?:cuanto demora|cuanto tarda|en cuanto tiempo|cuando llega|entrega|envio|llega|plazo)\b.*\b(?:tarjeta|card)\b|\b(?:tarjeta|card)\b.*\b(?:demora|tarda|llega|entrega|envio|plazo)\b/,
    matchEn: /\b(?:how long|when will|delivery|shipping|delivered|arrive)\b.*\b(?:physical card|card)\b|\b(?:physical card|card)\b.*\b(?:how long|when will|delivery|shipping|delivered|arrive)\b/,
    answer: 'La entrega de la tarjeta física es de 45 días laborables desde el despacho.',
    answerEn: 'Physical card delivery takes 45 business days from dispatch.'
  }
];

const PERSONAL = /\b(?:kyc|identidad|identity|rechaz\w*|reject\w*|declin\w*|bloque\w*|block\w*|fraude|fraud|stolen|robad\w*|perdid\w*|refund|reembols\w*|devoluc\w*|chargeback|balance|pendiente|pending|error codigo|error code|no me llega|did not arrive|no puedo|unable to|no aparece|not appear|documentos?|documents?|envi[eé]|submitted|sent|verificaci[oó]n|verification)\b/i;

export function detectFaqLanguage(content) {
  return detectLanguage(content);
}

export function matchPublicFaq(content) {
  const text = normalizeIntentText(content);
  if (!text) return null;
  const language = detectLanguage(content);
  const safeKycStatusQuestion = (language === 'es' ? KYC_PENDING_MATCH : KYC_PENDING_MATCH_EN).test(text);
  const safeKycGeneralQuestion = !KYC_PERSONAL_MATCH.test(text) && (language === 'es'
    ? (KYC_GENERAL_MATCH.test(text) || KYC_HIGH_ATM_MATCH.test(text))
    : (KYC_GENERAL_MATCH_EN.test(text) || KYC_HIGH_ATM_MATCH_EN.test(text)));
  const safeDeliveryIssue = (language === 'es' ? DELIVERY_ISSUE_MATCH : DELIVERY_ISSUE_MATCH_EN).test(text);
  const safeCardDetailsQuestion = (language === 'es' ? CARD_DETAILS_MATCH : CARD_DETAILS_MATCH_EN).test(text);
  const safeWalletGuideQuestion = (language === 'es' ? WALLET_INTERNAL_MATCH : WALLET_INTERNAL_MATCH_EN).test(text) && !/\b(?:no me|no puedo|rechaz|bloque|fraud|estafa|perdid|error|pendiente|funds missing|not received)\b/i.test(text);
  const safeVirtualActivationQuestion = (language === 'es' ? VIRTUAL_ACTIVATION_MATCH : VIRTUAL_ACTIVATION_MATCH_EN).test(text) && !/\b(?:switch|change|physical|f[ií]sica|cambiar|pasar|reemplaz|replacement)\b/i.test(text);
  if (PERSONAL.test(text) && !safeKycStatusQuestion && !safeKycGeneralQuestion && !safeDeliveryIssue && !safeCardDetailsQuestion && !safeWalletGuideQuestion && !safeVirtualActivationQuestion) return null;
  const highAtmQuestion = (language === 'es' ? KYC_HIGH_ATM_MATCH : KYC_HIGH_ATM_MATCH_EN).test(text) && !KYC_PERSONAL_MATCH.test(text);
  const genericHours = /\b(?:horario|atienden|atencion|en que horario|que dias|cuando hay|persona disponible|hours|business hours|support hours|when are you open|which days|speak with a support agent)\b/.test(text) &&
    !/\b(?:mi|mis|cuenta|caso|error|revision|my|account|case|error|review)\b/.test(text);
  const internationalUse = /\b(?:extranjero|exterior|internacional(?:es)?|fuera del pais|viaje|viajar|otro pais|abroad|international|overseas|foreign|travel)\b/.test(text);
  const countryQuestion = /\b(?:pais|paises|colombia|venezuela|estados unidos|desde|country|countries|usa|united states|availability)\b/.test(text) && !internationalUse;
  const deliveryQuestion = /\b(?:demora|tarda|entrega|envio|llega|plazo|how long|when will|delivery|shipping|arrive)\b.*\b(?:tarjeta|card)\b|\b(?:tarjeta|card)\b.*\b(?:demora|tarda|entrega|envio|llega|plazo|delivery|shipping|arrive)\b/.test(text) &&
    !/\b(?:precio|cuanto cuesta|price|cost)\b/.test(text) && !safeDeliveryIssue;
  const faq = genericHours
    ? FAQS.find(item => item.id === 'support-hours')
    : highAtmQuestion
      ? FAQS.find(item => item.id === 'kyc-high-atm')
      : safeVirtualActivationQuestion
        ? FAQS.find(item => item.id === 'virtual-activation')
        : safeKycGeneralQuestion
          ? FAQS.find(item => item.id === 'kyc-basic')
          : safeCardDetailsQuestion
            ? FAQS.find(item => item.id === 'card-details')
            : safeWalletGuideQuestion
              ? FAQS.find(item => item.id === 'wallet-internal')
              : deliveryQuestion
          ? FAQS.find(item => item.id === 'delivery')
          : countryQuestion
            ? FAQS.find(item => item.id === 'card-countries')
            : FAQS.find(item => (language === 'en' ? item.matchEn : item.match).test(text));
  if (!faq) return null;
  const textByLanguage = {
    title: language === 'en'
      ? FAQ_TEXT[faq.id]?.titleEn || faq.title
      : FAQ_TEXT[faq.id]?.titleEs || faq.title,
    answer: language === 'en' ? faq.answerEn : faq.answer,
    followup: language === 'en' ? faq.followupEn : faq.followup
  };
  return {
    id: faq.id,
    title: textByLanguage.title,
    language,
    answer: textByLanguage.followup
      ? `${textByLanguage.answer}\n\n${textByLanguage.followup}`
      : textByLanguage.answer,
    ...(faq.video ? { video: faq.video } : {})
  };
}

export function publicFaqKnowledge(content) {
  const faq = matchPublicFaq(content);
  if (!faq) return [];
  const source = faqKnowledgeDocuments().find(doc =>
    doc.id === `public-faq:${faq.id}:${faq.language}`
  );
  return [{
    payload: {
      source: 'dracma_public_faq',
      kb_language: faq.language,
      kb_title: faq.title,
      kb_answer: faq.answer,
      ...(faq.video ? { kb_video_url: faq.video, kb_video_key: faq.video.split('/').pop() } : {}),
      content: [
        ...(source?.questions || []),
        faq.answer
      ].join('\n')
    }
  }];
}

export function faqKnowledgeDocuments() {
  return FAQS.flatMap(faq => {
    const docs = [];
    for (const language of ['es', 'en']) {
      const answer = language === 'en' ? faq.answerEn : faq.answer;
      const followup = language === 'en' ? faq.followupEn : faq.followup;
      const title = language === 'en' ? FAQ_TEXT[faq.id].titleEn : FAQ_TEXT[faq.id].titleEs;
      const questions = language === 'en' ? FAQ_TEXT[faq.id].questionsEn : FAQ_TEXT[faq.id].questionsEs;
      docs.push({
        id: `public-faq:${faq.id}:${language}`,
        title,
        language,
        answer: followup ? `${answer}\n\n${followup}` : answer,
        question: questions[0],
        questions,
        ...(faq.video ? { video: faq.video } : {})
      });
    }
    return docs;
  });
}
