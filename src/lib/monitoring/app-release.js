// Builds the release name sent with every error event, so an error can be tied
// to the version and commit that produced it.
//
// Plain CommonJS on purpose: next.config.js requires this file at config-load
// time, before any TypeScript is compiled.

const APP_NAME = 'ready-set';
const GIT_HASH = /^[0-9a-f]{7,40}$/i;

/**
 * @param {string | undefined} version package.json version, e.g. "2.16.2"
 * @param {string | undefined} commitSha git commit of the build, when known
 * @returns {string | undefined} "ready-set@2.16.2+75b7fce", "ready-set@2.16.2",
 *   or undefined when there is no version (no release is sent then)
 */
function buildAppRelease(version, commitSha) {
  const cleanVersion = typeof version === 'string' ? version.trim() : '';
  if (!cleanVersion) return undefined;

  const cleanSha = typeof commitSha === 'string' ? commitSha.trim() : '';
  if (!GIT_HASH.test(cleanSha)) return `${APP_NAME}@${cleanVersion}`;

  return `${APP_NAME}@${cleanVersion}+${cleanSha.slice(0, 7).toLowerCase()}`;
}

module.exports = { buildAppRelease };
