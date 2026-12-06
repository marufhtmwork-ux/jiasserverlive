import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { ToastProvider } from '@/components/ui/toast';
import { AuthProvider } from '@/components/providers/auth-provider';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--jiass-font-sans',
});

export const metadata: Metadata = {
  title: 'JIASS Emulator Optimizer — Commercial Android Emulator Control & Optimization',
  description:
    'Optimize and remotely control BlueStacks and MSI App Player (HD-Player) over your local Wi-Fi/LAN with a transparent Windows background service.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} dark`}>
      <body className="min-h-screen bg-canvas font-sans text-text-primary antialiased selection:bg-primary/40 selection:text-white">
        <ToastProvider>
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
