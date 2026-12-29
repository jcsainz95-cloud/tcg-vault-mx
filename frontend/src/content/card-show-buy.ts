/**
 * Textos de `/card-show/comprar` y `/card-show/boletos` (§CARDSHOW-BOLETOS §2, §3, §5). Solo español, fuera de
 * `messages/*.json` como el resto de `/card-show`. Sin precios aquí: salen del servidor.
 * ⛔ Nunca «gratis», «IVA», «confirma tu correo» ni casilla de avisos o publicidad.
 */
export const BUY_COPY = {
  back: 'Volver al Card Show',
  title: 'Elige tus boletos',
  /** §CARDSHOW-BOLETOS §11, literales del contrato. */
  previewOk: 'Compra de prueba: se cobra de verdad.',
  previewBad: 'Tu liga de prueba no sirve. Genera otra en el panel.',
  loading: 'Cargando precios…',
  loadError: 'No pudimos cargar los precios. Revisa tu conexión e inténtalo de nuevo.',
  retry: 'Reintentar',
  productLegend: '¿Qué vas a comprar?',
  day: 'Boleto del día',
  dayHint: 'Un boleto por persona, por día',
  pass: (year: number) => `Pase anual ${year}`,
  passHint: (entries: number) => `${entries} entradas, una por edición`,
  oneKind: 'Los boletos del día y el Pase anual se compran por separado.',
  each: (price: string) => `${price} por boleto`,
  eachPass: (price: string) => `${price} por pase`,
  early: 'Early Bird',
  dayPrice: 'Precio del día',
  minors: 'A los niños menores de 12 años no se les cobra',
  person: (n: number) => `Persona ${n}`,
  firstName: 'Nombre',
  lastName: 'Apellido',
  isMinor: 'Es menor de edad (de 12 a 17 años)',
  guardian: 'Autorizo su entrada: soy su madre, padre o tutor, o tengo su permiso.',
  days: '¿Qué día o días?',
  dayLeft: (n: number) => (n === 1 ? 'Queda 1 lugar' : `Quedan ${n} lugares`),
  daySoldOut: 'Agotado',
  dayClosed: 'Venta cerrada',
  addPerson: 'Agregar otra persona',
  removePerson: (n: number) => `Quitar persona ${n}`,
  maxTickets: (n: number) => `Máximo ${n} boletos por compra.`,
  maxPasses: (n: number) => `Máximo ${n} pases por compra.`,
  payerTitle: 'Quien paga',
  payerLegend: '¿Quién paga?',
  payerIs: (name: string) => `Soy ${name}`,
  payerOther: 'Soy otra persona',
  phone: 'Celular (10 dígitos)',
  email: 'Correo',
  emailHint: 'Aquí te llegan los códigos QR.',
  consentLead: 'Acepto el',
  privacy: 'aviso de privacidad',
  consentAnd: 'y este texto:',
  dayRefunds: 'Sin devoluciones, salvo que el evento se cancele',
  summary: 'Tu compra',
  total: 'Total',
  noTotal: 'Elige al menos un día.',
  goPay: (total: string) => `Continuar al pago · ${total}`,
  goPayNoTotal: 'Continuar al pago',
  sending: 'Apartando…',
  errors: {
    firstName: 'Escribe el nombre (solo letras).',
    lastName: 'Escribe el apellido (solo letras).',
    guardian: 'Falta tu autorización para esta persona menor de edad.',
    days: 'Elige al menos un día para esta persona.',
    payer: 'Quien paga debe ser mayor de edad.',
    phone: 'Escribe tu celular a 10 dígitos.',
    email: 'Escribe un correo válido.',
    consent: 'Marca la casilla para continuar.',
    tooMany: (n: number) => `Máximo ${n} por compra. Quita alguno para continuar.`,
    summary: 'Revisa los campos marcados.',
  },
  server: {
    totalChanged: (total: string) => `El precio cambió. El total ahora es ${total}. Revísalo y confirma.`,
    confirmTotal: (total: string) => `Confirmar y pagar ${total}`,
    termsChanged: 'Cambiaron las condiciones de devolución. Léelas y acéptalas de nuevo.',
    soldOut: (day: string | null, left: number | null) => {
      const where = day ? ` para el ${day}` : '';
      if (left === null) return `Ya no hay lugares suficientes${where}. Cambia tu selección.`;
      if (left === 0) return `Se agotaron los lugares${where}.`;
      return `No alcanzan los lugares${where}: ${left === 1 ? 'queda 1' : `quedan ${left}`}. Cambia tu selección.`;
    },
    /** Literal del anexo §12.1 b): `409 CS_SOLD_OUT` con `pending`; sustituye a `soldOut`. Los pases no llevan día. */
    pending: (day: string | null) =>
      `Por ahora no quedan lugares${day ? ` para el ${day}` : ''}: hay compras sin terminar de pagar. Inténtalo en unos minutos. No se te cobró y lo que escribiste sigue aquí.`,
    dayClosed: (day: string | null) => `La venta ${day ? `del ${day}` : 'de ese día'} ya cerró. Elige otro día.`,
    formExpired: 'El formulario caducó. Toca el botón otra vez; lo que escribiste sigue aquí.',
    tooMany: (minutes: number) => `Hiciste muchos intentos. Espera ${minutes === 1 ? '1 minuto' : `${minutes} minutos`} e inténtalo de nuevo.`,
    /** Literal del anexo §12.1 a): `409 CS_ACCOUNT_LIMIT` (5 por correo; boletos y pases cuentan aparte). */
    accountLimit: (kind: 'day' | 'pass') =>
      `Con ese correo se pueden tener máximo 5 ${kind === 'pass' ? 'pases' : 'boletos'} y con esta compra te pasarías. Si llevas más de uno, quita alguno; si dejaste un pago sin terminar, espera hasta 1 hora. Lo que escribiste sigue aquí.`,
    unavailable: 'No pudimos abrir el pago. Toca «Reintentar»; no se te cobra dos veces.',
    network: 'No hay conexión con la tienda. Toca «Reintentar»; no se te cobra dos veces.',
    conflict: 'Tu compra cambió. Toca el botón otra vez.',
    closedNoCharge: 'Esa compra se cerró sin cobrarte.',
    startOver: 'Empezar otra compra',
    invalid: 'Hay un dato que no pudimos aceptar. Revísalo e inténtalo de nuevo.',
  },
  pay: {
    title: 'Paga con tarjeta',
    order: (n: string) => `Compra ${n}`,
    hold: (clock: string) => `Te apartamos tu lugar. Tienes ${clock} para pagar.`,
    holdExpired: 'Se acabó el tiempo del apartado. Toca «Empezar otra compra».',
    holdRule: 'Si el tiempo se vence sin pagar, tu lugar se libera.',
    /** Literal del anexo §12.1: sustituye a `hold` y `holdRule` en la compra sin apartado (`placeOnPayment`). */
    onPayment: 'Hay muchas compras en curso: tu lugar queda asegurado hasta que se confirme tu pago. Si se agota antes, te devolvemos todo.',
    button: (total: string) => `Pagar ${total}`,
    settleNotice: 'Tus códigos QR aparecen cuando el pago queda confirmado.',
  },
} as const;

