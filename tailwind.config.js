/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'tone-bg': '#1e1e2e',
        'tone-sidebar': '#181825',
        'tone-surface': '#313244',
        'tone-border': '#45475a',
        'tone-text': '#cdd6f4',
        'tone-subtext': '#a6adc8',
        'tone-accent': '#89b4fa',
        'tone-accent2': '#cba6f7',
        'tone-green': '#a6e3a1',
        'tone-red': '#f38ba8',
        'tone-yellow': '#f9e2af',
        'tone-peach': '#fab387',
      },
    },
  },
  plugins: [],
};
