import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { SettingsView } from '../SettingsView';

/** `/admin/reportes/ajustes` — ajustes de reportes (§REPORTES-A §3). Solo súper-admin (el operador ni la ve: 403 del servidor). */
export default function ReportSettingsPage() {
  return (
    <SuperAdminOnly>
      <SettingsView />
    </SuperAdminOnly>
  );
}
