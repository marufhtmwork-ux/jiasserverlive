import * as React from 'react';
import {
  Activity,
  Cpu,
  FlaskConical,
  Gamepad2,
  KeyRound,
  Laptop,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sliders,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useLocalDemo, type LocalNavKey } from '@/state/local-demo-context';
import { Badge, Button, DemoDataPill } from '@/components/ui/ui-kit';
import { cn } from '@/lib/utils';

const NAV_ITEMS: Array<{
  key: LocalNavKey;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'overview', label: 'Overview', shortLabel: 'Home', icon: LayoutDashboard },
  { key: 'emulators', label: 'Emulator Manager', shortLabel: 'Emulators', icon: Layers },
  { key: 'optimizer', label: 'Performance Optimizer', shortLabel: 'Optimize', icon: Cpu },
  { key: 'profiles', label: 'Gaming Profiles', shortLabel: 'Profiles', icon: Gamepad2 },
  { key: 'monitor', label: 'System Monitor', shortLabel: 'Monitor', icon: Activity },
  { key: 'configuration', label: 'Configuration', shortLabel: 'Config', icon: Sliders },
  { key: 'devices', label: 'Device Management', shortLabel: 'Devices', icon: Laptop },
  { key: 'license', label: 'License Information', shortLabel: 'License', icon: KeyRound },
  { key: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

export function LocalShell({ children }: { children: React.ReactNode }) {
  const {
    activePage,
    setActivePage,
    connectionState,
    isDemoMode,
    exitOfflineDemoMode,
    enterOfflineDemoMode,
    reconnectAgent,
    session,
    pendingApprovals,
    logoutSession,
    settings,
  } = useLocalDemo();

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const currentItem = NAV_ITEMS.find((n) => n.key === activePage);

  const isLive = connectionState === 'connected_ws' || connectionState === 'connected_polling';
  const badgeVariant =
    connectionState === 'connected_ws'
      ? 'success'
      : connectionState === 'connected_polling'
        ? 'secondary'
        : connectionState === 'offline'
          ? 'danger'
          : 'warning';

  const statusText =
    connectionState === 'connected_ws'
      ? 'Live WS'
      : connectionState === 'connected_polling'
        ? 'Connected'
        : connectionState === 'pairing_required'
          ? 'Pairing Required'
          : connectionState === 'demo_mode'
            ? 'Offline Demo'
            : connectionState === 'connecting'
              ? 'Connecting…'
              : 'Offline';

  const renderSidebarBody = () => (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/50 bg-gradient-to-br from-primary/30 via-surface to-secondary/25 shadow-glow-primary">
              <Gamepad2 className="h-5 w-5 text-secondary" />
            </div>
            <div className="leading-tight">
              <span className="block text-sm font-bold tracking-wide text-white">
                JIASS <span className="text-secondary">LOCAL</span>
              </span>
              <span className="block text-[11px] text-text-secondary">Agent Panel :{settings.port}</span>
            </div>
          </div>

          <button
            type="button"
            className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-hover lg:hidden"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-1" aria-label="Local control panel navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.key === activePage;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActivePage(item.key);
                  setDrawerOpen(false);
                }}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-all',
                  active
                    ? 'border border-primary/45 bg-primary/15 text-white shadow-glow-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                <span className="flex items-center gap-3">
                  <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-secondary' : 'text-text-muted')} />
                  <span>{item.label}</span>
                </span>
                {item.key === 'devices' && pendingApprovals.length > 0 ? (
                  <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                    {pendingApprovals.length}
                  </Badge>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2.5 rounded-xl border border-border bg-surface/70 p-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-text-secondary">Agent Link</span>
          <Badge variant={badgeVariant}>{statusText}</Badge>
        </div>
        {session?.authenticated ? (
          <p className="truncate text-[11px] text-text-muted">
            {session.deviceLabel} ({session.clientType})
          </p>
        ) : null}
        {isDemoMode ? (
          <button
            type="button"
            onClick={exitOfflineDemoMode}
            className="w-full rounded-lg border border-secondary/40 bg-secondary/10 px-2.5 py-1.5 text-[11px] font-medium text-secondary hover:bg-secondary/20"
          >
            Connect Live Agent
          </button>
        ) : session?.authenticated ? (
          <button
            type="button"
            onClick={() => void logoutSession()}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-canvas-elevated px-2.5 py-1.5 text-[11px] font-medium text-text-secondary hover:border-danger/50 hover:text-white"
          >
            <LogOut className="h-3 w-3" /> Disconnect Session
          </button>
        ) : import.meta.env.DEV ? (
          <button
            type="button"
            onClick={enterOfflineDemoMode}
            className="w-full rounded-lg border border-border bg-canvas-elevated px-2.5 py-1.5 text-[11px] font-medium text-text-secondary hover:border-warning/50 hover:text-white"
          >
            Offline Demo Preview
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas pb-20 text-text-primary lg:pb-0">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-border bg-canvas-elevated lg:block">
        {renderSidebarBody()}
      </aside>

      {drawerOpen ? (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm lg:hidden"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            className="h-full w-72 border-r border-border bg-canvas-elevated"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarBody()}
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border bg-canvas/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-white lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-base font-semibold text-white sm:text-lg">{currentItem?.label ?? 'Overview'}</h1>
              <p className="hidden text-xs text-text-secondary sm:block">
                JIASS Windows Agent Control Deck • {isDemoMode ? 'Offline Demo Preview' : `Protocol v1.0.0`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isDemoMode ? <DemoDataPill label="OFFLINE DEMO MODE" /> : null}
            <Badge variant={badgeVariant}>
              {isLive ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {statusText}
            </Badge>
            {!isDemoMode && connectionState === 'connected_polling' ? (
              <Button variant="ghost" size="sm" onClick={() => void reconnectAgent()}>
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            ) : null}
          </div>
        </header>

        <main
          className={cn(
            'mx-auto max-w-7xl p-4 sm:p-6 lg:p-8',
            settings.compactDensity ? 'space-y-4' : 'space-y-6',
          )}
        >
          {isDemoMode ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/35 bg-warning/10 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-amber-100">
                <FlaskConical className="h-4 w-4 shrink-0 text-warning" />
                <span>
                  <strong className="text-warning">OFFLINE DEMO MODE:</strong> Live Agent telemetry is disconnected. Exit demo mode to connect to 127.0.0.1:4545 or your LAN IP.
                </span>
              </div>
              <Button variant="outline" size="sm" onClick={exitOfflineDemoMode}>
                Reconnect Live Agent
              </Button>
            </div>
          ) : null}

          {!isDemoMode && pendingApprovals.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/45 bg-warning/15 px-4 py-3 text-xs">
              <div className="flex items-center gap-2 text-amber-100">
                <ShieldAlert className="h-4 w-4 shrink-0 text-warning" />
                <span>
                  <strong>{pendingApprovals.length} LAN Pairing Request(s)</strong> waiting for your explicit Host PC approval.
                </span>
              </div>
              <Button variant="primary" size="sm" onClick={() => setActivePage('devices')}>
                Review Pairing Requests
              </Button>
            </div>
          ) : null}

          {children}
        </main>
      </div>

      {/* Mobile Bottom Quick Nav */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-canvas-elevated/95 backdrop-blur-md lg:hidden"
        aria-label="Mobile quick navigation"
      >
        {NAV_ITEMS.slice(0, 4).map((item) => {
          const Icon = item.icon;
          const active = item.key === activePage;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActivePage(item.key)}
              className={cn(
                'flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium',
                active ? 'text-secondary' : 'text-text-muted',
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium text-text-muted"
        >
          <Menu className="h-4 w-4" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
