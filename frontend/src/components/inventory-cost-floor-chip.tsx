'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { useCostFloorMode } from '@/hooks/useCostFloorCount';
import type { InventoryItemDTO } from '@/types/contract';

/**
 * §PISO-COSTO §5: chip «Frenada» / «Liberada» de una pieza del inventario del panel (solo `super_admin`; el dato viene en
 * `costFloor`). En modo prueba dice que NO se oculta nada. Sin dato ⇒ no pinta.
 */
export function CostFloorChip({ costFloor }: { costFloor: InventoryItemDTO['costFloor'] }) {
  const t = useTranslations('admin.inventory.costFloor.chip');
  const mode = useCostFloorMode();
  if (!costFloor) return null;
  const test = mode === 'shadow';
  const label = costFloor.status === 'blocked' ? t(test ? 'blockedTest' : 'blocked') : t('released');
  return (
    <Badge tone={costFloor.status === 'blocked' ? 'danger' : 'info'} shape="outline" title={test ? t('testHint') : undefined} data-testid="cost-floor-chip">
      {label}
    </Badge>
  );
}
