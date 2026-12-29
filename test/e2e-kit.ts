/** Shared by the browser tests: a server with its own port and data folder, and pages to open on it. Needs Google Chrome. */
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';

export const root = join(import.meta.dirname, '..');
export const PIN = '424242';
export const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const step = (s: string) => console.log('ok ', s);

/** `offset` keeps the ports of test files that run at the same time apart. `fill` puts sample files in the data folder first. */
export async function startKit(offset: number, fill: (data: string) => void = () => {}, obs = { OBS_PORT: '0' } as Record<string, string>) {
  const shots = process.env.SHOTS ?? join(tmpdir(), 'overlay-shots');
  mkdirSync(shots, { recursive: true });
  const data = mkdtempSync(join(tmpdir(), 'overlay-e2e-'));
  fill(data);
  const port = String(Number(process.env.E2E_PORT ?? 3199) + offset);
  const base = `http://localhost:${port}`;
  const errors: string[] = [];
  let server!: ChildProcess;
  const boot = async () => {
    // OBS_PORT=0, or the port of a stand-in: a test must never touch an OBS that is open on this computer.
    server = spawn('node', ['server/index.ts'], { cwd: root, env: { ...process.env, PORT: port, OVERLAY_DATA: data, OVERLAY_PIN: PIN, ...obs }, stdio: ['ignore', 'ignore', 'inherit'] });
    for (let i = 0; i < 50; i++) { try { await fetch(`${base}/api/info`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    throw new Error('server did not start');
  };
  await boot();
  const browser = await chromium.launch({ channel: 'chrome' });
  return {
    base, data, shots, errors, boot,
    kill: (signal?: NodeJS.Signals) => server.kill(signal),
    /** `before` runs before the page loads, for example to stand in for a part of the server. */
    async open(path: string, width: number, height: number, touch = false, before?: (p: Page) => Promise<void>): Promise<Page> {
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      p.on('pageerror', (e) => errors.push(`${path}: ${e.message}`));
      await before?.(p);
      await p.goto(base + path);
      return p;
    },
    async close() {
      await browser.close();
      if (process.platform !== 'win32') server.kill('SIGCONT');
      // The server saves once more while it closes.
      const gone = once(server, 'exit');
      if (server.kill()) await gone;
      rmSync(data, { recursive: true, force: true });
    },
  };
}
