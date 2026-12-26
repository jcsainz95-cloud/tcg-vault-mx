import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { ConsoleBuyRefOf } from '../pricing/buy-reference';
import { Prisma, Role } from '@prisma/client';
import sharp from 'sharp';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { FxService } from '../pricing/fx.service';
import { InventoryService } from '../inventory/inventory.service';
import { BuylistService } from '../buylist/buylist.service';
import { BatchInventoryItemInput } from '../inventory/dto/inventory.dto';
import { PHOTO_MAX_COPIES_DEFAULT, StockGroup, countStockGroups, readPhotoCap } from '../inventory/photo-stock';
import { dayMx } from '../spend-alerts/spend-alerts.service';
import { isYmd, mxDayStart, mxDaysRange, nextYmd, prevYmd } from '../spend-alerts/mx-day';
import { PATTERN_FINISH } from '../../common/variant-product';
import { PhotoConfigService, PhotoSettings } from './photo-config.service';
import { PhotoCounterService } from './photo-counter.service';
import { PhotoMatchService, MatchOutcome } from './photo-match.service';
import { PHOTO_ERROR_STORE, PhotoErrorStore } from './photo-error-store';
import { PSA_CLIENT, PsaClient, PsaCert } from './psa.client';
import { lookupSealedBarcode, normalizeUpc } from './sealed-barcode';
import { VISION_PROVIDER, VisionProvider, VisionUnavailableError } from './vision.provider';
import {
  AiRead,
  Candidate,
  PHOTO_CACHE_MS,
  PHOTO_MAX_SIDE,
  PHOTO_RATE_PER_MIN,
  PhotoKind,
  PhotoMode,
  PhotoSource,
  PhotoStatus,
  CandidateStock,
  CandidateVersion,
  RetakeReason,
  StoredResult,
  parseAiRead,
  photoCostFromMarket,
  readView,
  PatternOption,
} from './photo.types';

export interface RecognizeInput {
  image: Buffer;
  clientShotId: string;
  mode: PhotoMode;
  kindHint?: PhotoKind;
  barcode?: string;
  certNumber?: string;
}

export interface RecognizeResponse {
  shotId: string;
  status: PhotoStatus;
  kind: PhotoKind;
  source: PhotoSource;
  read: StoredResult['read'];
  candidates: Candidate[];
  retakeReason?: RetakeReason;
}

interface Processed {
  stored: StoredResult;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
}

const POLL_MS = 250;
const POLL_MAX_MS = 25_000;

/** Siguiente medianoche de `America/Mexico_City` (ISO UTC) — `resetAt` del tope diario. */
function nextMxMidnightIso(now: Date): string {
  return mxDayStart(nextYmd(dayMx(now))).toISOString();
}

@Injectable()
export class PhotoService {
  private readonly logger = new Logger(PhotoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: PhotoConfigService,
    private readonly counters: PhotoCounterService,
    private readonly match: PhotoMatchService,
    private readonly fx: FxService,
    private readonly inventory: InventoryService,
    private readonly buylist: BuylistService,
    @Inject(VISION_PROVIDER) private readonly vision: VisionProvider,
    @Inject(PSA_CLIENT) private readonly psa: PsaClient,
    @Inject(PHOTO_ERROR_STORE) private readonly errorStore: PhotoErrorStore,
  ) {}

