/**
 * §CARDSHOW-FECHAS-2027 (docs/DECISIONES.md): lista ÚNICA de las ediciones de 2027. Una edición sigue «vigente» mientras hoy,
 * en hora de CDMX, no pase de su segundo día; se calcula en cada petición y nadie tiene que retirar nada. Mover o cancelar
 * una fecha es cambiar esta lista y regenerar las imágenes (`scripts/card-show-og.mjs`, que importa este archivo: por eso
 * no tiene `import`).
 */
export const CARD_SHOW_EDITIONS = [
  { days: ['2027-04-17', '2027-04-18'], label: '17 y 18 de abril', image: 'og-2027-abril.png' },
  { days: ['2027-08-21', '2027-08-22'], label: '21 y 22 de agosto', image: 'og-2027-agosto.png' },
  { days: ['2027-11-27', '2027-11-28'], label: '27 y 28 de noviembre', image: 'og-2027-noviembre.png' },
] as const;

type CardShowEdition = (typeof CARD_SHOW_EDITIONS)[number];

export function currentEditions(now: Date = new Date()): CardShowEdition[] {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return CARD_SHOW_EDITIONS.filter((e) => today <= e.days[1]);
}

/** Etiquetas de compartir e imagen según las ediciones vigentes; sin ninguna, la versión sin fechas. */
export function cardShowShare(who: string, now: Date = new Date()) {
  const editions = currentEditions(now);
  const labels = editions.map((e) => e.label);
  const [next] = editions;
  if (!next) {
    return {
      title: `Card Show CDMX — ${who}`,
      description: `Card Show CDMX: compra-venta de cartas y comunidad. ${who}.`,
      alt: `Card Show CDMX · ${who}`,
      image: 'og.png',
      imageLines: ['Card Show CDMX'],
    };
  }
  const dated = `Card Show CDMX 2027: ${labels.join(' · ')}`;
  return {
    title: `Card Show CDMX 2027 — ${who}`,
    description: `${dated}. ${who}.`,
    alt: `${dated} · ${who}`,
    image: next.image,
    imageLines: ['Card Show CDMX 2027', ...labels],
  };
}

/** Renglones de la ficha de la etapa `before`; `null` sin ediciones vigentes (quedan los textos sin fecha). */
export function beforeDates(now: Date = new Date()) {
  const labels = currentEditions(now).map((e) => e.label);
  if (labels.length === 0) return null;
  return {
    facts: [[labels.length === 1 ? 'Fecha 2027' : 'Fechas 2027', labels.join('\n')]] as const,
    lede: `Ya hay ${labels.length === 1 ? 'fecha' : 'fechas'} para 2027. Deja tu correo y te avisamos antes que a nadie.`,
  };
}

/** Entradilla de «Lo que sigue» en la etapa `after`; `null` sin ediciones vigentes. */
export function afterNextLede(now: Date = new Date()): string | null {
  const labels = currentEditions(now).map((e) => e.label);
  if (labels.length === 0) return null;
  return `${labels.length === 1 ? 'Próxima fecha' : 'Próximas fechas'}: ${labels.join(' · ')} de 2027. Deja tu correo y te avisamos.`;
}

/**
 * Textos de la página pública `/card-show` (entrega 2). Vive FUERA de `messages/*.json` a propósito: la página está fuera
 * del i18n (un solo idioma, `lang="es-MX"`, igual que la landing anterior) y así no infla `layout.messages` del home.
 * Referencia de estructura y textos: prototipo aprobado por el dueño.
 *
 * ⛔ Nunca «IVA», «gratis» ni «confirma tu correo» en textos al cliente (CRITERIOS §B). Sin precios aquí: salen del servidor.
 */
