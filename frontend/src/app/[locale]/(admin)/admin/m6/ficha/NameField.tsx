'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { updateAdminUserName } from '@/lib/api/customer-file';
import { Button } from '@/components/ui/Button';
import { PersonNameFields, usePersonNameForm } from '@/components/domain/PersonNameFields';
import { useNameCopy } from '@/lib/person-name/copy';

/**
 * §NOMBRE-APELLIDO NA-10 · nombre del cliente en la cabecera de la ficha: «Nombre» y «Apellidos» (casillas separadas).
 * `super_admin` edita (auditado en el servidor, `PATCH /admin/users/:id/name { firstName, lastName }`); operador y demás staff
 * solo ven. Si faltan, la ficha dice «Pendiente: el cliente lo completará al entrar» (la compuerta es del cliente, no del staff).
 * La validación local es solo de forma (§2 reglas 1–4); el servidor manda y su motivo se pinta bajo la casilla.
 */
export function NameField({
  userId,
  name,
  firstName,
  lastName,
  nameRequired,
  canEdit,
  onSaved,
}: {
  userId: string;
  /** `name` derivado (o heredado) — la línea grande de la cabecera. */
  name: string;
  firstName?: string | null;
  lastName?: string | null;
  /** `nameRequired` del servidor (manda sobre la deducción local de casillas vacías). */
  nameRequired?: boolean;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const copy = useNameCopy();
  const [editing, setEditing] = useState(false);
  const form = usePersonNameForm({ firstName: firstName ?? '', lastName: lastName ?? '' });
  const pending = nameRequired ?? (!firstName?.trim() || !lastName?.trim());
  const save = useMutation({
    mutationFn: () => updateAdminUserName(userId, form.value!),
    onSuccess: () => {
      setEditing(false);
      onSaved();
    },
    onError: (err) => {
      form.applyServerError(err);
    },
  });

  if (editing) {
    return (
      <form
        className="flex w-full max-w-[520px] flex-col gap-3"
        data-testid="name-field-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (form.touchAll() && !save.isPending) save.mutate();
        }}
      >
        <PersonNameFields form={form} idPrefix="m6-name" className="grid gap-4 sm:grid-cols-2" />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" loading={save.isPending} disabled={!form.ok}>
            {copy.m6.save}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(false)}>
            {copy.m6.cancel}
          </Button>
        </div>
        {save.isError && !form.shown.firstName && !form.shown.lastName && (
          <span role="alert" className="text-xs text-accent">
            {copy.m6.saveError}
          </span>
        )}
      </form>
    );
  }

  const start = () => {
    form.set('firstName', firstName ?? '');
    form.set('lastName', lastName ?? '');
    save.reset();
    setEditing(true);
  };
  return (
    <span className="flex min-w-0 flex-col gap-1" data-testid="name-field">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-serif text-2xl text-text">{name || copy.m6.pendingShort}</span>
        {canEdit && (
          <Button type="button" size="sm" variant="secondary" onClick={start} aria-label={copy.m6.edit}>
            {copy.m6.editShort}
          </Button>
        )}
      </span>
      {pending ? (
        <span className="text-sm text-accent" data-testid="name-pending">
          {copy.m6.pending}
        </span>
      ) : (
        <dl className="flex flex-wrap gap-x-4 text-sm text-muted">
          <div className="flex gap-1">
            <dt>{copy.m6.firstName}:</dt>
            <dd className="text-text">{firstName}</dd>
          </div>
          <div className="flex gap-1">
            <dt>{copy.m6.lastName}:</dt>
            <dd className="text-text">{lastName}</dd>
          </div>
        </dl>
      )}
    </span>
  );
}