  /** FT-26: lado largo ≤ 1280, JPEG q80, re-codificado (sin EXIF/GPS ni ningún metadato). Imagen que no es JPEG legible ⇒ 400. */
  async reduceImage(buf: Buffer): Promise<Buffer> {
    try {
      const meta = await sharp(buf).metadata();
      if (meta.format !== 'jpeg') throw new Error('not jpeg');
      return await sharp(buf)
        .rotate()
        .resize({ width: PHOTO_MAX_SIDE, height: PHOTO_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
    } catch {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid image', { field: 'image' });
    }
  }

  // ------------------------------------------------------------------------------------------ reconocimiento

  async recognize(user: { id: string; role: Role }, input: RecognizeInput): Promise<RecognizeResponse> {
    const now = new Date();
    // FT-28: 30 solicitudes/min por usuario (cubo por minuto, atómico).
    const minute = Math.floor(now.getTime() / 60_000);
    if (!(await this.counters.take(`rate:${user.id}:${minute}`, PHOTO_RATE_PER_MIN))) {
      const retryAfterSeconds = Math.max(1, 60 - Math.floor((now.getTime() % 60_000) / 1000));
      throw new BusinessException('PHOTO_RATE', HttpStatus.TOO_MANY_REQUESTS, 'too many photos per minute', { retryAfterSeconds });
    }
    if (Math.random() < 0.02) void this.counters.sweep().catch(() => undefined);

    // FT-35/36: caché por `clientShotId` (24 h) y reclamo de la carrera.
    const claimed = await this.claimOrCached(user, input);
    if ('cached' in claimed) return this.respond(user.role, input.mode, input.clientShotId, claimed.cached);
    const rowId = claimed.rowId;

    const settings = await this.config.get();
    const day = dayMx(now);
    const userKey = `user:${user.id}:${day}`;
    const globalKey = `global:${day}`;
    const dropClaim = () => this.prisma.photoRecognition.deleteMany({ where: { id: rowId, status: 'processing' } });

    if (!(await this.counters.take(userKey, settings.photo_daily_cap_user))) {
      await dropClaim();
      throw new BusinessException('PHOTO_DAILY_CAP', HttpStatus.TOO_MANY_REQUESTS, 'daily photo cap reached', { scope: 'user', resetAt: nextMxMidnightIso(now) });
    }
    if (!(await this.counters.take(globalKey, settings.photo_daily_cap_global))) {
      await this.counters.release(userKey);
      await dropClaim();
      throw new BusinessException('PHOTO_DAILY_CAP', HttpStatus.TOO_MANY_REQUESTS, 'daily photo cap reached', { scope: 'global', resetAt: nextMxMidnightIso(now) });
    }

    let reduced: Buffer;
    let processed: Processed;
    try {
      reduced = await this.reduceImage(input.image);
      processed = await this.process(input, reduced, settings);
    } catch (e) {
      // Nada se gastó o el proveedor cayó: el lugar del tope se devuelve y el reclamo se suelta para que el reintento del cliente (FT-33) sirva.
      await this.counters.release(userKey);
      await this.counters.release(globalKey);
      await dropClaim();
      if (e instanceof VisionUnavailableError) {
        throw new BusinessException('RECOGNIZER_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE, 'recognizer unavailable, retry later');
      }
      throw e;
    }

    const cost = await this.costOf(processed.inputTokens, processed.outputTokens, settings);
    await this.prisma.photoRecognition.update({
      where: { id: rowId },
      data: {
        status: processed.stored.status,
        kind: processed.stored.kind,
        source: processed.stored.source,
        model: processed.model,
        inputTokens: processed.inputTokens,
        outputTokens: processed.outputTokens,
        costMicroUsd: cost.costMicroUsd,
        costCentsMxn: cost.costCentsMxn,
        resultJson: processed.stored as unknown as Prisma.InputJsonValue,
      },
    });
    if (cost.costCentsMxn > 0) await this.warnIfCostAlert(settings);

    // FT-27: tras el SEGUNDO fallo seguido del usuario, la imagen reducida se guarda (privada, 7 días) para calibrar.
    if ((processed.stored.status === 'retake' || processed.stored.status === 'not_found') && this.errorStore.enabled) {
      const prev = await this.prisma.photoRecognition.findFirst({
        where: { userId: user.id, id: { not: rowId }, createdAt: { gte: new Date(now.getTime() - 10 * 60_000) } },
        orderBy: { createdAt: 'desc' },
        select: { status: true },
      });
      if (prev && (prev.status === 'retake' || prev.status === 'not_found')) await this.errorStore.keep(reduced);
    }
    return this.respond(user.role, input.mode, input.clientShotId, processed.stored);
  }

  /** Devuelve la respuesta cacheada o reclama la fila `processing` (UNIQUE userId+clientShotId). */
  private async claimOrCached(user: { id: string }, input: RecognizeInput): Promise<{ cached: StoredResult } | { rowId: string }> {
    const deadline = Date.now() + POLL_MAX_MS;
    for (;;) {
      const existing = await this.prisma.photoRecognition.findUnique({
        where: { userId_clientShotId: { userId: user.id, clientShotId: input.clientShotId } },
      });
      if (existing) {
        const age = Date.now() - existing.createdAt.getTime();
        if (existing.status !== 'processing' && existing.resultJson != null && age < PHOTO_CACHE_MS) {
          return { cached: existing.resultJson as unknown as StoredResult };
        }
        if (existing.status === 'processing' && age < 60_000) {
          if (Date.now() > deadline) throw BusinessException.conflict('CONFLICT', 'photo is being processed; retry');
          await new Promise((r) => setTimeout(r, POLL_MS));
          continue;
        }
        // Caché vencida (o reclamo huérfano): se reemplaza.
        await this.prisma.photoRecognition.deleteMany({ where: { id: existing.id } });
      }
      try {
        const row = await this.prisma.photoRecognition.create({
          data: { userId: user.id, clientShotId: input.clientShotId, mode: input.mode, kind: input.kindHint ?? 'single', source: 'ai', status: 'processing' },
        });
        return { rowId: row.id };
      } catch (e) {
        if ((e as { code?: string })?.code === 'P2002') continue; // otra solicitud ganó: se lee su resultado
        throw e;
      }
    }
  }

  // --------------------------------------------------------------------------------------------- el trabajo

  private async process(input: RecognizeInput, reduced: Buffer, settings: PhotoSettings): Promise<Processed> {
    const hint = input.kindHint;
    const barcode = input.barcode ? normalizeUpc(input.barcode) : null;
    const done = (stored: StoredResult, extra: Partial<Processed> = {}): Processed => ({ stored, model: null, inputTokens: 0, outputTokens: 0, ...extra });

    // FT-19: sellado por código de barras, sin IA.
    if (barcode && (hint == null || hint === 'sealed')) {
      const hit = await lookupSealedBarcode(this.prisma, barcode);
      const cand = hit ? await this.match.sealedByProductId(hit.sealedProductId) : null;
      if (cand) return done({ status: 'matched', kind: 'sealed', source: 'barcode', read: null, candidates: [cand], barcode });
    }

    // FT-18: slab con número de certificado tecleado + token de PSA ⇒ la API de PSA es la verdad.
    if ((hint == null || hint === 'slab') && input.certNumber) {
      const viaPsa = await this.tryPsa(input.certNumber, settings);
      if (viaPsa) return done(viaPsa);
    }

    if (!this.vision.enabled) {
      // FT-13: sin llave el camino de IA está apagado; responde lo que resolvieron los caminos gratis (nada).
      return done({ status: 'not_found', kind: hint ?? 'single', source: barcode ? 'barcode' : 'printed_number', read: null, candidates: [], ...(barcode ? { barcode } : {}) });
    }

    // FT-14: IA con salida validada; JSON inválido ⇒ 1 reintento; segundo fallo ⇒ retake (no 500).
    let inTok = 0;
    let outTok = 0;
    let model: string | null = null;
    let read: AiRead | null = null;
    for (let attempt = 0; attempt < 2 && read == null; attempt++) {
      const r = await this.vision.call({ imageJpeg: reduced, kindHint: hint });
      inTok += r.inputTokens;
      outTok += r.outputTokens;
      model = r.model;
      read = parseAiRead(r.text);
    }
    const acc = { model, inputTokens: inTok, outputTokens: outTok };
    if (read == null) {
      return done({ status: 'retake', kind: hint ?? 'single', source: 'ai', read: null, candidates: [], retakeReason: 'blur' }, acc);
    }

    // FT-17(b): ilegible o confianza baja ⇒ repetir.
    const kind: PhotoKind = hint ?? (read.kind === 'other' ? 'single' : read.kind);
    if (!read.legible || read.confidence < settings.photo_retake_confidence || (read.kind === 'other' && hint == null)) {
      const reason: RetakeReason = read.kind === 'other' && hint == null && read.legible ? 'not_a_card' : read.problem ?? 'blur';
      return done({ status: 'retake', kind, source: 'ai', read: readView(read), candidates: [], retakeReason: reason }, acc);
    }

    const withBarcode = barcode ? { barcode } : {};
    if (kind === 'sealed') {
      const m = await this.match.matchSealed(read, settings.photo_match_confidence);
      return done({ status: m.status, kind, source: 'ai', read: readView(read), candidates: m.candidates, ...withBarcode }, acc);
    }
    if (kind === 'slab') {
      // PSA con el certificado que leyó la IA (si el operador no lo tecleó).
      if (read.certNumber && (read.gradeCompany == null || read.gradeCompany === 'PSA')) {
        const viaPsa = await this.tryPsa(read.certNumber, settings);
        if (viaPsa) return done(viaPsa, acc);
      }
      const m = await this.match.matchCard(read, settings.photo_match_confidence, { slab: true });
      const company = read.gradeCompany === 'PSA' || read.gradeCompany === 'CGC' ? read.gradeCompany : undefined;
      const candidates = m.candidates.map((c) => this.asSlab(c, read as AiRead, company, input.certNumber));
      return done({ status: m.status, kind, source: 'ai', read: readView(read), candidates }, acc);
    }
    const m = await this.match.matchCard(read, settings.photo_match_confidence);
    return done({ status: m.status, kind: 'single', source: 'ai', read: readView(read), candidates: m.candidates }, acc);
  }

  private asSlab(c: Candidate, read: AiRead, company: 'PSA' | 'CGC' | undefined, typedCert?: string): Candidate {
    // El certificado tecleado por el operador manda sobre el leído por la IA; solo si cumple el formato (6-12 dígitos).
    const typed = typedCert?.replace(/\D/g, '');
    const cert = typed && /^\d{6,12}$/.test(typed) ? typed : read.certNumber;
    return {
      ...c,
      kind: 'slab',
      ...(cert ? { cert } : {}),
      ...(company ? { gradingCompany: company } : {}),
      ...(read.grade ? { gradeValue: read.grade } : {}),
    };
  }

  /** FT-18/FT-39: consulta a PSA con contador diario atómico; sin llave, sin cuota o sin respuesta ⇒ `null` (cae a IA SIN error). */
  private async tryPsa(certRaw: string, settings: PhotoSettings): Promise<StoredResult | null> {
    const cert = certRaw.replace(/\D/g, '');
    if (!this.psa.enabled || !/^\d{6,12}$/.test(cert)) return null;
    const key = `psa:${dayMx(new Date())}`;
    if (!(await this.counters.take(key, settings.photo_psa_daily_cap))) return null;
    // La cuota de PSA se cobra por consulta (con o sin dato): el lugar NO se devuelve si PSA no contesta.
    const c: PsaCert | null = await this.psa.lookup(cert);
    if (!c) return null;
    const japanese = /japan/i.test(c.brand);
    const read: AiRead = {
      name: c.subject,
      number: c.cardNumber,
      printedTotal: null,
      setHint: c.brand.replace(/pokemon( game)?/i, '').replace(/\b(japanese|english)\b/gi, '').trim() || null,
      language: japanese ? 'ja' : 'en',
      finish: null,
      stamp: null,
      kind: 'slab',
      certNumber: cert,
      gradeCompany: 'PSA',
      grade: c.grade,
      legible: true,
      confidence: 95,
      problem: null,
    };
    const m: MatchOutcome = await this.match.matchCard(read, settings.photo_match_confidence, { slab: true, authoritative: true });
    return {
      status: m.status,
      kind: 'slab',
      source: 'psa_cert',
      read: readView(read),
      candidates: m.candidates.map((x) => this.asSlab(x, read, 'PSA')),
    };
  }

  // ----------------------------------------------------------------------------------- respuesta por rol

  /**
   * Arma la respuesta. El dinero (`prefill`) NUNCA se guarda en la caché: se calcula aquí, solo para `super_admin` en modo `alta`
   * (FT-A1: el operador y el modo `quote` no reciben `prefill`).
   */
  private async respond(role: Role, mode: PhotoMode, shotId: string, s: StoredResult): Promise<RecognizeResponse> {
    const wantMoney = role === 'super_admin' && mode === 'alta';
    // §FOTO-STOCK: `versions[]` viaja en `alta` y `quote` (cotizador) a ambos roles; el dinero solo al súper-admin en `alta` (FT-22/FT-A1).
    const wantVersions = (mode === 'alta' || mode === 'quote') && (role === 'super_admin' || role === 'vault_operator');
    // §FOTO-STOCK FS-4: UNA consulta agrupada de existencias para TODAS las cartas de la respuesta; si falla ⇒ `stock:null` (FS-10).
    const stockCardIds = [...new Set(s.candidates.filter((c) => c.kind === 'single' && c.cardId).map((c) => c.cardId as string))];
    const stockInfo = await this.loadStock(stockCardIds);
    // §CONSOLAS-ANCLA: una lectura de evidencia para todos los `prefill` de la respuesta.
    const buyRefOf = wantMoney ? await this.inventory.photoBuyRefs([...new Set(s.candidates.flatMap((c) => (c.cardId ? [c.cardId] : [])))]) : undefined;
    const candidates: Candidate[] = [];
    for (const c of s.candidates) {
      const { prefill: _drop, versions: _dropV, patternOptions: _dropP, reverseNormal: _dropR, stock: _dropS, ...base } = c;
      // §BALL (CB-3): `patternOptions`/`reverseNormal` no son dinero ⇒ van en `alta` y `quote` a todo rol; nunca se cachean (se derivan del catálogo al responder).
      const isSingle = base.kind === 'single' && !!base.cardId;
      const clean: Candidate = isSingle ? { ...base, ...(await this.patternInfoOf(base.cardId as string)) } : base;
      const versions = wantVersions && isSingle ? await this.versionsOf(clean, wantMoney, stockInfo?.groups ?? null, buyRefOf) : undefined;
      if (!wantVersions && !isSingle) {
        candidates.push(clean);
        continue;
      }
      candidates.push({
        ...clean,
        ...(wantVersions && wantMoney ? { prefill: await this.prefillOf(clean, buyRefOf) } : {}),
        ...(versions ? { versions } : {}),
        ...(isSingle ? { stock: this.stockOf(stockInfo, clean.cardId as string, versions ?? []) } : {}),
      });
    }
    return {
      shotId,
      status: s.status,
      kind: s.kind,
      source: s.source,
      read: s.read,
      candidates,
      ...(s.retakeReason ? { retakeReason: s.retakeReason } : {}),
    };
  }

  /** §FOTO-STOCK: una consulta agrupada + el tope vigente. `null` ante cualquier fallo (la UI dice «Existencias no disponibles»). */
  private async loadStock(cardIds: string[]): Promise<{ groups: StockGroup[]; cap: number } | null> {
    if (cardIds.length === 0) return { groups: [], cap: PHOTO_MAX_COPIES_DEFAULT };
    try {
      const [groups, cap] = await Promise.all([countStockGroups(this.prisma, cardIds), readPhotoCap(this.prisma)]);
      return { groups, cap };
    } catch (e) {
      this.logger.warn(`photo stock count failed: ${(e as Error)?.message ?? 'error'}`);
      return null;
    }
  }

  private stockOf(info: { groups: StockGroup[]; cap: number } | null, cardId: string, versions: CandidateVersion[]): CandidateStock | null {
    if (!info) return null;
    const mine = info.groups.filter((g) => g.cardId === cardId);
    const stampOf = (g: StockGroup): string | null => versions.find((v) => (v.cardProductId ?? null) === g.cardProductId && v.language === g.language && v.finish === g.finish)?.stampType ?? null;
    return {
      total: mine.reduce((a, g) => a + g.count, 0),
      cap: info.cap,
      byVersion: mine
        .map((g) => ({ language: g.language, stampType: stampOf(g), finish: g.finish, cardProductId: g.cardProductId, count: g.count }))
        .sort((a, b) => (a.language < b.language ? -1 : a.language > b.language ? 1 : a.finish < b.finish ? -1 : a.finish > b.finish ? 1 : (a.cardProductId ?? 0) - (b.cardProductId ?? 0))),
    };
  }

  /** §BALL (CB-3): patrones de la carta (orden `code`) y si la «Reverse normal» existe (`reverse_holo ∈ availableFinishes`). Sin dinero. */
  private async patternInfoOf(cardId: string): Promise<{ patternOptions: PatternOption[]; reverseNormal: boolean }> {
    const [card, patterns] = await Promise.all([
      this.prisma.card.findUnique({ where: { id: cardId }, select: { availableFinishes: true } }),
      this.inventory.patternVersionsOf(cardId),
    ]);
    const patternOptions = patterns
      .map((p) => ({ code: p.code, label: p.label, cardProductId: p.productId }))
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.cardProductId - b.cardProductId));
    return { patternOptions, reverseNormal: (card?.availableFinishes ?? []).includes(PATTERN_FINISH) };
  }

  /** FT-22: versiones (idioma × liga × acabado) del catálogo con mercado y 70 % (misma función que `prefill`). Nunca se cachea. */
  private async versionsOf(c: Candidate, withMoney: boolean, stock: StockGroup[] | null, buyRefOf?: ConsoleBuyRefOf): Promise<CandidateVersion[]> {
    const cnt = (cardProductId: number | null, language: string, finish: string): { stockCount?: number } =>
      stock ? { stockCount: stock.filter((g) => g.cardId === c.cardId && g.cardProductId === cardProductId && g.language === language && g.finish === finish).reduce((a, g) => a + g.count, 0) } : {};
    const card = await this.prisma.card.findUnique({
      where: { id: c.cardId as string },
      select: { availableFinishes: true, cardProducts: { where: { kind: 'stamped' }, select: { tcgplayerProductId: true, stampType: true, finishes: true } } },
    });
    if (!card) return [];
    const combos: Array<{ stampType: string | null; cardProductId?: number; finishes: string[] }> = [
      { stampType: null, finishes: card.availableFinishes },
      ...card.cardProducts
        .filter((p) => p.stampType != null)
        .map((p) => ({ stampType: p.stampType as string, cardProductId: p.tcgplayerProductId, finishes: p.finishes.length ? p.finishes : card.availableFinishes })),
    ];
    const out: CandidateVersion[] = [];
    // §BALL: cada patrón de reverse de la carta es una versión propia (acabado reverse_holo), con SU mercado y SU «te pagamos». Sin Holofoil inventado.
    const patterns = await this.inventory.patternVersionsOf(c.cardId as string);
    for (const k of combos) {
      for (const language of ['en', 'es'] as const) {
        for (const finish of k.finishes) {
          const p = withMoney ? await this.prefillOf({ ...c, language, finish, stampType: k.stampType, cardProductId: k.cardProductId }, buyRefOf) : {};
          out.push({ language, stampType: k.stampType, finish, ...(k.cardProductId != null ? { cardProductId: k.cardProductId } : {}), ...p, ...cnt(k.cardProductId ?? null, language, finish) });
        }
      }
    }
    for (const pv of patterns) {
      for (const language of ['en', 'es'] as const) {
        const p = withMoney ? await this.prefillOf({ ...c, language, finish: pv.finish, stampType: null, cardProductId: pv.productId }, buyRefOf) : {};
        out.push({ language, stampType: null, pattern: { code: pv.code, label: pv.label }, finish: pv.finish, cardProductId: pv.productId, ...p, ...cnt(pv.productId, language, pv.finish) });
      }
    }
    return out;
  }

  private async prefillOf(c: Candidate, buyRefOf?: ConsoleBuyRefOf): Promise<{ marketCents: number | null; buySuggestedCents: number | null }> {
    const line: BatchInventoryItemInput = {
      productType: c.kind === 'slab' ? 'graded' : c.kind === 'sealed' ? 'sealed' : 'raw',
      acquisitionType: 'compra',
      ...(c.cardId ? { cardId: c.cardId } : {}),
      ...(c.sealedProductId ? { sealedProductId: c.sealedProductId } : {}),
      ...(c.kind === 'single' ? { finish: c.finish as BatchInventoryItemInput['finish'], language: c.language, rawCondition: 'NM' as const } : {}),
      ...(c.cardProductId != null ? { cardProductId: c.cardProductId } : {}),
      ...(c.kind === 'slab' && c.gradingCompany && c.gradeValue ? { gradingCompany: c.gradingCompany, gradeValue: c.gradeValue } : {}),
    } as BatchInventoryItemInput;
    // §CONSOLAS-ANCLA: sin precio comprobado el mercado sigue visible y la compra va `null`.
    const { marketCents, basisCents } = await this.inventory.photoBuyBasisOfLine(line, buyRefOf);
    return { marketCents, buySuggestedCents: basisCents == null ? null : photoCostFromMarket(basisCents) };
  }

  // ------------------------------------------------------------------------------------------------ costo

  /** FT-29: tokens → micro-USD (`ConfigSetting`, redondeo arriba) → centavos MXN con el tipo de cambio de la tienda (arriba). */
  async costOf(inputTokens: number, outputTokens: number, s: PhotoSettings): Promise<{ costMicroUsd: number; costCentsMxn: number }> {
    if (inputTokens === 0 && outputTokens === 0) return { costMicroUsd: 0, costCentsMxn: 0 };
    // USD por millón de tokens × tokens = micro-USD exactos.
    const costMicroUsd = Math.ceil(inputTokens * s.photo_price_in_usd_per_mtok + outputTokens * s.photo_price_out_usd_per_mtok - 1e-9);
    let rate = 0;
    try {
      rate = (await this.fx.getCurrent()).rate;
    } catch {
      rate = 0;
    }
    if (!(rate > 0)) {
      // FT-30: último tipo de cambio conocido (cualquier fila `FxRate`, la más reciente).
      try {
        const last = await this.prisma.fxRate.findFirst({ orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }], select: { rate: true } });
        rate = last ? Number(last.rate) : 0;
      } catch {
        rate = 0;
      }
    }
    if (!(rate > 0)) {
      // Nunca hubo tipo de cambio: queda `costMicroUsd > 0` con 0 ¢ y `usage` lo marca `costUnknown` (no se afirma que costó 0).
      this.logger.warn('photo: sin tipo de cambio conocido para costear; se registra el costo en USD y 0 centavos (costo desconocido)');
      return { costMicroUsd, costCentsMxn: 0 };
    }
    return { costMicroUsd, costCentsMxn: Math.ceil((costMicroUsd * rate) / 10_000 - 1e-9) };
  }

  private async warnIfCostAlert(s: PhotoSettings): Promise<void> {
    const today = await this.todayCostCents();
    if (today > s.photo_cost_alert_cents) this.logger.warn(`photo: el costo de hoy (${today} centavos) pasó el umbral (${s.photo_cost_alert_cents}); el servicio sigue`);
  }

  private async todayCostCents(): Promise<number> {
    const d = dayMx(new Date());
    const range = mxDaysRange(d, d);
    const agg = await this.prisma.photoRecognition.aggregate({ where: { createdAt: { gte: range.gte, lt: range.lt } }, _sum: { costCentsMxn: true } });
    return agg._sum.costCentsMxn ?? 0;
  }

  // --------------------------------------------------------------------------------------------- cotizador

  /** FT-24/FT-10/FT-11: oferta de la buylist (MISMO motor que `POST /buylist/quote`); solo lectura. `trace` solo para `super_admin`. */
  async quote(role: Role, dto: QuoteInput): Promise<QuoteResponse> {
    if (dto.kind !== 'single' || !dto.cardId) return { status: 'no_offer', offerCents: null, reason: 'not_bought' };
    let payload: Awaited<ReturnType<BuylistService['publicQuote']>>;
    try {
      payload = await this.buylist.publicQuote(dto.cardId, 'raw', dto.condition, dto.finish, dto.cardProductId, dto.language);
    } catch (e) {
      const code = (e as BusinessException)?.code;
      if (e instanceof BusinessException && (code === 'LANGUAGE_NOT_ELIGIBLE' || code === 'LANGUAGE_NOT_AVAILABLE')) {
        return { status: 'no_offer', offerCents: null, reason: 'language_not_bought' };
      }
      throw e;
    }
    const offer = payload.quote.quotedPriceCents;
    if (payload.quote.status !== 'cotizada' || offer == null) return { status: 'pending_price', offerCents: null, reason: 'precio_pendiente' };
    if (role !== 'super_admin') return { status: 'offer', offerCents: offer };
    const b = payload.breakdown;
    const market = b?.marketMxnCents ?? (payload.referencePrice.status === 'priced' ? payload.referencePrice.priceMxnCents : null);
    const adjusted = b?.adjustedMarketCents ?? market;
    return {
      status: 'offer',
      offerCents: offer,
      trace: {
        marketMxnCents: market,
        languagePenalty: { pct: b?.languagePenalty?.pct ?? 0, cents: b?.languagePenalty?.cents ?? 0 },
        adjustedMarketCents: adjusted,
        curvePct: b?.curveBp != null ? b.curveBp / 100 : adjusted ? Math.round((offer / adjusted) * 10_000) / 100 : null,
        finalOfferCents: b?.finalOfferCents ?? offer,
      },
    };
  }

  // ------------------------------------------------------------------------------------------------- usage

  /** FT-30: consumo por día (zona MX). `Σ costCentsMxn` exacta de `PhotoRecognition` del rango (FT-A10). */
  async usage(fromRaw?: string, toRaw?: string): Promise<UsageResponse> {
    const today = dayMx(new Date());
    const to = toRaw ?? today;
    const from = fromRaw ?? prevYmd(prevYmd(to));
    for (const v of [fromRaw, toRaw]) {
      if (v != null && !isYmd(v)) throw BusinessException.badRequest('VALIDATION_ERROR', 'from/to must be YYYY-MM-DD', { field: v === fromRaw ? 'from' : 'to' });
    }
    if (from > to) throw BusinessException.badRequest('VALIDATION_ERROR', 'from must not be after to', { field: 'from' });
    const range = mxDaysRange(from, to);
    if (range.lt.getTime() - range.gte.getTime() > 93 * 86_400_000) throw BusinessException.badRequest('VALIDATION_ERROR', 'range too long (max 92 days)', { field: 'to' });
    const rows = await this.prisma.photoRecognition.findMany({
      where: { createdAt: { gte: range.gte, lt: range.lt }, status: { not: 'processing' } },
      select: { createdAt: true, kind: true, source: true, status: true, inputTokens: true, outputTokens: true, costCentsMxn: true, costMicroUsd: true },
    });
    const byDay = new Map<string, UsageDay>();
    for (const r of rows) {
      const date = dayMx(r.createdAt);
      let d = byDay.get(date);
      if (!d) byDay.set(date, (d = { date, shots: 0, aiCalls: 0, byKind: {}, byStatus: {}, tokensIn: 0, tokensOut: 0, costCentsMxn: 0, costUnknown: false }));
      d.shots += 1;
      if (r.source === 'ai') d.aiCalls += 1;
      d.byKind[r.kind] = (d.byKind[r.kind] ?? 0) + 1;
      d.byStatus[r.status] = (d.byStatus[r.status] ?? 0) + 1;
      d.tokensIn += r.inputTokens;
      d.tokensOut += r.outputTokens;
      d.costCentsMxn += r.costCentsMxn;
      if (r.costMicroUsd > 0 && r.costCentsMxn === 0) d.costUnknown = true;
    }
    const days = [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    const total = days.reduce(
      (t, d) => ({ shots: t.shots + d.shots, aiCalls: t.aiCalls + d.aiCalls, tokensIn: t.tokensIn + d.tokensIn, tokensOut: t.tokensOut + d.tokensOut, costCentsMxn: t.costCentsMxn + d.costCentsMxn, costUnknown: t.costUnknown || d.costUnknown }),
      { shots: 0, aiCalls: 0, tokensIn: 0, tokensOut: 0, costCentsMxn: 0, costUnknown: false },
    );
    const s = await this.config.get();
    const todayCost = await this.todayCostCents();
    return {
      aiEnabled: this.vision.enabled,
      days,
      total,
      capUser: s.photo_daily_cap_user,
      capGlobal: s.photo_daily_cap_global,
      // FT-31: aviso en el panel; no corta el servicio (el tope duro es FT-28).
      costAlert: { thresholdCents: s.photo_cost_alert_cents, todayCostCents: todayCost, active: todayCost > s.photo_cost_alert_cents },
    };
  }
}

