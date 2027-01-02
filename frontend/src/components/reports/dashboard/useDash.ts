'use client';

import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getDashboardMonths } from '@/lib/api/reports-dashboard';
import { todayMx, type PeriodNotice } from '@/lib/reports/period';
import { setCurrentPeriod } from '@/lib/reports/period-store';
import { dashSearch, groupAllowed, mergeSearch, monthOf, resolveRange, yearReady, type DashState, type Range } from '@/lib/reports/dashboard/state';

export interface Dash {
  state: DashState;
  range: Range;
  today: string;
  /** Sin la lista de meses no se sabe qué son «los últimos 6 o los que haya»: la lectura del tablero espera. */
  ready: boolean;
  months: { month: string; netSalesCents: number | null; orders: number }[];
  firstMonth: string | null;
  notice: PeriodNotice | null;
  update: (patch: Partial<DashState>) => void;
  setRange: (r: Range) => void;
  search: string;
}

/** Estado del tablero: vive en la URL (`replaceState`, sin recargar) y el periodo viaja al menú. */
export function useDash(initial: DashState, initialNotice: PeriodNotice | null = null): Dash {
  const [state, setState] = useState(initial);
  const [notice, setNotice] = useState(initialNotice);
  // Un enlace a esta misma pantalla con otro periodo (p. ej. «Ventas de hoy») no la vuelve a montar: manda la URL nueva.
  const incoming = dashSearch(initial);
  const [seen, setSeen] = useState(incoming);
  if (seen !== incoming) {
    setSeen(incoming);
    setState(initial);
    setNotice(initialNotice);
  }
  const today = todayMx();
  const months = useQuery({ queryKey: ['dash-months'], queryFn: getDashboardMonths, staleTime: 5 * 60_000, retry: false });
  const list = months.data?.months ?? [];
  const firstMonth = list[0]?.month ?? null;
  const range = resolveRange(state, firstMonth, today);
  // Un enlace con `compare=year` en tienda joven no deja «Año pasado» puesto: se compara con el periodo anterior.
  const noYear = state.compare === 'year' && !!months.data && !yearReady(range, firstMonth);
  const shown = noYear ? { ...state, compare: 'prev' as const } : state;
  const ready = (state.mode === 'range' && state.compare !== 'year') || !months.isLoading;

  const search = dashSearch(shown);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const next = mergeSearch(url.search, search);
    if (url.search !== next) window.history.replaceState(window.history.state, '', url.pathname + next + url.hash);
  }, [search]);
  useEffect(() => {
    if (ready) setCurrentPeriod({ preset: 'custom', from: range.from, to: range.to });
  }, [ready, range.from, range.to]);

  const update = useCallback((patch: Partial<DashState>) => {
    setState((s) => ({ ...s, ...patch }));
  }, []);
  const setRange = useCallback((r: Range) => {
    setNotice(null);
    setState((s) => ({ ...s, mode: 'range', from: r.from, to: r.to, groupBy: s.groupBy && groupAllowed(s.groupBy, r) ? s.groupBy : null }));
  }, []);

  return { state: shown, range, today, ready, months: list, firstMonth: firstMonth ?? monthOf(today), notice, update, setRange, search };
}
