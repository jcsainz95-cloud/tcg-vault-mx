import { Injectable, Logger } from '@nestjs/common';

/**
 * psa.client.ts — §FOTO FT-18. Consulta a la API pública de certificados de PSA. Solo con `PSA_API_TOKEN` en el entorno; sin él (o con la
 * cuota diaria agotada, que se descuenta en BD antes de llamar) el servicio cae a la lectura por IA SIN error.
 * La forma de la respuesta (`PSACert.{Subject,Brand,Year,CardNumber,CardGrade,Variety}`) es la documentada por PSA; **NO MEDIDA** contra la API real.
 */
export const PSA_CLIENT = Symbol('PSA_CLIENT');

export interface PsaCert {
  cert: string;
  subject: string;
  brand: string;
  year: string | null;
  cardNumber: string | null;
  variety: string | null;
  /** Nota numérica («10», «9.5»). */
  grade: string;
}
export interface PsaClient {
  readonly enabled: boolean;
  lookup(cert: string): Promise<PsaCert | null>;
}

@Injectable()
export class HttpPsaClient implements PsaClient {
  private readonly logger = new Logger(HttpPsaClient.name);
  private readonly token: string | undefined;

  constructor(token?: string, private readonly fetchImpl: typeof fetch = (...a) => fetch(...a)) {
    const t = token ?? process.env.PSA_API_TOKEN;
    this.token = t && t.trim() !== '' ? t.trim() : undefined;
  }

  get enabled(): boolean {
    return this.token != null;
  }

  async lookup(cert: string): Promise<PsaCert | null> {
    if (!this.token || !/^\d{6,12}$/.test(cert)) return null;
    try {
      const res = await this.fetchImpl(`https://api.psacard.com/publicapi/cert/GetByCertNumber/${cert}`, {
        headers: { authorization: `bearer ${this.token}`, accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const j = (await res.json()) as { PSACert?: Record<string, unknown> };
      const c = j.PSACert;
      if (!c || typeof c.Subject !== 'string') return null;
      const gradeMatch = /(\d{1,2}(?:\.\d)?)/.exec(String(c.CardGrade ?? ''));
      if (!gradeMatch) return null;
      const str = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
      return {
        cert,
        subject: c.Subject.trim(),
        brand: str(c.Brand) ?? '',
        year: str(c.Year),
        cardNumber: str(c.CardNumber),
        variety: str(c.Variety),
        grade: gradeMatch[1],
      };
    } catch (e) {
      this.logger.warn(`psa: consulta falló (${(e as Error)?.name ?? 'error'})`);
      return null;
    }
  }
}
