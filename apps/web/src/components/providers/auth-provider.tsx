'use client';

import * as React from 'react';
import type { AuthSessionState, CloudUser } from '@jiass/contracts';
import { ApiClientError, apiRequest, setClientCsrfToken } from '@/lib/api-client';
import { useToast } from '@/components/ui/toast';

interface AuthContextValue {
  user: CloudUser | null;
  csrfToken: string | null;
  expiresAt: string | null;
  loading: boolean;
  refreshSession: () => Promise<AuthSessionState | null>;
  applySession: (session: AuthSessionState) => void;
  logout: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { pushToast } = useToast();
  const [user, setUser] = React.useState<CloudUser | null>(null);
  const [csrfToken, setCsrfToken] = React.useState<string | null>(null);
  const [expiresAt, setExpiresAt] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  const applySession = React.useCallback((session: AuthSessionState) => {
    setUser(session.user);
    setCsrfToken(session.csrfToken);
    setExpiresAt(session.expiresAt);
    setClientCsrfToken(session.csrfToken);
  }, []);

  const clearSession = React.useCallback(() => {
    setUser(null);
    setCsrfToken(null);
    setExpiresAt(null);
    setClientCsrfToken(null);
  }, []);

  const refreshSession = React.useCallback(async () => {
    try {
      const data = await apiRequest<AuthSessionState>('/api/auth/me');
      applySession(data);
      return data;
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        clearSession();
        return null;
      }
      clearSession();
      return null;
    } finally {
      setLoading(false);
    }
  }, [applySession, clearSession]);

  React.useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const logout = React.useCallback(async () => {
    try {
      await apiRequest<null>('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear client state even if session already expired on server
    } finally {
      clearSession();
      pushToast({ tone: 'info', title: 'Signed out cleanly' });
    }
  }, [clearSession, pushToast]);

  return (
    <AuthContext.Provider
      value={{
        user,
        csrfToken,
        expiresAt,
        loading,
        refreshSession,
        applySession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
