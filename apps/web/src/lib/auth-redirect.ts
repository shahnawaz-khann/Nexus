const DEFAULT_AUTHENTICATED_PATH = '/app/command';

/**
 * Validates that a redirect target is a safe, relative same-origin application path
 * and not an auth route, preventing open-redirect vulnerabilities and redirect loops.
 */
export function sanitizeRedirectUrl(
  rawUrl: string | null | undefined,
  fallback: string = DEFAULT_AUTHENTICATED_PATH,
): string {
  if (!rawUrl) {
    return fallback;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }

  if (trimmed === '/sign-in' || trimmed.startsWith('/sign-in/') || trimmed.startsWith('/sign-in?')) {
    return fallback;
  }
  if (trimmed === '/sign-up' || trimmed.startsWith('/sign-up/') || trimmed.startsWith('/sign-up?')) {
    return fallback;
  }

  return trimmed;
}

export function buildSignInUrl(intendedPath?: string | null): string {
  const safeTarget = sanitizeRedirectUrl(intendedPath);
  if (safeTarget === DEFAULT_AUTHENTICATED_PATH) {
    return `/sign-in?redirect_url=${encodeURIComponent(safeTarget)}`;
  }
  return `/sign-in?redirect_url=${encodeURIComponent(safeTarget)}`;
}

export function buildOnboardingUrl(intendedPath?: string | null): string {
  const safeTarget = sanitizeRedirectUrl(intendedPath);
  if (safeTarget === DEFAULT_AUTHENTICATED_PATH || safeTarget.startsWith('/onboarding')) {
    return '/onboarding';
  }
  return `/onboarding?redirect_url=${encodeURIComponent(safeTarget)}`;
}
