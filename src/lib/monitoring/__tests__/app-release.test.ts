import { buildAppRelease } from '../app-release';

describe('buildAppRelease', () => {
  it('joins the package version and the short commit', () => {
    expect(
      buildAppRelease('2.16.2', '75b7fcef7b61a0c4d2e9f8a1b3c5d7e9f0a1b2c3'),
    ).toBe('ready-set@2.16.2+75b7fce');
  });

  it('uses the version alone when no commit is given', () => {
    expect(buildAppRelease('2.16.2', undefined)).toBe('ready-set@2.16.2');
    expect(buildAppRelease('2.16.2', '')).toBe('ready-set@2.16.2');
    expect(buildAppRelease('2.16.2', '   ')).toBe('ready-set@2.16.2');
  });

  it('ignores a commit value that is not a git hash', () => {
    expect(buildAppRelease('2.16.2', 'not-a-sha')).toBe('ready-set@2.16.2');
    expect(buildAppRelease('2.16.2', '${GIT_COMMIT_SHA}')).toBe('ready-set@2.16.2');
  });

  it('accepts a short commit and lowercases it', () => {
    expect(buildAppRelease('2.16.2', ' 75B7FCE\n')).toBe('ready-set@2.16.2+75b7fce');
  });

  it('returns undefined without a version, so no release is sent', () => {
    expect(buildAppRelease(undefined, '75b7fce')).toBeUndefined();
    expect(buildAppRelease('', '75b7fce')).toBeUndefined();
  });
});
