import { mkdir, readFile, rename, unlink, writeFile } from "fs/promises";
import path from "path";

function isNotFoundError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

/**
 * Per-file async mutex.
 *
 * Every writer of a JSON store goes through this so read-modify-write
 * sequences are serialized. Without it, two concurrent requests both read the
 * same array and the second write silently discards the first one (the race
 * that used to lose 23 of 25 folder creates).
 */
const IO_LOCKS = new Map<string, Promise<unknown>>();

export async function withFileLock<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = path.resolve(filePath);
  const previous = IO_LOCKS.get(key) ?? Promise.resolve();

  const run = previous.then(task, task);
  // Keep the chain alive even when a task rejects; callers still see the
  // rejection through `run`.
  IO_LOCKS.set(
    key,
    run.then(
      () => undefined,
      () => undefined
    )
  );

  return run;
}

async function readUnlocked<T>(filePath: string, fallback: T[]): Promise<T[]> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [...fallback];
  } catch (error) {
    if (isNotFoundError(error)) {
      await writeUnlocked(filePath, fallback);
      return [...fallback];
    }
    throw error;
  }
}

async function writeUnlocked<T>(filePath: string, items: T[]): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });

  // Write to a sibling temp file then rename, so a crash mid-write cannot
  // leave a truncated JSON file behind.
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2)}.tmp`;

  try {
    await writeFile(tempPath, JSON.stringify(items, null, 2), "utf8");
    await renameWithRetry(tempPath, filePath);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

/**
 * On Windows, `rename` over a file that another request currently has open
 * fails with EPERM/EBUSY instead of being atomic. A short backoff is enough
 * for the reader to close its handle.
 */
async function renameWithRetry(from: string, to: string): Promise<void> {
  const retryable = new Set(["EPERM", "EBUSY", "EACCES"]);
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 5 || !code || !retryable.has(code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt));
    }
  }
}

export async function readJsonArray<T>(filePath: string, fallback: T[] = []): Promise<T[]> {
  return readUnlocked(filePath, fallback);
}

export async function writeJsonArray<T>(filePath: string, items: T[]): Promise<void> {
  await withFileLock(filePath, () => writeUnlocked(filePath, items));
}

/**
 * Atomic read-modify-write. Use this for every mutation of a JSON store.
 */
export async function updateJsonArray<T>(
  filePath: string,
  fallback: T[],
  mutate: (items: T[]) => T[] | Promise<T[]>
): Promise<T[]> {
  return withFileLock(filePath, async () => {
    const items = await readUnlocked(filePath, fallback);
    const next = await mutate(items);
    await writeUnlocked(filePath, next);
    return next;
  });
}