export const PAGE_COPY = {
  brand: 'TCG HUNT',
  brandCollab: 'TCG HUNT × Jakomi',
  homeAria: 'TCG HUNT por Jakomi — inicio',
  homeAriaSolo: 'TCG HUNT — inicio',
  notify: {
    cta: 'Avísame del próximo',
    eyebrow: 'Registro',
    title: 'Avísame del próximo',
    lede: 'Dinos cómo quieres participar. Solo te escribimos del Card Show.',
    emailLabel: 'Correo (obligatorio)',
    emailPlaceholder: 'tu@correo.com',
    kindLabel: 'Soy',
    kinds: { attendee: 'Asistente', vendor: 'Vendedor', sponsor: 'Patrocinador' },
    needKind: 'Elige cómo quieres participar.',
    bizHint: 'Aparece al elegir Vendedor o Patrocinador.',
    firstName: 'Nombre',
    lastName: 'Apellidos',
    phone: 'Celular (10 dígitos)',
    phonePlaceholder: '55 0000 0000',
    brand: 'Nombre del negocio',
    vendorGame: 'Juego que vendes (opcional)',
    vendorGameNone: 'Sin especificar',
    games: { pokemon: 'Pokémon', riftbound: 'Riftbound', lorcana: 'Lorcana', shardbugs: 'Shard Bugs', magic: 'Magic', other: 'Otro' },
    needFirstName: 'Escribe tu nombre.',
    needLastName: 'Escribe tus apellidos.',
    badName: 'Usa solo letras, espacios, punto, apóstrofo o guion (sin números).',
    badBrand: 'Máximo 80 caracteres: letras, números, espacio y . , \' & / - (sin # ni enlaces).',
    needBrand: 'Escribe el nombre de tu negocio.',
    adult: 'Tengo 18 años o más.',
    needAdult: 'Confirma que tienes 18 años o más.',
    bizConsent: 'Usaremos tu nombre, celular, correo y negocio para contactarte sobre mesas o patrocinio del Card Show.',
    consentPre: 'Acepto el',
    consentLink: 'aviso de privacidad',
    consentPost: 'Usaremos tu correo solo para avisarte de los próximos Card Show; te puedes dar de baja con un clic en cada correo.',
    submit: 'Avísame',
    done: 'Listo. Te avisaremos al correo sobre el próximo Card Show.',
    doneBiz: 'Recibimos tus datos. Te contactamos pronto.',
  },
  before: {
    eyebrow: 'Próximo Card Show',
    title: 'Card Show',
    accent: 'Muy pronto',
    lede: 'El próximo Card Show se anuncia pronto. Deja tu correo y te avisamos antes que a nadie.',
    facts: [['Fechas', 'Por anunciar']],
    access: 'Próximamente',
  },
  soon: 'La venta abre pronto',
  /** §CARDSHOW-BOLETOS §5 «Sin venta» (literales del anexo). */
  closed: 'La venta ya cerró',
  unavailable: 'La venta en línea no está disponible por ahora',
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
  partners: { label: 'En colaboración con', sponsors: 'Patrocinadores' },
  map: {
    title: (place: string) => `Mapa de Google: ${place}`,
    open: 'Abrir en Google Maps',
    skip: 'Saltar el mapa',
  },
  when: { eyebrow: 'Cuándo y dónde', title: 'Dónde y cuándo', day: 'Día', doors: 'Puertas', address: 'Dirección', howTo: 'Cómo llegar' },
  entry: {
    eyebrow: 'Entradas',
    title: 'Tu entrada',
    price: 'Precio',
    soldOut: 'Agotado',
    /** Literal del anexo §12.1 b): donde iría «Agotado» si lo que falta son pagos sin terminar (página y compra). */
    noPlacesNow: 'Sin lugares por ahora',
    calendar: 'Agregar al calendario',
    perDay: 'Un boleto por persona, por día',
    early: 'Early Bird',
    dayPrice: 'Precio del día',
    earlyUntil: (date: string) => `Early Bird hasta el ${date}`,
    earlyUntilEve: 'Early Bird hasta un día antes del evento',
    minors: 'A los niños menores de 12 años no se les cobra',
  },
  /** §CARDSHOW-BOLETOS §3. Año, entradas, precio y minutos salen de la temporada; fecha y sede, solo de ediciones anunciadas. */
  pass: {
    eyebrow: 'Pase anual',
    title: (year: number) => `Pase anual ${year}`,
    entries: (n: number, year: number) => `${n} entradas, una por edición de ${year} (sábado o domingo, al llegar).`,
    early: (minutes: number) => `Con el pase entras ${minutes} minutos antes.`,
    oneQr: 'Es personal y usa un solo código QR.',
    price: 'Precio del pase',
    editions: 'Ediciones',
    venueTbc: 'Sede por confirmar',
    cancelled: 'Cancelada',
    more: (n: number, year: number) => `${n === 1 ? '1 edición más' : `${n} ediciones más`} en ${year}: fecha y sede por confirmar`,
    soldOut: 'Agotado',
    closed: 'La venta del pase ya cerró',
    buy: 'Comprar Pase anual',
  },
  tournaments: {
    eyebrow: 'Torneos',
    title: 'Compite en tu juego',
    note: 'Cada torneo necesita tu entrada.',
    limitedPlaces: 'Los lugares son limitados y se apartan al pagar.',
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

/**
 * Texto que acepta quien compra el Pase anual, según la regla si se cancela una edición (§CARDSHOW-BOLETOS §3, literal).
 * Lo enseña el panel tal cual; la compra (etapa E2) usa estas mismas cadenas.
 */
const PASS_TERMS_PREFIX = 'Sin devoluciones. Si una edición se cancela o no se realiza y te deja sin fecha para una de tus entradas,';
export const PASS_TERMS = {
  share: (amount: string) => `${PASS_TERMS_PREFIX} te devolvemos ${amount} por esa entrada.`,
  all: `${PASS_TERMS_PREFIX} te devolvemos lo que no se te haya devuelto del pase y deja de valer.`,
  none: 'Sin devoluciones, aunque una edición se cancele o no se realice.',
} as const;
