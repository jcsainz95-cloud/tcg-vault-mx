'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { CardShowAdminView } from './CardShowAdminView';
import { ContactsTab } from './_cs/ContactsTab';
import { EventDetail } from './_cs/EventDetail';
import { EventsTab } from './_cs/EventsTab';
import { TabBar } from './_cs/shared';

export type CsTopTab = 'events' | 'contacts' | 'finance';
type Legacy = 'leads' | 'players';

/**
 * `/admin/card-show` — módulo Card Show del back-office (§CARDSHOW-EVENTOS, entrega 1).
 * Pestañas: Eventos · Contactos · Finanzas. Dentro de un evento: Resumen · Editar («Página pública» y «Ventas y
 * asistentes» llegan en entregas posteriores y no se pintan vacías). Solo super_admin (lo impone el backend y
 * `SuperAdminOnly` en la página). Ninguna pantalla tiene columna o filtro «Estado» (CSE-1.18).
 * El `h1` sale de `admin.modules.cardShow` (candado `AdminPageTitles` §37.2).
 */
export function CardShowModule({ initialTab = 'events', initialLegacy = 'leads' }: { initialTab?: CsTopTab; initialLegacy?: Legacy }) {
  const tm = useTranslations('admin.modules');
  const t = useTranslations('admin.csx');
  const [tab, setTab] = useState<CsTopTab>(initialTab);
  const [eventId, setEventId] = useState<string | null>(null);
  const [dueOnly, setDueOnly] = useState(false);
  const [dueEventId, setDueEventId] = useState('');

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-text">{tm('cardShow')}</h1>
        <p className="text-sm text-muted">{t('sub')}</p>
      </header>

      <TabBar
        label={t('tabsLabel')}
        items={[['events', t('tab.events')], ['contacts', t('tab.contacts')], ['finance', t('tab.finance')]] as const}
        active={tab}
        onSelect={(k) => { setTab(k); setEventId(null); setDueOnly(false); setDueEventId(''); }}
      />

      {tab === 'events' && (eventId
        ? <EventDetail eventId={eventId} onBack={() => setEventId(null)} onSeeContacts={() => { setDueOnly(true); setDueEventId(eventId); setEventId(null); setTab('contacts'); }} />
        : <EventsTab onOpen={setEventId} />)}

      {tab === 'contacts' && (
        <div className="flex flex-col gap-10">
          <ContactsTab key={dueOnly ? 'due' : 'all'} presetFollowUp={dueOnly} presetEventId={dueEventId} />
          <details className="border-t border-border pt-4">
            <summary className="min-h-[44px] cursor-pointer font-serif text-xl text-text">{t('ct.legacyTitle')}</summary>
            <p className="mb-4 mt-2 text-sm text-muted">{t('ct.legacyLede')}</p>
            <CardShowAdminView initialSection={initialLegacy} />
          </details>
        </div>
      )}

      {tab === 'finance' && (
        <div className="flex flex-col gap-2" data-testid="cs-finance-placeholder">
          <h2 className="font-serif text-2xl text-text">{t('finance.title')}</h2>
          <p className="text-sm text-muted">{t('finance.soon')}</p>
        </div>
      )}
    </div>
  );
}
