import { z } from 'zod';

// Only input errors are safe to show to the importing admin.
export class ChampionImportError extends Error {
  override name = 'ChampionImportError';
}

// Never let a later row silently replace an earlier row in the same file.
export function requireUniqueKeys(keys: (string | number)[], label: string) {
  const seen = new Set<string | number>();
  for (const key of keys) {
    if (seen.has(key)) throw new ChampionImportError(`Duplicate ${label}: ${key}`);
    seen.add(key);
  }
}

export function validateImport<T>(schema: z.ZodType<T>, data: unknown, label: string): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  // A file can contain thousands of invalid rows. Report the first failing path.
  const first = new z.ZodError(result.error.issues.slice(0, 1));
  throw new ChampionImportError(`Invalid ${label}: ${z.prettifyError(first)}`);
}

export function readImportJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ChampionImportError(`Invalid ${label}: expected valid JSON`);
  }
}
