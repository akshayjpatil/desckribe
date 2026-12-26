import prompts from 'prompts';
import type { KeyChoice } from './run.js';

export async function askForKey(): Promise<KeyChoice | null> {
  const { action } = await prompts({
    type: 'select',
    name: 'action',
    message: 'How should Desckribe show results?',
    choices: [
      { title: 'Show raw changelogs', value: 'raw' },
      { title: 'Enter my OpenAI API key', value: 'enter' },
      { title: 'Cancel', value: 'cancel' },
    ],
  });

  if (action === 'raw') return { key: 'raw', save: true };
  if (action !== 'enter') return null;

  const { key } = await prompts({
    type: 'password',
    name: 'key',
    message: 'Enter your OpenAI API key:',
  });

  if (!key) return null;

  const { save } = await prompts({
    type: 'confirm',
    name: 'save',
    message: 'Would you like to save this API key for future use?',
    initial: true,
  });

  return { key, save: Boolean(save) };
}
