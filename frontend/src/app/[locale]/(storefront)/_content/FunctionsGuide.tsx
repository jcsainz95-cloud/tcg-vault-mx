import {
  GUIDE_INDEX_LABEL,
  GUIDE_TITLE,
  guideGroups,
  type GuideLink,
  type GuideLocale,
} from '@/content/seo/guia-funciones';

/**
 * §GUIA-FUNCIONES — la guía para hojear: índice de grupos con anclas y, por grupo, cada función con nombre,
 * una o dos frases y su enlace. Componente de servidor (sin estado): todo el texto sale en el HTML.
 */
export function FunctionsGuide({ locale, creditBonusPct }: { locale: GuideLocale; creditBonusPct: number | null }) {
  const groups = guideGroups(creditBonusPct);
  return (
    <section aria-labelledby="guia" className="flex flex-col gap-6">
      <h2 id="guia" className="font-serif text-[22px] leading-tight lg:text-[29px]">
        {GUIDE_TITLE[locale]}
      </h2>
      <nav aria-label={GUIDE_INDEX_LABEL[locale]} className="border-y border-border py-1">
        <ul className="flex flex-wrap gap-x-5">
          {groups.map((g) => (
            <li key={g.id}>
              <a
                href={`#guia-${g.id}`}
                className="inline-block py-2.5 font-mono text-[11px] uppercase tracking-label text-text hover:text-accent"
              >
                {g.title[locale]}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {groups.map((g) => (
        <section
          key={g.id}
          id={`guia-${g.id}`}
          aria-labelledby={`guia-${g.id}-titulo`}
          className="scroll-mt-[calc(var(--app-header-h,0px)+16px)] border-t-2 border-text pt-4"
        >
          <h3 id={`guia-${g.id}-titulo`} className="font-serif text-xl leading-snug">
            {g.title[locale]}
          </h3>
          <ul className="mt-2">
            {g.features.map((f) => (
              <li key={f.id} data-guide-feature={f.id} className="border-b border-border py-4 last:border-b-0">
                <h4 className="text-[15px] font-semibold text-text">{f.name[locale]}</h4>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.body[locale]}</p>
                <FeatureLink link={f.link} locale={locale} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

const LINK_CLASS =
  'mt-2 inline-block border-b border-border-strong py-1 text-[11px] font-medium uppercase tracking-label text-text hover:border-accent';

function FeatureLink({ link, locale }: { link: GuideLink; locale: GuideLocale }) {
  // Enlace normal (`<a>`), no el `Link` de cliente: la página no gana JavaScript (medido: `Link` le sumaba ~5 kB) ni
  // pide ~25 rutas por estar a la vista. `/card-show` vive fuera del i18n: sin prefijo de idioma.
  return (
    <a href={link.raw ? link.href : localeHref(locale, link.href)} className={LINK_CLASS}>
      {link.label[locale]}
    </a>
  );
}

const localeHref = (locale: GuideLocale, href: string) => `/${locale}${href === '/' ? '' : href}`;
