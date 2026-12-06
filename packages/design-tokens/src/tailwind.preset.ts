import type { Config } from 'tailwindcss';

export const jiassTailwindPreset: Partial<Config> = {
  darkMode: ['class'],
  theme: {
    extend: {
      colors: {
        canvas: '#090D18',
        'canvas-elevated': '#0D1322',
        surface: '#111827',
        'surface-hover': '#172136',
        border: '#253047',
        'border-strong': '#334263',
        primary: {
          DEFAULT: '#7C3AED',
          hover: '#8B5CF6',
          foreground: '#FFFFFF',
        },
        secondary: {
          DEFAULT: '#06B6D4',
          hover: '#22D3EE',
          foreground: '#041219',
        },
        success: {
          DEFAULT: '#22C55E',
          foreground: '#052E16',
        },
        warning: {
          DEFAULT: '#F59E0B',
          foreground: '#451A03',
        },
        danger: {
          DEFAULT: '#EF4444',
          foreground: '#FFFFFF',
        },
        'text-primary': '#F8FAFC',
        'text-secondary': '#94A3B8',
        'text-muted': '#64748B',
      },
      fontFamily: {
        sans: ['var(--jiass-font-sans)', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        'glow-primary': '0 0 28px -8px rgba(124, 58, 237, 0.5)',
        'glow-cyan': '0 0 28px -8px rgba(6, 182, 212, 0.45)',
        'card-dark': '0 10px 30px -12px rgba(0, 0, 0, 0.65)',
      },
      backgroundImage: {
        'jiass-grid':
          'linear-gradient(to right, rgba(37, 48, 71, 0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(37, 48, 71, 0.22) 1px, transparent 1px)',
        'jiass-hero':
          'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(124, 58, 237, 0.28), transparent 65%), radial-gradient(ellipse 60% 45% at 80% 10%, rgba(6, 182, 212, 0.16), transparent 60%)',
      },
    },
  },
};

export default jiassTailwindPreset;
