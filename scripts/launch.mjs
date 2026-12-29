/** Used by "Start (Windows).bat" and "Start (Mac).command": sets up whatever is missing, then runs the server. */
import { execSync, exec } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname ?? '.', '..');
process.chdir(root);
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`Node.js ${process.versions.node} is too old. Install the latest LTS version from https://nodejs.org`);
  process.exit(1);
}
const stop = (message) => { console.error(`\n${message}`); process.exit(1); };
const { nodeProblem } = await import('../server/node-version.ts');
const problem = nodeProblem(process.versions.node);
if (problem?.stop) stop(problem.text);
const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

// Reinstall only when the dependency list changes, for example after getting a new version.
const lock = readFileSync('package-lock.json', 'utf8');
const stamp = join('node_modules', '.tcg-lock');
const old = 'node_modules.old';
const restoreOld = () => { rmSync('node_modules', { recursive: true, force: true }); renameSync(old, 'node_modules'); };
// The laptop shut down mid-update: go back to the old, complete components.
if (existsSync(old) && !existsSync(stamp)) restoreOld();
if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== lock) {
  console.log('Setting up the app, only needed once...');
  // npm ci deletes node_modules first, so the old version is kept until the new one succeeds.
  try {
    rmSync(old, { recursive: true, force: true });
    if (existsSync('node_modules')) renameSync('node_modules', old);
    // Nothing here needs an install script, and those are how a hijacked package would start.
    run('npm ci --omit=dev --ignore-scripts --no-audit --no-fund --no-update-notifier');
    writeFileSync(stamp, lock);
    rmSync(old, { recursive: true, force: true });
  } catch {
    if (existsSync(old)) restoreOld();
    else if (!existsSync(stamp)) stop('The app could not be set up. Connect the laptop to the internet, then open this file again.');
    console.warn('The update could not be downloaded. Using the existing components; try again when you are online.');
  }
}
try { run('npm run --silent --no-update-notifier build -- --logLevel warn'); } catch {
  if (!existsSync(join('dist', 'index.html'))) stop('The app pages could not be built. Connect the laptop to the internet, then open this file again.');
  console.warn('The latest pages could not be built. Using the previous ones.');
}
const { CATALOGS, IMPORT_VERSION } = await import('../server/cards.ts');
const { readJson } = await import('../server/files.ts');
const versions = readJson(join('data', 'cards', 'versions.json'), {});
const stale = CATALOGS.filter((g) => versions[g] !== IMPORT_VERSION);
if (stale.length) {
  console.log(`Downloading card data: ${stale.join(', ')} (can take a few minutes)...`);
  try { run(`npm run --silent --no-update-notifier cards -- --images ${stale.join(' ')}`); } catch { console.warn('Some card data could not be downloaded. Scoring still works; try again later with: npm run cards -- --images'); }
}
const port = Number(process.env.PORT ?? 3000);
await import('../server/index.ts');
const url = `http://localhost:${port}/control`;
if (!process.env.NO_OPEN) exec(process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`);
