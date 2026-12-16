import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vitest/config';

// Ports wie in shared/src/constants.ts (DEV_PORTS).
const CONTROLLER = 'http://localhost:5174';
const SERVER = 'http://localhost:8787';
// Neben "localhost" und IP-Adressen auch übliche Rechnernamen im Heimnetz zulassen.
const LAN_HOSTS = ['.local', '.lan', '.home', '.home.arpa', '.fritz.box'];

// `vite --mode https` (npm run dev:https): selbst erzeugtes Zertifikat, damit Handys Gyro-Zielen und
// "Bildschirm wach halten" bekommen – die gibt der Browser nur über HTTPS frei.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'https' ? [basicSsl({ name: 'krawall-open' })] : [],
  server: {
    host: true, // auch im WLAN erreichbar, damit Handys später beitreten können
    port: 5173,
    strictPort: true,
    allowedHosts: LAN_HOSTS,
    proxy: {
      // Ein Ursprung für alles: /play -> Controller, /ws + /health -> Relay-Server.
      // Der Beitritts-Link lautet /play?room=XXXX; der Controller-Server erwartet seinen Basispfad /play/.
      // ws: Auch das Hot-Reload des Controllers läuft hierüber – Handys brauchen so nur diesen einen Port.
      '/play': { target: CONTROLLER, ws: true, rewrite: (path) => path.replace(/^\/play(?=\?|$)/, '/play/') },
      '/ws': { target: SERVER, ws: true },
      '/health': { target: SERVER },
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000, // Rapier bringt sein WASM eingebettet mit
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
}));
