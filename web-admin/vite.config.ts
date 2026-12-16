import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Platform-owner console — standalone app, builds to dist/.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/functions'],
          react: ['react', 'react-dom', '@tanstack/react-query'],
        },
      },
    },
  },
  server: { port: 5174, host: true, allowedHosts: ['.nip.io', 'admin.nexora-edu.web.com'] },
});
