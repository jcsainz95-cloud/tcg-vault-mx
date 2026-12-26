'use client';

import { FolioHint } from '@/components/domain/FolioHint';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Search } from 'lucide-react';
import { createInventoryItem, getLocations, searchBuylistCards } from '@/lib/api';
import { previewBatch } from '@/lib/api/inventory-alta';
import { CARD_SEARCH_MAX } from '@/lib/card-search';

import type { AcquisitionType, GradingCompany } from '@/types/contract';
import { parsePct } from './alta/lot';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { useErrorMessage } from '@/components/ui/QueryState';
import { CostCaptureField } from '@/components/admin/CostCaptureField';
import { acquisitionCostFor } from '@/lib/api/inventory-cost';

const GRADING_COMPANIES: GradingCompany[] = ['PSA', 'CGC'];
// Alta MANUAL: `buylist` no es una vía (es la conversión automática de M5).
const ACQ: AcquisitionType[] = ['compra', 'aportacion_en_especie'];

/**
 * «Agregar gradeada» — P-20 (DESIGN_SYSTEM §16.9): formulario corto (empresa + grado +
 * certificado + precio de compra) → UN POST /admin/inventory/items (qty 1 forzado: cada slab es
 * único por certNumber). Lanzable desde la pestaña Gradeadas o desde el drill-down del Master Set
 * (con la carta ya fijada). Resultado con folio (patrón §16.5b).
 */
export interface AddGradedModalProps {
  open: boolean;
  onClose: () => void;
  /** Carta prefijada (desde la teja del Master Set); ausente = picker mínimo por búsqueda. */
  card?: { id: string; name: string } | null;
  onCreated?: () => void;
  /**
   * §SU-UX.6: aviso tras el alta, misma forma que el aviso del alta por lote (M1View le pasa `pushToast`). Lo decide el
   * `status` del 201 (SU.8.3): `listed` ⇒ a la venta; cualquier otro ⇒ «aún no».
   */
  onToast?: (t: { variant: 'success' | 'danger' | 'info'; title: string; message: string; duration?: number }) => void;
}

