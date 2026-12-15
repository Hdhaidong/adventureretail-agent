/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0a0a0c',
        card: 'rgba(28,28,30,0.66)',
        line: 'rgba(255,255,255,0.08)',
        ink: '#f5f5f7',
        sub: 'rgba(235,235,245,0.5)',
        accent: '#0a84ff',
      },
      borderRadius: {
        card: '16px',
        pill: '999px',
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'Segoe UI', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
