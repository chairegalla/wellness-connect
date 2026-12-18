import { existsSync } from 'node:fs';

// Import this first in main.ts: some modules read their settings as soon as they are imported.
// Real environment variables win over the file. Deployed environments have no .env file.
if (existsSync('.env')) process.loadEnvFile('.env');
