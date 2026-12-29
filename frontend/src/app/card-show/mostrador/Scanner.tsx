'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DoorStrings } from '@/lib/card-show-door-i18n';
import { readPhoto, readQr } from './qr-read';
import { OUT_BTN } from './buttons';

/** Tras «Siguiente», el mismo boleto no se relee hasta haber salido de la vista este rato (evita un «Ya entró» falso). */
export const SAME_CODE_PAUSE_MS = 2000;

/**
 * Lector de la cámara trasera. Mientras `paused` (hay un resultado en pantalla) no lee nada: el mismo QR pisaría el «Pasa»
 * con un «Ya entró». La cámara se queda abierta para que «Siguiente» vuelva al instante.
 */
export function Scanner({ s, paused, onRead }: { s: DoorStrings; paused: boolean; onRead: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<'opening' | 'on' | 'failed'>('opening');
  const [photoError, setPhotoError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const locked = useRef(paused);
  const last = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const emit = useRef(onRead);
  emit.current = onRead;

  // Al salir del resultado se vuelve a leer; el reloj de «mismo código» empieza en ese momento.
  useEffect(() => {
    if (paused) locked.current = true;
    else if (locked.current) {
      locked.current = false;
      last.current.at = Date.now();
    }
  }, [paused]);

  const deliver = useCallback((text: string) => {
    if (locked.current) return;
    locked.current = true; // antes de cualquier render: un solo resultado por lectura
    last.current = { text, at: Date.now() };
    emit.current(text);
  }, []);

  useEffect(() => {
    let alive = true;
    let stream: MediaStream | null = null;
    let frame = 0;
    const canvas = document.createElement('canvas');
    setCamera('opening');
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('sin cámara');
        const [z, got] = await Promise.all([
          import('@zxing/library'),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false }),
        ]);
        stream = got;
        const el = video.current;
        if (!alive || !el) return got.getTracks().forEach((t) => t.stop());
        el.srcObject = got;
        await el.play();
        if (!alive) return;
        setCamera('on');
        const tick = () => {
          if (!alive) return;
          if (!locked.current && el.readyState >= 2) {
            const text = readQr(z, canvas, el, el.videoWidth, el.videoHeight);
            if (text !== null) {
              // El mismo boleto cuenta como nuevo solo tras un rato FUERA de la vista: cada cuadro que lo ve reinicia el reloj.
              if (text === last.current.text && Date.now() - last.current.at < SAME_CODE_PAUSE_MS) last.current.at = Date.now();
              else deliver(text);
            }
          }
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      } catch {
        if (alive) setCamera('failed');
      }
    })();
    // El teléfono corta la cámara al bloquearse: al volver, se abre de nuevo.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && stream?.getTracks().some((t) => t.readyState === 'ended')) setAttempt((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [attempt, deliver]);

  async function photo(file: File | undefined) {
    if (!file) return;
    setPhotoError(false);
    setBusy(true);
    try {
      const text = await readPhoto(file);
      if (text === null) setPhotoError(true);
      else deliver(text);
    } catch {
      setPhotoError(true);
    } finally {
      setBusy(false);
    }
  }

  const failed = camera === 'failed';
  return (
    <div className="flex flex-col gap-3">
      {failed ? (
        <p role="alert" className="border-2 border-text p-4 text-xl text-text">
          {s.noCamera}
        </p>
      ) : (
        <>
          <p role="status" className="text-base text-text">
            {camera === 'on' ? s.aim : s.opening}
          </p>
          <div className="relative aspect-square w-full overflow-hidden bg-ink">
            <video ref={video} data-testid="door-video" muted playsInline autoPlay aria-label={s.aim} className="h-full w-full object-cover" />
            <span aria-hidden="true" className="pointer-events-none absolute inset-[15%] border-4 border-[#fff]" />
          </div>
        </>
      )}
      {photoError && (
        <p role="alert" className="text-base font-semibold text-accent">
          {s.photoNoQr}
        </p>
      )}
      <label className={`${OUT_BTN} flex cursor-pointer items-center justify-center focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 ${busy ? 'opacity-50' : ''}`}>
        {busy ? s.checking : s.usePhoto}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          disabled={busy || paused}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void photo(file);
          }}
        />
      </label>
    </div>
  );
}
