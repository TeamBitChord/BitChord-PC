// Vite and Vitest load these eagerly so labels are ready before the first render.
// Electron's esbuild step supplies the same module in desktop/scripts/build.mjs.
export default import.meta.glob('./*.json', { eager: true, import: 'default' });
