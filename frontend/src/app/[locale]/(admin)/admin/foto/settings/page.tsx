import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { PhotoSettingsView } from './PhotoSettingsView';

export default function AdminFotoSettingsPage() {
  return (
    <SuperAdminOnly>
      <PhotoSettingsView />
    </SuperAdminOnly>
  );
}
