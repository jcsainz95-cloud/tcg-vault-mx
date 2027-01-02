/**
 * export-sheet.ts — §REPORTES-TABLERO-2 §7 «Celdas»: dinero = número en pesos (`centavos/100`) con formato de moneda;
 * porcentajes = número con formato; `null` = texto «no disponible» (nunca 0); TODO texto pasa por `xlsxTextValue` (ninguna
 * celda es fórmula). Una columna de dinero para el operador no existe (se quita, no se deja vacía).
 */
import type * as ExcelJS from 'exceljs';
import { xlsxTextValue } from '../../marketing/export/cell-safety';

export type CellKind = 'text' | 'money' | 'pct' | 'int' | 'dec';
export interface Value {
  kind: CellKind;
  v: string | number | null | undefined;
}
export const text = (v: string | null | undefined): Value => ({ kind: 'text', v });
export const money = (v: number | null | undefined): Value => ({ kind: 'money', v });
/** `v` en puntos base. */
export const pct = (v: number | null | undefined): Value => ({ kind: 'pct', v });
export const int = (v: number | null | undefined): Value => ({ kind: 'int', v });
export const dec = (v: number | null | undefined): Value => ({ kind: 'dec', v });

export const MONEY_FORMAT = '"$"#,##0.00';
const FORMATS: Record<Exclude<CellKind, 'text'>, string> = { money: MONEY_FORMAT, pct: '0.00%', int: '#,##0', dec: '#,##0.0' };

export class ReportSheet {
  constructor(
    private readonly ws: ExcelJS.Worksheet,
    private readonly notAvailable: string,
  ) {
    ws.getColumn(1).width = 34;
    for (let i = 2; i <= 16; i++) ws.getColumn(i).width = 16;
  }

  private put(cell: ExcelJS.Cell, value: Value): void {
    const { kind, v } = value;
    if (v === null || v === undefined) {
      cell.value = xlsxTextValue(this.notAvailable);
      return;
    }
    if (kind === 'text' || typeof v === 'string') {
      cell.value = xlsxTextValue(String(v));
      return;
    }
    cell.value = kind === 'money' ? v / 100 : kind === 'pct' ? v / 10000 : v;
    cell.numFmt = FORMATS[kind];
  }

  line(...values: Value[]): void {
    const row = this.ws.addRow([]);
    values.forEach((v, i) => this.put(row.getCell(i + 1), v));
  }

  note(...parts: string[]): void {
    this.line(...parts.map(text));
  }

  blank(): void {
    this.ws.addRow([]);
  }

  /** Título, cabecera, filas y una fila en blanco. */
  table(title: string, headers: string[], rows: Value[][]): void {
    const t = this.ws.addRow([]);
    t.getCell(1).value = xlsxTextValue(title);
    t.font = { bold: true };
    this.line(...headers.map(text));
    for (const r of rows) this.line(...r);
    this.blank();
  }
}
