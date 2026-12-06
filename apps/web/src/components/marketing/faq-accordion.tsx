'use client';

import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

const FAQ_ITEMS = [
  {
    q: 'Why does JIASS only support LAN remote control in v1?',
    a: 'Keeping control strictly inside your local Wi-Fi/LAN subnet minimizes latency, removes cloud relay attack surfaces, and ensures emulator operations remain under your direct physical network control.',
  },
  {
    q: 'How does the Agent distinguish BlueStacks from MSI App Player if both use HD-Player.exe?',
    a: 'The Windows Agent implements completely separate BlueStacksAdapter and MsiAppPlayerAdapter modules that inspect full executable paths, Windows Registry keys, file metadata, data directories, and instance CLI flags.',
  },
  {
    q: 'Is the Windows Agent hidden or stealth software?',
    a: 'No. The Agent installs transparently as a standard Windows Service ("JIASS Emulator Optimizer Agent"), registers Private-network-scoped firewall rules, and includes clean uninstallation via Windows Add/Remove Programs.',
  },
  {
    q: 'Can optimization profiles corrupt my emulator settings?',
    a: 'Before applying any profile or manual configuration change, the Optimization Engine validates adapter-supported ranges and creates a SHA-256 checksummed configuration backup for one-click restore.',
  },
  {
    q: 'How do mobile phones and secondary laptops connect securely?',
    a: 'The host PC generates a time-limited 6-digit pairing code and QR payload. Your phone or laptop pairs over local Wi-Fi, receives a scoped session that can be revoked anytime, and never touches unrestricted shell execution.',
  },
];

export function FaqAccordion() {
  const [openIndex, setOpenIndex] = React.useState<number | null>(0);

  return (
    <div className="space-y-3">
      {FAQ_ITEMS.map((item, idx) => {
        const isOpen = openIndex === idx;
        return (
          <div
            key={item.q}
            className="overflow-hidden rounded-xl border border-border bg-surface/70 transition-colors hover:border-border-strong"
          >
            <button
              type="button"
              className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
              onClick={() => setOpenIndex(isOpen ? null : idx)}
              aria-expanded={isOpen}
            >
              <span className="text-sm font-semibold text-text-primary sm:text-base">{item.q}</span>
              <ChevronDown
                className={cn(
                  'h-4 w-4 shrink-0 text-text-secondary transition-transform duration-200',
                  isOpen && 'rotate-180 text-secondary',
                )}
              />
            </button>
            {isOpen ? (
              <div className="border-t border-border/60 px-5 py-4 text-sm leading-relaxed text-text-secondary">
                {item.a}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
