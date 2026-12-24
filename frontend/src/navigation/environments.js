export const MATCH_ENVIRONMENT = 'match';
export const FOSTER_ENVIRONMENT = 'foster';

// Each variable is named in full because the build replaces it by name.
const buildEnv = {
  REACT_APP_ENABLE_MATCH: process.env.REACT_APP_ENABLE_MATCH,
  REACT_APP_BUILD_PROFILE: process.env.REACT_APP_BUILD_PROFILE,
};

// The pilot opens Foster only. Production builds hide Match unless
// REACT_APP_ENABLE_MATCH=true; development builds show it unless it is 'false'.
export function isMatchEnabled(env = buildEnv) {
  if (env.REACT_APP_ENABLE_MATCH === 'true') return true;
  if (env.REACT_APP_ENABLE_MATCH === 'false') return false;
  return env.REACT_APP_BUILD_PROFILE !== 'production';
}
export const MATCH_ENABLED = isMatchEnabled();

export function getEnvironmentHomeTab(environment) {
  return environment === FOSTER_ENVIRONMENT ? 'foster' : 'matches';
}
