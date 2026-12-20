// Runs a Maestro flow (registration, or the one named on the command line) on a running Android
// emulator. It starts the backend itself, to read the one-time passwords that the mock SMS sender
// prints, and stops it afterwards.
//
// Before running it:
//   1. Start PostgreSQL and Redis (`docker compose up -d --wait`) and an emulator with Expo Go.
//   2. Start the app: EXPO_PUBLIC_API_URL=http://127.0.0.1:3000 npx expo start --port 8082
//   3. Close the app in the emulator if it is open, or it may keep running older code.
//   4. Stop any backend of your own, because this uses port 3000.
/* global fetch */
import { spawn, spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const APP_PORT = 8082;
const API_PORT = 3000;
const START_TIMEOUT_MS = 90_000;

const flowName = process.argv[2] ?? 'registration';
// A new patient every time, or one of the mock hospital. Nothing is sent to the number: the SMS
// sender is a mock.
const mobile = ['known-patient', 'large-text', 'insurance', 'pharmacy', 'video'].includes(flowName)
  ? '9000000001'
  : `9${String(randomInt(1e9)).padStart(9, '0')}`;

const isWindows = process.platform === 'win32';
const backendDirectory = join(import.meta.dirname, '..', '..', 'backend');
const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const adb = join(sdk, 'platform-tools', isWindows ? 'adb.exe' : 'adb');
const maestro = join(homedir(), '.maestro', 'bin', isWindows ? 'maestro.bat' : 'maestro');

async function isBackendUp() {
  return fetch(`http://127.0.0.1:${API_PORT}/health`).then(
    ({ ok }) => ok,
    () => false,
  );
}

let latestCode = '';

async function startBackend() {
  if (await isBackendUp())
    throw new Error(`Stop the backend that is using port ${API_PORT} first.`);
  const backend = spawn(process.execPath, ['dist/main.js'], {
    cwd: backendDirectory,
    env: { ...process.env, OTP_MOCK_PRINT: 'true', PORT: String(API_PORT) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  backend.stdout.on('data', (chunk) => {
    latestCode = /code: (\d{6})/.exec(chunk)?.[1] ?? latestCode;
  });
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!(await isBackendUp())) {
    if (backend.exitCode !== null) throw new Error('The backend stopped. Is the database running?');
    if (Date.now() > deadline) throw new Error('The backend did not start in time.');
    await sleep(500);
  }
  return backend;
}

/** Lets the emulator reach a port of this computer, or no longer. */
function connect(port, isOn = true) {
  const change = isOn
    ? ['reverse', `tcp:${port}`, `tcp:${port}`]
    : ['reverse', '--remove', `tcp:${port}`];
  return spawnSync(adb, change, { stdio: 'inherit' }).status === 0;
}

/**
 * Maestro flows cannot read another program's output, so they ask this for the code. With /offline
 * and /online they cut the app off from the backend, and connect it again.
 */
async function serveCode() {
  const server = createServer(({ url }, response) => {
    if (url === '/offline' || url === '/online') connect(API_PORT, url === '/online');
    response.end(latestCode);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

function runMaestro(variables) {
  const flags = Object.entries(variables).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  const flow = join(import.meta.dirname, `${flowName}.yaml`);
  const options = {
    stdio: 'inherit',
    env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1' },
    shell: isWindows,
  };
  const quote = (text) => (isWindows ? `"${text}"` : text);
  return new Promise((resolve, reject) => {
    const child = spawn(quote(maestro), ['test', ...flags, quote(flow)], options);
    child.on('error', reject);
    child.on('exit', resolve);
  });
}

const build = spawnSync('npm run build --workspace backend', {
  cwd: join(backendDirectory, '..'),
  stdio: 'inherit',
  shell: true,
});
if (build.status !== 0) throw new Error('The backend did not build.');
// The emulator reaches this computer's ports through these.
for (const port of [APP_PORT, API_PORT]) {
  if (!connect(port)) throw new Error('No emulator found. Start one first.');
}

const backend = await startBackend();
const codes = await serveCode();
try {
  process.exitCode = await runMaestro({
    APP_URL: `exp://127.0.0.1:${APP_PORT}`,
    CODE_URL: `http://127.0.0.1:${codes.address().port}`,
    MOBILE: mobile,
  });
} finally {
  codes.close();
  backend.kill();
}
