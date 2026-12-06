'use client';

import * as React from 'react';
import { LogOut, Shield } from 'lucide-react';
import type { CloudUser, UserSessionRecord } from '@jiass/contracts';
import { CustomerShell } from '@/components/layout/customer-shell';
import { useAuth } from '@/components/providers/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import { Tabs } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';

export default function CustomerSettingsPage() {
  const { user, refreshSession } = useAuth();
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = React.useState('profile');
  const [fullName, setFullName] = React.useState(user?.fullName ?? '');
  const [sessions, setSessions] = React.useState<UserSessionRecord[]>([]);
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [sessionToRevoke, setSessionToRevoke] = React.useState<string | null>(null);

  const [notifyExpiring, setNotifyExpiring] = React.useState(true);
  const [notifyUpdates, setNotifyUpdates] = React.useState(true);

  React.useEffect(() => {
    if (user?.fullName) setFullName(user.fullName);
  }, [user?.fullName]);

  const loadSessions = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ sessions: UserSessionRecord[] }>('/api/customer/sessions');
      setSessions(res.sessions);
    } catch {
      setSessions([]);
    }
  }, []);

  React.useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) return;
    try {
      await apiRequest<{ user: CloudUser }>('/api/customer/profile', {
        method: 'PATCH',
        body: { fullName: fullName.trim() },
      });
      await refreshSession();
      pushToast({ tone: 'success', title: 'Profile saved in Cloudflare D1' });
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Profile update failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to save profile.',
      });
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 10) {
      setPasswordError('New password must be at least 10 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setPasswordError(null);
    try {
      await apiRequest<{ updated: boolean }>('/api/customer/password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await loadSessions();
      pushToast({
        tone: 'success',
        title: 'Password Updated',
        description: 'Other active browser sessions were revoked.',
      });
    } catch (err) {
      setPasswordError(err instanceof ApiClientError ? err.message : 'Unable to update password.');
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await apiRequest(`/api/customer/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
      pushToast({ tone: 'success', title: 'Browser session revoked' });
      await loadSessions();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Session revocation failed',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  return (
    <CustomerShell title="Account Settings">
      <Tabs
        activeTab={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'profile', label: 'Profile' },
          { id: 'password', label: 'Password Settings' },
          { id: 'sessions', label: 'Session Management', badge: sessions.length },
          { id: 'preferences', label: 'Preferences' },
        ]}
      />

      {activeTab === 'profile' ? (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle>Profile Details</CardTitle>
            <CardDescription>Manage your display name and review email verification status.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleProfileSave} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="prof-name">Full Name</Label>
                <Input id="prof-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="prof-email">Email Address</Label>
                <div className="flex items-center gap-2">
                  <Input id="prof-email" value={user?.email ?? ''} disabled />
                  <Badge variant={user?.emailVerified ? 'success' : 'warning'}>
                    {user?.emailVerified ? 'Verified' : 'Unverified'}
                  </Badge>
                </div>
              </div>
              <Button type="submit" variant="primary">
                Save Profile
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {activeTab === 'password' ? (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle>Password Security</CardTitle>
            <CardDescription>
              Updating your password rotates your PBKDF2 hash and revokes all other sessions in Cloudflare D1.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              {passwordError ? (
                <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-red-200">
                  {passwordError}
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="cur-pw">Current Password</Label>
                <Input
                  id="cur-pw"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-pw">New Password (10+ chars)</Label>
                <Input
                  id="new-pw"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="conf-pw">Confirm New Password</Label>
                <Input
                  id="conf-pw"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary">
                Update Password
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {activeTab === 'sessions' ? (
        <Card className="max-w-3xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-secondary" />
              Active Web Sessions
            </CardTitle>
            <CardDescription>HttpOnly cookie sessions stored in Cloudflare D1 sessions table.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-canvas-elevated p-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-white">{sess.userAgent}</p>
                    {sess.isCurrent ? <Badge variant="secondary">Current Session</Badge> : null}
                  </div>
                  <p className="text-xs text-text-secondary">
                    IP: <span className="font-mono">{sess.ipAddress}</span> • Last active{' '}
                    {formatDateTime(sess.lastSeenAt)}
                  </p>
                </div>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={sess.isCurrent}
                  onClick={() => setSessionToRevoke(sess.id)}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {activeTab === 'preferences' ? (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle>Notification Preferences (UI Preview)</CardTitle>
            <CardDescription>
              Local UI preview — email preference persistence awaits transactional email provider selection.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-start justify-between gap-4 rounded-xl border border-border bg-canvas-elevated p-4">
              <div>
                <p className="text-sm font-medium text-white">License Expiration Reminders</p>
                <p className="text-xs text-text-secondary">Notify 7 days before license expiration.</p>
              </div>
              <input
                type="checkbox"
                checked={notifyExpiring}
                onChange={(e) => setNotifyExpiring(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-border bg-surface text-primary"
              />
            </label>
            <label className="flex items-start justify-between gap-4 rounded-xl border border-border bg-canvas-elevated p-4">
              <div>
                <p className="text-sm font-medium text-white">Windows Agent Release Announcements</p>
                <p className="text-xs text-text-secondary">Receive release notes when signed updates publish.</p>
              </div>
              <input
                type="checkbox"
                checked={notifyUpdates}
                onChange={(e) => setNotifyUpdates(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-border bg-surface text-primary"
              />
            </label>
          </CardContent>
        </Card>
      ) : null}

      <ConfirmDialog
        open={Boolean(sessionToRevoke)}
        onClose={() => setSessionToRevoke(null)}
        onConfirm={() => {
          if (sessionToRevoke) void handleRevokeSession(sessionToRevoke);
        }}
        title="Revoke Browser Session?"
        description="That browser will immediately lose session access in Cloudflare D1."
        confirmLabel="Revoke Session"
        note="Revokes the selected session row in Cloudflare D1."
      />
    </CustomerShell>
  );
}
