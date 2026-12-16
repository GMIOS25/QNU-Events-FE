import * as authModule from '../auth/AuthContext';

function resolveSafeAuthHook() {
  try {
    if (typeof authModule.useOptionalAuth === 'function') {
      return authModule.useOptionalAuth;
    }
  } catch {
    // Legacy unit tests mock AuthContext with only `useAuth`; Vitest throws on missing mock exports.
  }
  return authModule.useAuth;
}

export const useSafeAuth = resolveSafeAuthHook();
