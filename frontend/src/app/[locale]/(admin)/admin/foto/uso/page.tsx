import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { UsageView } from './UsageView';

export default function AdminFotoUsoPage() {
  return (
    <SuperAdminOnly>
      <UsageView />
    </SuperAdminOnly>
  );
}
