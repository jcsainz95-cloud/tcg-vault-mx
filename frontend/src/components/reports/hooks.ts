'use client';

import { useQuery } from '@tanstack/react-query';
import { getReportHeadline, getReportSettings } from '@/lib/api';
import { financeRange, type ReportPeriod } from '@/lib/reports/period';
import type { PeriodKind } from '@/types/contract';
import type { ReportArea } from '@/types/reports-a';

/** `GET /admin/reports/headline` — mismo periodo que la pantalla (`inventario` ignora el periodo). */
export function useReportHeadline(area: ReportArea, period?: ReportPeriod, enabled = true) {
  const range = period ? financeRange(period) : {};
  return useQuery({ queryKey: ['report-headline', area, range], queryFn: () => getReportHeadline(area, range), enabled, retry: false });
}

/** `GET /admin/reports/settings` — umbrales, meta, tamaño del ranking y secciones de la Junta; el front NO tiene constantes. */
export function useReportSettings(enabled = true) {
  return useQuery({ queryKey: ['report-settings'], queryFn: getReportSettings, enabled, staleTime: 60_000, retry: false });
}

/** Igual que `useReportHeadline` pero con un rango ya resuelto (Ventas e Inventario lo traen de su respuesta). */
export function useReportHeadlineRange(area: ReportArea, range: { from?: string; to?: string; kind?: PeriodKind; weekStart?: string; month?: string }, enabled = true) {
  return useQuery({ queryKey: ['report-headline', area, range], queryFn: () => getReportHeadline(area, range), enabled, retry: false });
}
