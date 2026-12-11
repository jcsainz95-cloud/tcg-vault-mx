'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Camera, ImagePlus } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Input } from '@/components/ui/Input';
import { bitmapFromFile, downscaleToJpeg } from '@/lib/photo/image';
import { isBlurry, measureSharpness } from '@/lib/photo/sharpness';
import { detectBarcode } from '@/lib/photo/barcode';
import type { PhotoKind } from '@/lib/api/photo';
import type { NewShot } from '@/lib/photo/use-photo-shots';

type KindChoice = 'auto' | PhotoKind;
const KINDS: KindChoice[] = ['auto', 'single', 'slab', 'sealed'];

interface Props {
  /** cuántas fotos lleva esta tanda en este modo */
  count: number;
  /** tarjeta que se está repitiendo, si la hay */
  retaking: boolean;
  /** devuelve el id de la tarjeta creada, para poder descartarla desde el aviso de foto movida */
  onShot: (n: NewShot) => string | void;
  onDiscard?: (id: string) => void;
  onCancelRetake: () => void;
  tone: 'alta' | 'quote';
}

/**
 * Cámara en ráfaga (FT-1/FT-2): `getUserMedia` con respaldo de `<input type=file capture>`. Cada disparo se mide
 * (nitidez, FT-17a), se reduce a ≤ 1280 px y se re-codifica a JPEG sin EXIF (FT-26) y se entrega a la tira; la cámara
 * queda lista para la siguiente sin esperar.
 */
export function PhotoCamera({ count, retaking, onShot, onDiscard, onCancelRetake, tone }: Props) {
  const t = useTranslations('admin.photo.camera');
  const tk = useTranslations('admin.photo.kind');
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [live, setLive] = useState(false);
  const [denied, setDenied] = useState(false);
  const [kind, setKind] = useState<KindChoice>('auto');
  const [cert, setCert] = useState('');
  const [notice, setNotice] = useState<'blurry' | 'barcode' | null>(null);
  const [barcode, setBarcode] = useState<string | null>(null);
  const [blurryId, setBlurryId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const kindId = useId();

  useEffect(() => {
    let cancelled = false;
    async function open() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setDenied(true);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play().catch(() => undefined);
        }
        setLive(true);
      } catch {
        if (!cancelled) setDenied(true);
      }
    }
    void open();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    };
  }, []);

  const deliver = useCallback(
    async (source: CanvasImageSource, w: number, h: number) => {
      const variance = measureSharpness(source, w, h);
      const blurry = variance !== null && isBlurry(variance);
      const { blob, canvas } = await downscaleToJpeg(source, w, h);
      let code: string | null = null;
      if (kind === 'sealed' || kind === 'auto') {
        code = await detectBarcode(canvas, { allowFallback: kind === 'sealed' }).catch(() => null);
      }
      setBarcode(code);
      const id = onShot({
        blob,
        kindHint: kind === 'auto' ? undefined : kind,
        barcode: code ?? undefined,
        certNumber: kind === 'slab' && /^\d{6,12}$/.test(cert) ? cert : undefined,
      });
      // FT-17(a): solo avisa; la foto ya se entregó y se sube igual.
      if (blurry) navigator.vibrate?.(120);
      setNotice(blurry ? 'blurry' : code ? 'barcode' : null);
      setBlurryId(blurry && typeof id === 'string' ? id : null);
      setCert('');
    },
    [kind, cert, onShot],
  );

  async function shoot() {
    const v = videoRef.current;
    if (!v || !live || busy || v.videoWidth === 0) return;
    setBusy(true);
    try {
      await deliver(v, v.videoWidth, v.videoHeight);
    } finally {
      setBusy(false);
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || busy) return;
    setBusy(true);
    try {
      const bmp = await bitmapFromFile(f);
      try {
        await deliver(bmp.source, bmp.width, bmp.height);
      } finally {
        bmp.close();
      }
    } finally {
      setBusy(false);
    }
  }

  const frame = tone === 'quote' ? 'border-quote' : 'border-accent';

  return (
    <section aria-label={t('region')} className="flex flex-col gap-3">
      <div role="group" aria-labelledby={kindId} className="flex flex-col gap-1">
        <span id={kindId} className="text-xs uppercase tracking-wide text-muted">{t('kindLabel')}</span>
        <div className="grid grid-cols-4 border border-border-control">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                'min-h-[44px] px-1 text-xs uppercase tracking-wide',
                kind === k ? 'bg-primary text-primary-fg' : 'text-text hover:bg-surface-2',
              )}
            >
              {tk(k)}
            </button>
          ))}
        </div>
      </div>

      {kind === 'slab' && (
        <Input
          label={t('certLabel')}
          inputMode="numeric"
          maxLength={12}
          value={cert}
          onChange={(e) => setCert(e.target.value.replace(/\D/g, ''))}
        />
      )}

      <div className={cn('relative aspect-[3/4] max-h-[58vh] w-full overflow-hidden border-2 bg-ink', frame)}>
        <video ref={videoRef} playsInline muted aria-label={t('viewfinder')} className={cn('h-full w-full object-cover', !live && 'invisible')} />
        {!live && (
          <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-on-ink">
            {denied ? t('denied') : t('starting')}
          </p>
        )}
      </div>

      <div aria-live="polite" className="min-h-[1.5rem] text-sm">
        {notice === 'blurry' && (
          <div role="alert" className="flex flex-wrap items-center gap-3 font-medium text-accent">
            <span>{t('blurry')}</span>
            <button
              type="button"
              className="min-h-[44px] border border-accent px-3 text-xs uppercase tracking-wide"
              onClick={() => {
                if (blurryId) onDiscard?.(blurryId);
                setNotice(null);
                setBlurryId(null);
              }}
            >
              {t('blurryRetry')}
            </button>
            <button type="button" className="min-h-[44px] px-3 text-xs uppercase tracking-wide underline" onClick={() => { setNotice(null); setBlurryId(null); }}>
              {t('blurryKeep')}
            </button>
          </div>
        )}
        {notice === 'barcode' && barcode && <p className="text-muted">{t('barcodeRead', { code: barcode })}</p>}
        {retaking && (
          <p className="text-muted">
            {t('retaking')}{' '}
            <button type="button" className="underline" onClick={onCancelRetake}>{t('retakingCancel')}</button>
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted" data-testid="photo-count">{t('count', { count })}</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-2 border border-border-control px-3 text-xs uppercase tracking-wide hover:bg-surface-2"
          >
            <ImagePlus size={18} aria-hidden /> {t('upload')}
          </button>
          <button
            type="button"
            onClick={shoot}
            disabled={!live || busy}
            aria-label={t('shoot')}
            className={cn(
              'inline-flex h-[64px] w-[64px] items-center justify-center text-primary-fg disabled:opacity-40',
              tone === 'quote' ? 'bg-quote' : 'bg-accent',
            )}
          >
            <Camera size={28} aria-hidden />
          </button>
        </div>
      </div>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={onFile} data-testid="photo-file" />
    </section>
  );
}
