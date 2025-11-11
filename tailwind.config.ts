import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui'],
        sans: ['"Inter"', 'ui-sans-serif', 'system-ui']
      },
      boxShadow: {
        glow: '0 0 20px rgba(59, 130, 246, 0.35)',
        soft: '0 10px 40px rgba(79, 70, 229, 0.12)'
      },
      backdropBlur: {
        18: '18px'
      }
    }
  },
  plugins: []
};

export default config;
