import { OpenAI } from 'openai';
import type { Summarizer } from './types.js';

export function openAiSummarizer(apiKey: string): Summarizer {
  const client = new OpenAI({ apiKey });

  return async (system, user) => {
    const result = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0.5,
    });

    return result.choices[0].message.content ?? '';
  };
}
