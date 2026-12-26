import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const CONFIG_PATH = path.join(os.homedir(), '.desckriberc');

export async function loadApiKey(file = CONFIG_PATH): Promise<string | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')).OPENAI_API_KEY ?? null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function saveApiKey(
  apiKey: string,
  file = CONFIG_PATH
): Promise<void> {
  await writeFile(
    file,
    JSON.stringify({ OPENAI_API_KEY: apiKey }, null, 2) + '\n',
    { mode: 0o600 }
  );
  // The mode above only applies to new files.
  await chmod(file, 0o600);
}

export async function clearApiKey(file = CONFIG_PATH): Promise<void> {
  await rm(file, { force: true });
}
