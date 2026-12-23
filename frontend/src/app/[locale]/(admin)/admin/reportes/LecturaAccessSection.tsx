'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { asApiError } from '@/lib/api-client';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { SITE_URL } from '@/lib/seo';
import { issueLecturaToken, listLecturaAccesses, listLecturaTokens, revokeLecturaToken, type LecturaToken } from '@/lib/api/lectura';
import type { AppLocale } from '@/i18n/routing';
import { MktDialog } from '../marketing/MktDialog';
import { instantDate } from '../marketing/mkt-format';

/**
 * «Acceso de lectura» (`API_CONTRACT_LECTURA.md §3`, LEC-18). Solo se monta bajo `SuperAdminOnly`; el servidor es la autoridad.
 * 🔒 El CLARO vive SOLO en el estado del diálogo mientras está abierto: ⛔ no es `useMutation` (su `data` quedaría en la
 * caché), ⛔ no va a URL, storage, consola ni `data-*`, ⛔ no se vuelve a pedir.
 */
const EXPIRES_SOON_DAYS = 30;
const DAY = 86_400_000;

const CONNECTOR_URL = `${SITE_URL}/api/lectura/mcp`;
const ROUTE_KEYS = new Set(['ventas', 'finanzas', 'mas-vendido', 'inventario', 'ventas-detalle', 'demanda', 'compras', 'alertas']);

