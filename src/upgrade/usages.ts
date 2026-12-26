import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export interface Import {
  file: string;
  line: number;
  text: string;
}

const SKIP = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  'vendor',
]);
const SOURCE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|mdx)$/;

/** Lines that import `pkg` or one of its subpaths. */
export async function findUsages(dir: string, pkg: string): Promise<Import[]> {
  const name = pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `(?:\\bfrom\\s*|\\bimport\\s*\\(?\\s*|\\brequire(?:\\.resolve)?\\s*\\(\\s*|\\b(?:jest|vi)\\.mock\\s*\\(\\s*)['"]${name}(?:/[^'"]*)?['"]`
  );
  const usages: Import[] = [];

  const walk = async (folder: string) => {
    const entries = await readdir(folder, { withFileTypes: true });

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(folder, entry.name);

      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name) && !entry.name.startsWith('.')) {
          await walk(full);
        }
      } else if (SOURCE.test(entry.name) && (await stat(full)).size < 1e6) {
        const lines = (await readFile(full, 'utf8')).split('\n');

        lines.forEach((text, i) => {
          if (pattern.test(text)) {
            usages.push({
              file: path.relative(dir, full),
              line: i + 1,
              text: text.trim().slice(0, 200),
            });
          }
        });
      }
    }
  };

  await walk(dir);

  return usages;
}
