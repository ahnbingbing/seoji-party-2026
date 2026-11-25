import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
// GitHub Pages(main 브랜치의 /docs)에 올릴 정적 파일을 만든다. React 대신 가벼운 Preact로 빌드한다.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { react: 'preact/compat', 'react-dom/client': 'preact/compat/client', 'react-dom': 'preact/compat', 'react/jsx-runtime': 'preact/jsx-runtime' } },
  build: { target: 'es2019', outDir: 'docs', emptyOutDir: true },
})