export function LecturaAccessSection() {
  const t = useTranslations('admin.reports.settings.lectura');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<LecturaToken | null>(null);
  const [announce, setAnnounce] = useState('');
  const [urlCopied, setUrlCopied] = useState<'ok' | 'fail' | null>(null);
  const createBtn = useRef<HTMLButtonElement>(null);
  const copyUrl = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(CONNECTOR_URL);
      setUrlCopied('ok');
    } catch {
      setUrlCopied('fail');
    }
  };
  const tokens = useQuery({ queryKey: ['lectura', 'tokens'], queryFn: listLecturaTokens, retry: false });
  const accesses = useQuery({ queryKey: ['lectura', 'accesos'], queryFn: () => listLecturaAccesses(20), retry: false });
  const items = tokens.data?.items ?? [];
  const soon = items.filter((k) => k.status === 'active').map((k) => ({ k, days: Math.ceil((Date.parse(k.expiresAt) - Date.now()) / DAY) })).filter((x) => x.days <= EXPIRES_SOON_DAYS && x.days >= 0);
  const dt = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' }).format(new Date(iso));

  return (
    <section className="flex max-w-3xl flex-col gap-4 border-t border-border pt-6" data-testid="lectura-access" aria-labelledby="lectura-title">
      <h2 id="lectura-title" className="font-serif text-2xl leading-tight">{t('title')}</h2>
      <p className="text-sm text-muted">{t('lede')}</p>
      <div className="flex flex-col gap-2 border border-border p-3" data-testid="lectura-connector">
        <h3 className="eyebrow">{t('connector.title')}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <code className="break-all font-mono text-sm text-text" data-testid="lectura-connector-url">{CONNECTOR_URL}</code>
          <Button variant="secondary" size="sm" onClick={copyUrl} data-testid="lectura-connector-copy">{urlCopied === 'ok' ? t('new.copied') : t('connector.copy')}</Button>
        </div>
        <p role="status" className="text-xs text-muted">{urlCopied === 'ok' ? t('connector.copiedSr') : urlCopied === 'fail' ? t('new.copyFail') : ''}</p>
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-text" data-testid="lectura-steps">
          <li>{t('connector.step1')}</li>
          <li>{t('connector.step2')}</li>
          <li>{t('connector.step3')}</li>
        </ol>
      </div>
      <p role="status" className="sr-only">{announce}</p>

      {tokens.isPending ? (
        <div aria-busy="true"><Skeleton className="h-24 w-full" /></div>
      ) : tokens.isError ? (
        <Banner variant="danger" role="alert" action={<Button variant="secondary" size="sm" onClick={() => tokens.refetch()}>{t('retry')}</Button>}>{t('error')}</Banner>
      ) : (
        <>
          {soon.map(({ k, days }) => (
            <div key={k.id} data-testid="lectura-expires-soon"><Banner variant="warning">{t('expiresSoon', { name: k.label, n: days })}</Banner></div>
          ))}
          {items.length === 0 && <p className="text-sm text-text">{t('none')}</p>}
          {items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm" data-testid="lectura-list">
                <caption className="sr-only">{t('listCaption')}</caption>
                <thead>
                  <tr className="eyebrow border-b border-border-strong">
                    <th scope="col" className="py-2 pr-3">{t('col.name')}</th>
                    <th scope="col" className="py-2 pr-3">{t('col.status')}</th>
                    <th scope="col" className="py-2 pr-3">{t('col.created')}</th>
                    <th scope="col" className="py-2 pr-3">{t('col.expires')}</th>
                    <th scope="col" className="py-2 pr-3">{t('col.lastUsed')}</th>
                    <th scope="col" className="py-2"><span className="sr-only">{t('col.actions')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((k) => (
                    <tr key={k.id} className="border-b border-border align-top" data-testid="lectura-row" data-status={k.status}>
                      <td className="break-words py-2 pr-3 text-text">{k.label}</td>
                      <td className="py-2 pr-3 text-text">{t(`status.${k.status}`)}</td>
                      <td className="py-2 pr-3 text-text">{instantDate(k.createdAt, locale)}</td>
                      <td className="py-2 pr-3 text-text">{instantDate(k.expiresAt, locale)}</td>
                      <td className="py-2 pr-3 text-muted">{k.lastUsedAt ? dt(k.lastUsedAt) : t('neverUsed')}</td>
                      <td className="py-2">
                        {k.status === 'active' && (
                          <Button variant="destructive" size="sm" onClick={() => setRevoking(k)} aria-label={t('revokeAria', { name: k.label })} data-testid="lectura-revoke">
                            {t('revoke')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div>
            <Button ref={createBtn} onClick={() => setCreating(true)} data-testid="lectura-create">{t('create')}</Button>
          </div>
        </>
      )}

      <h3 className="eyebrow mt-2">{t('recent.title')}</h3>
      {accesses.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : accesses.isError ? (
        <p className="text-sm text-muted">{t('recent.error')}</p>
      ) : (accesses.data?.items ?? []).length === 0 ? (
        <p className="text-sm text-muted" data-testid="lectura-recent-empty">{t('recent.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-1" data-testid="lectura-recent">
          {accesses.data!.items.map((a, i) => (
            <li key={`${a.createdAt}|${a.tokenId ?? ''}|${a.route ?? ''}|${i}`} className="break-words text-xs text-muted">
              {dt(a.createdAt)} · {a.label ?? t('recent.noName')} · <span className="font-mono">{a.route && ROUTE_KEYS.has(a.route) ? t(`recent.route.${a.route}` as 'recent.route.ventas') : (a.route ?? '—')}</span>
              {a.period ? ` · ${a.period}` : ''}{a.ip ? ` · ${a.ip}` : ''}
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <NewDialog
          onClose={() => {
            setCreating(false);
            void qc.invalidateQueries({ queryKey: ['lectura', 'tokens'] });
            requestAnimationFrame(() => createBtn.current?.focus());
          }}
        />
      )}
      {revoking && (
        <RevokeDialog
          token={revoking}
          onClose={() => setRevoking(null)}
          onDone={() => {
            setRevoking(null);
            void qc.invalidateQueries({ queryKey: ['lectura'] });
            setAnnounce(t('revoked'));
            requestAnimationFrame(() => createBtn.current?.focus());
          }}
        />
      )}
    </section>
  );
}

function NewDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations('admin.reports.settings.lectura');
  const [label, setLabel] = useState('');
  const [nameError, setNameError] = useState<string | undefined>();
  const [failed, setFailed] = useState<'generic' | 'max' | 'lost' | null>(null);
  const [secret, setSecret] = useState<string | null>(null); // 🔒 único sitio donde vive el claro
  const [confirmed, setConfirmed] = useState(false);
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false); // una sola emisión en vuelo (dos submit en el mismo tick)
  const copyBtn = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (secret) copyBtn.current?.focus();
  }, [secret]);
  useEffect(() => {
    if (copied !== 'ok') return;
    const id = setTimeout(() => setCopied(null), 3000);
    return () => clearTimeout(id);
  }, [copied]);

  async function issue(name: string) {
    inFlight.current = true;
    setPending(true);
    try {
      const res = await issueLecturaToken(name);
      if (typeof res?.token !== 'string' || res.token === '') setFailed('lost');
      else setSecret(res.token);
    } catch (e) {
      const err = asApiError(e);
      if (err?.status === 422 || err?.status === 400) setNameError(t('errName'));
      else if (err?.status === 409) setFailed('max');
      else setFailed('generic');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  async function copy() {
    field.current?.select();
    try {
      if (!navigator.clipboard?.writeText || !secret) throw new Error('no clipboard');
      await navigator.clipboard.writeText(secret);
      setCopied('ok');
    } catch {
      setCopied('fail');
    }
  }
  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (inFlight.current) return;
    setFailed(null);
    if (!label.trim()) return setNameError(t('errName'));
    setNameError(undefined);
    void issue(label.trim());
  }

  if (secret) {
    return (
      <MktDialog
        open
        dismissible={false}
        onClose={onClose}
        title={t('new.title')}
        testId="lectura-new-dialog"
        initialFocusRef={copyBtn}
        footer={<Button disabled={!confirmed} onClick={onClose} data-testid="lectura-new-done">{t('new.done')}</Button>}
      >
        <div className="flex flex-col gap-4">
          <Banner variant="warning" title={t('new.once')}>{t('new.why')}</Banner>
          <div className="flex flex-col gap-2">
            <label htmlFor="lectura-new-secret" className="eyebrow">{t('new.field')}</label>
            <div className="flex flex-wrap items-end gap-2">
              <input
                id="lectura-new-secret"
                ref={field}
                readOnly
                value={secret}
                autoComplete="off"
                spellCheck={false}
                onFocus={(e) => e.currentTarget.select()}
                className="min-w-0 flex-1 break-all border-b border-border-strong bg-transparent pb-2 font-mono text-sm text-text outline-none focus:shadow-focus"
              />
              <Button ref={copyBtn} variant="secondary" onClick={copy} data-testid="lectura-new-copy">{copied === 'ok' ? t('new.copied') : t('new.copy')}</Button>
            </div>
            <p role="status" className="text-xs text-muted">{copied === 'ok' ? t('new.copiedSr') : copied === 'fail' ? t('new.copyFail') : ''}</p>
          </div>
          <p className="text-sm text-text">{t('new.where')}</p>
          <label className="flex min-h-[44px] items-center gap-3 text-sm text-text">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="h-5 w-5" />
            {t('new.confirm')}
          </label>
        </div>
      </MktDialog>
    );
  }

  return (
    <MktDialog
      open
      dismissible={!pending}
      onClose={onClose}
      title={t('create')}
      testId="lectura-create-dialog"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>{t('cancel')}</Button>
          <Button onClick={() => submit()} loading={pending} data-testid="lectura-create-submit">{pending ? t('creating') : t('submit')}</Button>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failed && <Banner variant="danger" role="alert">{failed === 'lost' ? t('new.lost') : failed === 'max' ? t('errMax') : t('errGeneric')}</Banner>}
        <Input label={t('col.name')} value={label} maxLength={60} autoComplete="off" onChange={(e) => setLabel(e.target.value)} readOnly={pending} hint={t('nameHelp')} error={nameError} />
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </MktDialog>
  );
}

function RevokeDialog({ token, onClose, onDone }: { token: LecturaToken; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('admin.reports.settings.lectura');
  const [failed, setFailed] = useState(false);
  const revoke = useMutation({ mutationFn: () => revokeLecturaToken(token.id), onSuccess: onDone, onError: () => setFailed(true) });
  return (
    <MktDialog
      open
      onClose={onClose}
      title={t('revokeDialog.title', { name: token.label })}
      testId="lectura-revoke-dialog"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="destructive" loading={revoke.isPending} onClick={() => revoke.mutate()} data-testid="lectura-revoke-confirm">{t('revoke')}</Button>
        </>
      }
    >
      <p className="text-sm text-text">{t('revokeDialog.body')}</p>
      {failed && <Banner variant="danger" role="alert" className="mt-3">{t('errGeneric')}</Banner>}
    </MktDialog>
  );
}
