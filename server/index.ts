import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createApp, lanAddresses } from './app.ts';
import { nodeProblem } from './node-version.ts';
import { obsTarget } from './obs.ts';
import { loadPin } from './store.ts';

const problem = nodeProblem(process.versions.node);
if (problem) console.warn(`\n${problem.text}`);
if (problem?.stop) process.exit(1);

const root = join(import.meta.dirname, '..');
const dataDir = process.env.OVERLAY_DATA ?? join(root, 'data');
const distDir = join(root, 'dist');
const port = Number(process.env.PORT ?? 3000);
const pin = loadPin(dataDir);

if (!existsSync(distDir)) console.warn('The web pages have not been built. Run: npm run build');
const { app } = await createApp({ dataDir, pin, port, distDir, obs: obsTarget() });
try {
  await app.listen({ port, host: '0.0.0.0' });
} catch (err) {
  const code = (err as NodeJS.ErrnoException).code;
  console.error(code === 'EADDRINUSE' ? `Port ${port} is in use. Close the other app, or run with PORT=3001.` : err);
  process.exit(1);
}

const ip = lanAddresses()[0] ?? 'LAPTOP-IP';
console.log(`
  Stream overlay is ready

  Operator    http://localhost:${port}/control     PIN: ${pin}
  OBS         http://localhost:${port}/overlay
  Phones      http://${ip}:${port}/score/riftbound  (or /fab, /mtg, /duel-masters, /pokemon, /one-piece, /gundam, /hero-rush, /lorcana, /yugioh)

  Press Ctrl+C to stop. The score is saved automatically.
`);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => void app.close().then(() => process.exit(0)));
