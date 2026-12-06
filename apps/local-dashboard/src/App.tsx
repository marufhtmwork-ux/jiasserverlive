import { LocalToastProvider } from '@/components/ui/ui-kit';
import { LocalDemoProvider, useLocalDemo } from '@/state/local-demo-context';
import { LocalShell } from '@/components/layout/LocalShell';
import { ConnectionAndPairingGate } from '@/components/pairing/ConnectionAndPairingGate';
import { OverviewPage } from '@/pages/OverviewPage';
import { EmulatorManagerPage } from '@/pages/EmulatorManagerPage';
import { PerformanceOptimizerPage } from '@/pages/PerformanceOptimizerPage';
import { GamingProfilesPage } from '@/pages/GamingProfilesPage';
import { SystemMonitorPage } from '@/pages/SystemMonitorPage';
import { ConfigurationPage } from '@/pages/ConfigurationPage';
import { DeviceManagementPage } from '@/pages/DeviceManagementPage';
import { LicenseInfoPage } from '@/pages/LicenseInfoPage';
import { SettingsPage } from '@/pages/SettingsPage';

function ActiveLocalView() {
  const { activePage, connectionState, isDemoMode } = useLocalDemo();

  if (!isDemoMode && (connectionState === 'offline' || connectionState === 'pairing_required')) {
    return <ConnectionAndPairingGate />;
  }

  switch (activePage) {
    case 'overview':
      return <OverviewPage />;
    case 'emulators':
      return <EmulatorManagerPage />;
    case 'optimizer':
      return <PerformanceOptimizerPage />;
    case 'profiles':
      return <GamingProfilesPage />;
    case 'monitor':
      return <SystemMonitorPage />;
    case 'configuration':
      return <ConfigurationPage />;
    case 'devices':
      return <DeviceManagementPage />;
    case 'license':
      return <LicenseInfoPage />;
    case 'settings':
      return <SettingsPage />;
  }
}

export function App() {
  return (
    <LocalToastProvider>
      <LocalDemoProvider>
        <LocalShell>
          <ActiveLocalView />
        </LocalShell>
      </LocalDemoProvider>
    </LocalToastProvider>
  );
}

export default App;
