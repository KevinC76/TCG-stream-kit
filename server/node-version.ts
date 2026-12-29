/** The first release of each line without the known holes that this server is open to. */
const SAFE: Record<number, [minor: number, patch: number]> = { 22: [24, 0], 24: [24, 0], 26: [15, 1] };
const NEWEST = 26;

/**
 * What is wrong with this version of Node.js, or null. CVE-2026-143945: in Node.js 26 before 26.15.1, anybody on the
 * Wi-Fi could break into the server with a message, before any PIN. That one stops the app, the others only warn.
 */
export function nodeProblem(version: string): { stop: boolean; text: string } | null {
  const [major, minor, patch] = version.split('.').map((n) => parseInt(n));
  const safe = SAFE[major];
  if (major > NEWEST || (safe && (minor > safe[0] || (minor === safe[0] && patch >= safe[1])))) return null;
  const how = 'Download the LTS version from https://nodejs.org, install it over the old one, and open this file again.';
  return major === 26
    ? { stop: true, text: `Node.js ${version} has a security hole that could let anybody on the same Wi-Fi into this computer. ${how}` }
    : { stop: false, text: `Node.js ${version} misses security fixes. ${how}` };
}
