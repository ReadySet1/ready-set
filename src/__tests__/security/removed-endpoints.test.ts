/**
 * Endpoints removed by the pilot API auth sweep. Each one was reachable
 * without authentication and had no caller in src/ or e2e/:
 *
 * - GET /api/download            — served arbitrary files via an unchecked
 *                                  `path` query param (path traversal).
 * - GET /api/file-uploads/fix-catering-file — hardcoded one-off DB mutation.
 * - POST /api/uploads/image      — mock scaffold, no callers.
 * - getUserFiles server action   — listed any user's files by id.
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';

const removed = [
  'src/app/api/download/route.ts',
  'src/app/api/file-uploads/fix-catering-file/route.ts',
  'src/app/api/uploads/image/route.ts',
  'src/app/actions/getUserFiles.ts',
];

describe('removed unauthenticated endpoints', () => {
  it.each(removed)('%s no longer exists', (relative) => {
    expect(existsSync(path.join(process.cwd(), relative))).toBe(false);
  });
});

describe('removed handlers on routes that still exist', () => {
  // GET /api/file-uploads?path= signed any storage path for any logged-in
  // user, with no ownership check. Only its own tests ever called it.
  it('GET /api/file-uploads is gone', async () => {
    const route = await import('@/app/api/file-uploads/route');
    expect(route).not.toHaveProperty('GET');
  });
});

// Source files under src/, skipping tests so this file does not match itself.
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sourceFiles(full);
    }
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [full]
      : [];
  });
}

describe('removed routes with no remaining callers', () => {
  it('PUT /api/file-uploads/update-entity is gone', () => {
    const route = 'src/app/api/file-uploads/update-entity/route.ts';
    expect(existsSync(path.join(process.cwd(), route))).toBe(false);
  });

  it('no source file calls /api/file-uploads/update-entity', () => {
    const callers = sourceFiles(path.join(process.cwd(), 'src'))
      .filter((file) =>
        readFileSync(file, 'utf8').includes('/api/file-uploads/update-entity'),
      )
      .map((file) => path.relative(process.cwd(), file));
    expect(callers).toEqual([]);
  });

  // The app sends order statuses to CaterValley through the
  // sync-cater-valley-order-status server action. This HTTP entry point had
  // no caller in src/, scripts/ or e2e/.
  it('POST /api/cater-valley/update-order-status is gone', () => {
    const route = 'src/app/api/cater-valley/update-order-status/route.ts';
    expect(existsSync(path.join(process.cwd(), route))).toBe(false);
  });

  it('no source file mentions /api/cater-valley/update-order-status', () => {
    const callers = sourceFiles(path.join(process.cwd(), 'src'))
      .filter((file) =>
        readFileSync(file, 'utf8').includes(
          '/api/cater-valley/update-order-status',
        ),
      )
      .map((file) => path.relative(process.cwd(), file));
    expect(callers).toEqual([]);
  });
});
