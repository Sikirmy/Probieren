import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Der Controller liegt unter /play (CONTROLLER_PATH in shared/src/constants.ts).
// In der Entwicklung leitet der Display-Dev-Server /play hierher weiter, damit Handys nur eine Adresse brauchen.
export default defineConfig({
  base: '/play/',
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    allowedHosts: ['.local', '.lan', '.home', '.home.arpa', '.fritz.box'],
  },
  build: {
    target: 'es2020',
    // index.html = Wobble Fair, golf.html = Krawall-Golf
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        golf: fileURLToPath(new URL('./golf.html', import.meta.url)),
      },
    },
  },
});
