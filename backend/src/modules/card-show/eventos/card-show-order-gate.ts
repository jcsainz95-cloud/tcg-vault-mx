/**
 * card-show-order-gate.ts — §CARDSHOW-BOLETOS §12.4 (CSB-75, CSB-SA-3): turno EN MEMORIA, por proceso, antes de abrir la
 * transacción de CREAR una compra. Las compras van de una en una por el candado de la tabla y cada una que espera retiene una
 * conexión del pool que comparte la tienda: con turno, solo `maxRunning` llegan a la base. Cobros, avisos de Stripe y trabajos
 * NO pasan por aquí.
 */
import { BusinessException } from '../../../common/business.exception';

export const ORDER_GATE = { maxRunning: 2, maxWaiting: 100, maxWaitMs: 10_000, retryAfterSeconds: 5 } as const;

const busy = (): BusinessException => BusinessException.retriable('CS_BUSY', 'too many purchases at once');

export class CardShowOrderGate {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  /** Corre `fn` con un turno. Fila llena o espera vencida ⇒ `503 CS_BUSY` sin haber corrido nada. */
  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.running < ORDER_GATE.maxRunning) {
      this.running += 1;
      return Promise.resolve();
    }
    if (this.waiting.length >= ORDER_GATE.maxWaiting) return Promise.reject(busy());
    return new Promise<void>((resolve, reject) => {
      const turn = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(turn), 1);
        reject(busy());
      }, ORDER_GATE.maxWaitMs);
      this.waiting.push(turn);
    });
  }

  /** El turno pasa directo al primero de la fila: `running` no baja y nadie nuevo se cuela. */
  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.running -= 1;
  }
}
