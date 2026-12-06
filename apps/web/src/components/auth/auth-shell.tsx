import Link from 'next/link';
import { BrandLogo } from '@/components/ui/brand-logo';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface AuthShellProps {
  title: string;
  description: string;
  children: React.ReactNode;
}

export function AuthShell({ title, description, children }: AuthShellProps) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-canvas bg-jiass-hero px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <BrandLogo href="/" subtitle="Cloudflare Edge Portal" />
        <Link href="/" className="text-xs font-medium text-text-secondary hover:text-text-primary">
          Back to Home
        </Link>
      </div>

      <div className="mx-auto my-8 w-full max-w-md space-y-4">
        <Card className="border-border-strong">
          <CardHeader>
            <CardTitle className="text-xl text-white">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent>{children}</CardContent>
        </Card>
      </div>

      <p className="text-center text-xs text-text-muted">
        Secured via Cloudflare Pages Functions, D1, HttpOnly cookies, CSRF &amp; PBKDF2 hashing.
      </p>
    </div>
  );
}