export const TICKETS_COPY = {
  title: 'Mis boletos',
  loading: 'Buscando tus boletos…',
  badLink: 'Esta liga no sirve. Ábrela tal como te llegó en el correo.',
  loadError: 'No pudimos cargar tus boletos. Revisa tu conexión e inténtalo de nuevo.',
  retry: 'Reintentar',
  refresh: 'Volver a consultar',
  order: (n: string) => `Compra ${n}`,
  pending: 'Pago pendiente. Todavía no confirmamos tu pago; esta página vuelve a consultar sola.',
  pendingStopped: 'Tu pago sigue pendiente. Vuelve más tarde con esta misma liga o toca «Volver a consultar».',
  expired: 'Esta compra venció y no tiene boletos.',
  /** Literal del anexo §12.1: `autoRefund` (pago no honrado, cualquier causa: texto único, sin motivo). */
  autoRefund: 'Recibimos tu pago, pero no pudimos completar tu compra: no se emitieron boletos ni pases. Te devolvemos todo; tu banco puede tardar unos días en reflejarlo.',
  cancelled: 'Esta compra se canceló. No tiene boletos.',
  refunded: 'Esta compra se reembolsó. Sus boletos ya no sirven.',
  disputed: 'Esta compra está en aclaración con el banco. Sus boletos no sirven.',
  unknown: 'Esta compra no está disponible.',
  show: 'Enseña este código en la entrada.',
  /** Literal de `docs/DECISIONES.md` (E2b-2, CSB-38). */
  unreadable: 'Si tu QR no se lee en la puerta, di tu nombre o tu número de compra.',
  keep: 'Guarda esta liga: con ella vuelves a ver tus códigos.',
  sentTo: (email: string) => `Comprado con el correo ${email}.`,
  pass: 'Pase anual',
  used: (used: number, entries: number) => `Usadas ${used} de ${entries}`,
  qrAlt: (label: string, what: string) => `Código QR de ${label}, ${what}`,
  voidTicket: 'No válido',
  /** «Qué sigue» tras pagar (EV §5). El contacto es el de la página; sin él no se escribe ninguno. */
  next: {
    title: 'Qué sigue',
    mail: 'Revisa tu correo (y la carpeta de spam): ahí llegan tus códigos QR.',
    forward: (isPass: boolean) => (isPass ? 'Reenvía a cada quien su pase.' : 'Reenvía a cada quien sus boletos: hay un QR por persona y por día.'),
    door: 'Enseña el QR en la puerta.',
    help: '¿Necesitas ayuda?',
    whatsapp: 'Escríbenos por WhatsApp',
  },
} as const;
