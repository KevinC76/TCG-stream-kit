import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createApp, lanAddresses } from './app.ts';
import { loadPin } from './store.ts';

const root = join(import.meta.dirname, '..');
const dataDir = process.env.OVERLAY_DATA ?? join(root, 'data');
const distDir = join(root, 'dist');
const port = Number(process.env.PORT ?? 3000);
const pin = loadPin(dataDir);

if (!existsSync(distDir)) console.warn('Tampilan web belum di-build. Jalankan: npm run build');
const { app } = await createApp({ dataDir, pin, port, distDir });
try {
  await app.listen({ port, host: '0.0.0.0' });
} catch (err) {
  const code = (err as NodeJS.ErrnoException).code;
  console.error(code === 'EADDRINUSE' ? `Port ${port} sedang dipakai. Tutup aplikasi lain, atau jalankan dengan PORT=3001.` : err);
  process.exit(1);
}

const ip = lanAddresses()[0] ?? 'IP-LAPTOP';
console.log(`
  Stream overlay siap

  Operator    http://localhost:${port}/control     PIN: ${pin}
  OBS         http://localhost:${port}/overlay
  Skor di HP  http://${ip}:${port}/score/riftbound  (atau /fab, /mtg, /duel-masters)

  Tekan Ctrl+C untuk berhenti. Skor tersimpan otomatis.
`);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => void app.close().then(() => process.exit(0)));
