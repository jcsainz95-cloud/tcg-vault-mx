/**
 * first-page-turn.ts — §LECTURA-2 §6: un turno (uno a la vez, por orden de llegada) para `inventario`, con o sin cursor (L2-S1).
 * En memoria y por proceso: quien espera no ha leído nada.
 * §LECTURA-2 lote B §2: es un proveedor COMÚN — `inventario` y `ventas_detalle` comparten este mismo turno.
 */
import { Injectable } from '@nestjs/common';

@Injectable()
export class FirstPageTurn {
  private busy = false;
  private readonly waiting: Array<() => void> = [];

  /** `true` = el turno es tuyo (devuélvelo con `release`); `false` = no llegó en `waitMs`. */
  acquire(waitMs: number): Promise<boolean> {
    if (!this.busy) {
      this.busy = true;
      return Promise.resolve(true);
    }
    if (waitMs <= 0) return Promise.resolve(false);
    return new Promise((resolve) => {
      const take = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(take), 1);
        resolve(false);
      }, waitMs);
      this.waiting.push(take);
    });
  }

  /** Pasa el turno al que más lleva esperando; si nadie espera, queda libre. */
  release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.busy = false;
  }
}
