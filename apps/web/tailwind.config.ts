import type { Config } from 'tailwindcss';
import { jiassTailwindPreset } from '../../packages/design-tokens/src/tailwind.preset';

const config: Config = {
  presets: [jiassTailwindPreset as Config],
  content: ['./src/**/*.{ts,tsx,mdx}'],
  theme: {
    extend: {},
  },
  plugins: [],
};

export default config;
