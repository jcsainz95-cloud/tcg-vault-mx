import { Injectable } from '@nestjs/common';
import type { PublicPage } from './card-show-page.service';

/**
 * Caché en memoria de `GET /card-show/page` (§CARDSHOW-BOLETOS §5, CSB-30). Aparte del servicio de la página para que quien
 * guarda (evento, días, temporada) la limpie sin depender de él. Vive en CADA proceso: otro proceso atrasa como mucho `ttlMs`.
 * La generación impide que una lectura empezada antes del guardado vuelva a dejar el dato viejo.
 */
@Injectable()
export class CardShowPageCache {
  private entry: { at: number; value: PublicPage } | null = null;
  private generation = 0;

  get(now: number, ttlMs: number): PublicPage | null {
    return this.entry && now - this.entry.at < ttlMs ? this.entry.value : null;
  }

  /** Se toma ANTES de leer la base; `set` descarta lo leído si entre tanto alguien limpió. */
  begin(): number {
    return this.generation;
  }

  set(generation: number, at: number, value: PublicPage): void {
    if (generation === this.generation) this.entry = { at, value };
  }

  clear(): void {
    this.generation += 1;
    this.entry = null;
  }
}
