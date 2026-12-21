import type { Config } from 'tailwindcss';
export default { content: ['./src/**/*.{js,ts,jsx,tsx}'], theme: { extend: { colors: { ink:'#172c3c', muted:'#728291', line:'#e7edf0', canvas:'#f6f8f8', teal:'#138b80', tealDark:'#0c6f69' }, boxShadow:{card:'0 8px 30px rgba(21,46,59,.045)'} } }, plugins: [] } satisfies Config;
