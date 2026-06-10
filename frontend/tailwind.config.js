/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        gold: {
          primary: 'var(--gold-primary)',
          bright:  'var(--gold-bright)',
          dim:     'var(--gold-dim)',
        },
        danger:   'var(--danger-primary)',
        'bg-card': 'var(--bg-card)',
        'bg-elevated': 'var(--bg-elevated)',
      },
      fontFamily: {
        bebas:  ['"Bebas Neue"', 'sans-serif'],
        cinzel: ['Cinzel', 'serif'],
        noto:   ['"Noto Sans SC"', 'sans-serif'],
      },
      animation: {
        'pulse-gold': 'pulseGold 2s ease-in-out infinite',
        'slide-down': 'slideDown 0.3s ease-out',
        'slide-up':   'slideUp 0.3s ease-out',
        'spin-slow':  'spin 1s linear infinite',
      },
      keyframes: {
        pulseGold: {
          '0%, 100%': { opacity: '1' },
          '50%':      { opacity: '0.6' },
        },
        slideDown: {
          from: { transform: 'translateY(-100%)', opacity: '0' },
          to:   { transform: 'translateY(0)',     opacity: '1' },
        },
        slideUp: {
          from: { transform: 'translateY(0)',     opacity: '1' },
          to:   { transform: 'translateY(-100%)', opacity: '0' },
        },
      },
    },
  },
  plugins: [],
};