export interface QuoteInput {
  cardId?: string;
  finish: 'normal' | 'reverse_holo' | 'holofoil' | 'first_edition_holofoil' | 'first_edition';
  language: 'en' | 'es';
  cardProductId?: number;
  /** La buylist solo acepta NM (`ACCEPTED_RAW_CONDITIONS`). */
  condition: 'NM';
  kind: PhotoKind;
}
export interface QuoteResponse {
  status: 'offer' | 'pending_price' | 'no_offer';
  offerCents: number | null;
  reason?: string;
  trace?: {
    marketMxnCents: number | null;
    languagePenalty: { pct: number; cents: number };
    adjustedMarketCents: number | null;
    curvePct: number | null;
    finalOfferCents: number;
  };
}
export interface UsageDay {
  date: string;
  shots: number;
  aiCalls: number;
  byKind: Record<string, number>;
  byStatus: Record<string, number>;
  tokensIn: number;
  tokensOut: number;
  costCentsMxn: number;
  /** `true` si alguna llamada del día quedó sin costo en centavos por no haber tipo de cambio (el total subestima). */
  costUnknown: boolean;
}
export interface UsageResponse {
  aiEnabled: boolean;
  days: UsageDay[];
  total: { shots: number; aiCalls: number; tokensIn: number; tokensOut: number; costCentsMxn: number; costUnknown: boolean };
  capUser: number;
  capGlobal: number;
  costAlert: { thresholdCents: number; todayCostCents: number; active: boolean };
}