export function AddGradedModal({ open, onClose, card, onCreated, onToast }: AddGradedModalProps) {
  const t = useTranslations('admin.inventory.addGraded');
  const tc = useTranslations('common');
  const tcs = useTranslations('common.cardSearch');
  const tM1 = useTranslations('admin.m1');
  const errorMessage = useErrorMessage('operator');

  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [company, setCompany] = useState<GradingCompany>('PSA');
  const [grade, setGrade] = useState('10');
  const [cert, setCert] = useState('');
  const [price, setPrice] = useState('');
  // §PISO-COSTO F0b: costo obligatorio; «regalo» = 0 explícito.
  const [gift, setGift] = useState(false);
  const [acq, setAcq] = useState<AcquisitionType>('compra');
  // `null` = sin tocar: vale el % del ajuste del servidor (`aportacionPctDefault`, AL-14).
  const [pctInput, setPctInput] = useState<string | null>(null);
  const [locationId, setLocationId] = useState('');
  const contribution = acq === 'aportacion_en_especie';
  const cost = contribution ? null : acquisitionCostFor(price, gift);

  const target = card ?? picked;
  const locations = useQuery({ queryKey: ['locations'], queryFn: getLocations });
  const pctDefault = useQuery({
    queryKey: ['aportacion-pct-default', target?.id],
    queryFn: () => previewBatch([target!.id], 'stock'),
    enabled: contribution && !!target,
  });
  const pctText = pctInput ?? (pctDefault.data ? String(pctDefault.data.aportacionPctDefault) : '');
  const pct = parsePct(pctText);
  const moneyMissing = contribution ? pct == null : cost == null;

  const results = useQuery({
    queryKey: ['graded-card-search', search],
    queryFn: () => searchBuylistCards({ q: search, pageSize: 20 }),
    enabled: !card && search.trim() !== '',
  });

  const create = useMutation({
    mutationFn: () =>
      createInventoryItem({
        cardId: target!.id,
        productType: 'graded',
        gradingCompany: company,
        gradeValue: grade,
        certNumber: cert.trim(),
        ...(locationId ? { locationId } : {}),
        acquisitionType: acq,
        // En aportación viaja el % y NO el costo (lo pone la tienda).
        ...(contribution ? { acquisitionPct: pct! } : { acquisitionCostCents: cost?.cents }),
      }),
    onSuccess: (data) => {
      onCreated?.();
      if (data.status === 'listed') {
        onToast?.({
          variant: 'success',
          title: tM1('createToastTitle'),
          message: t('successListed', { folio: data.folio }),
        });
      } else {
        onToast?.({
          variant: 'info',
          title: tM1('createToastTitle'),
          message: t('successNotListed', { folio: data.folio }),
          duration: 9000,
        });
      }
    },
  });

  const certMissing = cert.trim() === '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button
            onClick={() => create.mutate()}
            disabled={!target || certMissing || moneyMissing || create.isPending}
            loading={create.isPending}
          >
            {t('cta')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {create.isSuccess && create.data && (
          <Banner variant="success" role="status">
            {t('success', { folio: create.data.folio })}
          </Banner>
        )}
        {create.isError && (
          <Banner variant="danger" role="alert">
            {errorMessage(create.error)}
          </Banner>
        )}

        {card ? (
          <p className="text-sm">
            {t('cardLabel')}: <span lang="en" className="font-semibold">{card.name}</span>
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex items-end gap-2">
              <Input
                label={t('searchCard')}
                className="flex-1"
                placeholder={tcs('placeholder')}
                maxLength={CARD_SEARCH_MAX}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setSearch(query.trim());
                  }
                }}
              />
              <Button variant="secondary" onClick={() => setSearch(query.trim())} aria-label={tc('search')}>
                <Search size={18} /> {tc('search')}
              </Button>
            </div>
            <FolioHint query={query} />
            {picked && (
              <p className="text-sm">
                {t('cardLabel')}: <span lang="en" className="font-semibold">{picked.name}</span>
              </p>
            )}
            {results.data && results.data.data.length === 0 && (
              <p className="text-sm text-muted" data-testid="graded-search-empty">{tcs('lead')} {tcs('tip')}</p>
            )}
            {results.data && (
              <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto" role="listbox" aria-label={t('searchCard')}>
                {results.data.data.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={picked?.id === c.id}
                      className={`w-full border px-3 py-2 text-left text-sm ${
                        picked?.id === c.id ? 'border-border-strong bg-surface-2' : 'border-border hover:bg-surface-2'
                      }`}
                      onClick={() => setPicked({ id: c.id, name: c.name })}
                    >
                      <span lang="en">{c.name}</span>
                      <span className="ml-2 font-mono text-xs text-muted">#{c.number}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <Select
          label={t('company')}
          options={GRADING_COMPANIES.map((g) => ({ value: g, label: g }))}
          value={company}
          onChange={(e) => setCompany(e.target.value as GradingCompany)}
        />
        <Input label={t('grade')} inputMode="decimal" value={grade} onChange={(e) => setGrade(e.target.value)} />
        <Input
          label={t('cert')}
          inputMode="numeric"
          value={cert}
          onChange={(e) => setCert(e.target.value)}
          error={certMissing && (create.isError || create.isPending) ? t('certRequired') : undefined}
          hint={t('certHint')}
        />
        <Select
          label={tM1('location')}
          placeholder={tM1('locationNone')}
          options={(locations.data ?? []).map((l) => ({ value: l.id, label: l.label }))}
          value={locationId}
          onChange={(e) => setLocationId(e.target.value)}
        />
        <Select
          label={tM1('acquisitionType')}
          options={ACQ.map((a) => ({ value: a, label: tM1(`acquisitionLabel.${a}`) }))}
          value={acq}
          onChange={(e) => setAcq(e.target.value as AcquisitionType)}
        />
        {contribution ? (
          <Input
            label={tM1('acquisitionPct')}
            inputMode="numeric"
            value={pctText}
            onChange={(e) => setPctInput(e.target.value)}
            hint={pct == null ? undefined : tM1('costHint', { pct })}
          />
        ) : (
          <CostCaptureField
            label={t('price')}
            value={price}
            onChange={setPrice}
            gift={gift}
            onGiftChange={setGift}
            showError={price.trim() !== '' || create.isError}
          />
        )}
      </div>
    </Modal>
  );
}
