'use client';

/**
 * §CARDSHOW-PUERTA §2.4: si este teléfono tiene guardado el enlace del mostrador (es del personal), el boleto abierto con
 * la cámara ofrece «Registrar entrada» (llama `scan`). En el teléfono del comprador no aparece nada.
 */
import { useCallback, useEffect, useState } from 'react';
import { forgetDoorLink, readDoorLink, scanDoor } from '@/lib/api/card-show-door';
import { DOOR_STRINGS, readDoorLang } from '@/lib/card-show-door-i18n';
import type { MostradorLang } from '@/lib/card-show-mostrador-i18n';
import { BIG_BTN } from '../mostrador/buttons';
import { ResultScreen } from '../mostrador/ResultScreen';
import { useDoorCheck } from '../mostrador/useDoorCheck';
import { codeFromQr } from '../mostrador/qr-read';

export function DoorEntry() {
  const [staff, setStaff] = useState<{ token: string; lang: MostradorLang } | null>(null);
  const [dead, setDead] = useState(false);

  useEffect(() => {
    const token = readDoorLink();
    if (token) setStaff({ token, lang: readDoorLang() });
  }, []);

  const linkDead = useCallback(() => {
    if (staff) forgetDoorLink(staff.token);
    setDead(true);
  }, [staff]);
  const door = useDoorCheck({ onLinkDead: linkDead });
  const { close } = door;

  // Otro boleto en la misma pestaña: fuera el veredicto anterior.
  useEffect(() => {
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, [close]);

  if (!staff) return null;
  const s = DOOR_STRINGS[staff.lang];
  if (dead) {
    return (
      <p role="alert" lang={staff.lang} className="border-2 border-text p-4 text-center text-lg">
        {s.expiredTitle}. {s.expiredBody}
      </p>
    );
  }
  return (
    <div lang={staff.lang}>
      <button
        type="button"
        className={BIG_BTN}
        onClick={() => {
          const code = codeFromQr(window.location.hash.slice(1));
          if (code === null) return door.reject();
          const attemptId = globalThis.crypto.randomUUID();
          void door.run(() => scanDoor(staff.token, code, attemptId));
        }}
      >
        {s.registerEntry}
      </button>
      {door.outcome && <ResultScreen s={s} lang={staff.lang} outcome={door.outcome} onNext={close} onRetry={door.retry} />}
    </div>
  );
}
