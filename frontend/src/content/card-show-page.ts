/**
 * Textos de la página pública `/card-show` (entrega 2). Vive FUERA de `messages/*.json` a propósito: la página está fuera
 * del i18n (un solo idioma, `lang="es-MX"`, igual que la landing anterior) y así no infla `layout.messages` del home.
 * Referencia de estructura y textos: prototipo aprobado por el dueño.
 *
 * ⛔ Nunca «IVA», «gratis» ni «confirma tu correo» en textos al cliente (CRITERIOS §B). Sin precios aquí: salen del servidor.
 */
export const PAGE_COPY = {
  brand: 'TCG HUNT',
  homeAria: 'TCG HUNT por Jakomi — inicio',
  notify: {
    cta: 'Avísame del próximo',
    eyebrow: 'Registro',
    title: 'Avísame del próximo',
    lede: 'Un solo correo cuando haya fecha y abra la venta.',
    emailLabel: 'Correo (obligatorio)',
    emailPlaceholder: 'tu@correo.com',
    consentPre: 'Acepto el',
    consentLink: 'aviso de privacidad',
    consentPost: 'Usaremos tu correo solo para avisarte de los próximos Card Show; te puedes dar de baja con un clic en cada correo.',
    submit: 'Avísame',
    done: 'Listo. Te avisaremos al correo cuando se anuncie.',
  },
  before: {
    eyebrow: 'Próximo Card Show',
    title: 'Card Show',
    accent: 'Muy pronto',
    lede: 'El próximo Card Show se anuncia pronto. Deja tu correo y te avisamos antes que a nadie.',
    facts: [
      ['Fechas', 'Por anunciar'],
      ['Sede', 'Ciudad de México'],
    ],
    access: 'Próximamente',
  },
  soon: 'La venta abre pronto',
  onSale: {
    buy: 'Comprar entradas',
    access: 'Venta abierta',
    left: 'Faltan',
    limited: 'Torneos con lugares limitados',
    limitedSale: ' — tu lugar se aparta al pagar.',
    limitedSoon: ' — la venta abre pronto.',
  },
  live: {
    eyebrow: 'Hoy',
    title: 'Card Show',
    accent: 'Abierto hoy',
    access: 'Abierto',
  },
  after: {
    eyebrow: 'Así fue',
    title: 'Gracias',
    accent: 'por venir',
    lede: 'Gracias por venir. Nos vemos en el siguiente.',
    access: 'Terminado',
    results: 'Resultados',
    winners: 'Ganadores',
    next: 'Lo que sigue',
    nextTitle: 'Próximo Card Show',
    nextLede: 'Fecha por anunciar. Deja tu correo y te avisamos.',
    stats: { attendees: 'Asistentes', tournaments: 'Torneos', tables: 'Mesas' },
  },
  facts: { dates: 'Fechas', venue: 'Sede', entry: 'Entrada', access: 'Acceso', event: 'Evento', schedule: 'Horario' },
  partners: { label: 'En colaboración con' },
  when: { eyebrow: 'Cuándo y dónde', title: 'Dónde y cuándo', day: 'Día', doors: 'Puertas', address: 'Dirección', howTo: 'Cómo llegar' },
  entry: { eyebrow: 'Entradas', title: 'Tu entrada', price: 'Precio', soldOut: 'Agotado', calendar: 'Agregar al calendario' },
  tournaments: {
    eyebrow: 'Torneos',
    title: 'Compite en tu juego',
    note: 'Cada torneo necesita tu entrada.',
    registration: 'Inscripción',
    prizes: 'Premios: ',
    adultsOnly: 'solo adultos',
    soldOut: 'Agotado',
    available: 'Lugares disponibles',
    railLabel: 'Torneos',
  },
  vendors: {
    eyebrow: 'Vendedores y patrocinadores',
    tablesPaid: (n: number) => (n === 1 ? '1 mesa confirmada' : `${n} mesas confirmadas`),
    sell: (n: number) => (n === 1 ? '¿Vendes cartas? Queda 1 mesa.' : `¿Vendes cartas? Quedan ${n} mesas.`),
    sellNoCount: '¿Vendes cartas?',
    whatsappCta: 'Aparta tu mesa por WhatsApp →',
    emailCta: 'Escríbenos para apartar tu mesa',
  },
  faq: { eyebrow: 'Preguntas', title: 'Lo esencial' },
  footer: {
    contact: 'Contacto',
    privacy: 'Aviso de privacidad',
    legal:
      'Organiza TCG HUNT. Fechas, sede y dinámicas sujetas a confirmación. Pokémon y las demás marcas de juego pertenecen a sus respectivos titulares. TCG HUNT no está afiliada a ellas.',
  },
  left: {
    one: 'Queda 1 lugar',
    few: (n: number) => `Quedan ${n} lugares`,
  },
  unsub: {
    title: 'Darte de baja de los avisos',
    lede: 'Dejarás de recibir avisos de próximos Card Show en este correo.',
    button: 'Darme de baja',
    pending: 'Procesando…',
    done: 'Listo. Ya no recibirás avisos de próximos Card Show.',
    noToken: 'Este enlace está incompleto. Abre el enlace de baja que viene en el correo.',
    error: 'No pudimos procesar la baja. Inténtalo de nuevo en un momento.',
    back: 'Volver al Card Show',
  },
} as const;
