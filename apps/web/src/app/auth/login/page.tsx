'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2, LogIn } from 'lucide-react';
import type { AuthSessionState } from '@jiass/contracts';
import { AuthShell } from '@/components/auth/auth-shell';
import { useAuth } from '@/components/providers/auth-provider';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';

export default function LoginPage() {
  const router = useRouter();
  const { applySession } = useAuth();
  const { pushToast } = useToast();

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [needsVerify, setNeedsVerify] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Password is required.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setNeedsVerify(false);

    try {
      const session = await apiRequest<AuthSessionState>('/api/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      applySession(session);
      pushToast({ tone: 'success', title: `Signed in as ${session.user.fullName}` });
      router.push(session.user.role === 'admin' ? '/admin' : '/dashboard');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
        if (err.code === 'AUTH_EMAIL_UNVERIFIED') {
          setNeedsVerify(true);
        }
      } else {
        setError('Unable to reach Cloudflare Pages Functions API.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Sign in to JIASS"
      description="Access your licenses, bound Windows PCs, and Agent downloads."
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? (
          <div className="space-y-2 rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-red-200">
            <p>{error}</p>
            {needsVerify ? (
              <Link href="/auth/verify-email" className="inline-block font-semibold text-secondary underline">
                Open Email Verification Page
              </Link>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="login-email">Email Address</Label>
          <Input
            id="login-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="login-password">Password</Label>
            <Link href="/auth/forgot-password" className="text-xs text-secondary hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-2.5 top-2.5 text-text-muted hover:text-text-primary"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
          {submitting ? 'Signing In...' : 'Sign In'}
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-text-secondary">
          <span>Need an account?</span>
          <Link href="/auth/register" className="font-medium text-secondary hover:underline">
            Create an account
          </Link>
        </div>
      </form>
    </AuthShell>
  );
}
