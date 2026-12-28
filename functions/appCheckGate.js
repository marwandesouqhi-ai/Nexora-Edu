'use strict';
/**
 * App Check for every callable, switched by one setting so it can be turned on, and off again, without a code change.
 * APP_CHECK_MODE in functions/.env.<project>, then deploy the functions:
 *   off      (default) nothing is checked
 *   monitor  calls without a valid token are allowed and counted in the logs
 *   enforce  calls without a valid token are refused
 * The steps before "enforce" are in docs/security-rollout.md. The emulators never check: they have no reCAPTCHA.
 */
const MODES = new Set(['off', 'monitor', 'enforce']);

function appCheckMode(env = process.env) {
  if (env.FUNCTIONS_EMULATOR === 'true') return 'off';
  const mode = String(env.APP_CHECK_MODE || 'off').trim().toLowerCase();
  return MODES.has(mode) ? mode : 'off';
}

/** False only when the call must be refused. `request.app` is set by the Functions SDK after it verified the token. */
function appCheckAllows(request, name, env = process.env, log = console.warn) {
  const mode = appCheckMode(env);
  if (mode === 'off' || request.app) return true;
  log(`app-check missing (${mode}):`, name || 'unknown');
  return mode !== 'enforce';
}

module.exports = { appCheckMode, appCheckAllows };
