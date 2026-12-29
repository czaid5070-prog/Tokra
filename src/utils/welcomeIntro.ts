// Pure decision logic for Buyer Storefront Welcome / Welcome Back intro splash

export const TOKRA_VISITED_STORAGE_KEY = 'tokra_visited';
export const TOKRA_INTRO_SHOWN_SESSION_KEY = 'tokra_intro_shown';

export interface WelcomeIntroInput {
  pathname: string;
  search?: string;
  sessionShown: string | null;
  hasVisited: string | null;
}

export interface WelcomeIntroResolution {
  shouldShow: boolean;
  variant: 'first_time' | 'returning' | 'skip';
  headline: string;
  subline: string | null;
}

const NON_STOREFRONT_PREFIXES = ['/admin', '/rider', '/login', '/owner-vault-recovery'];

export function isBuyerStorefrontPath(pathname: string): boolean {
  const normalized = (pathname || '/').trim().toLowerCase();
  return !NON_STOREFRONT_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

export function resolveWelcomeIntroState(input: WelcomeIntroInput): WelcomeIntroResolution {
  if (!isBuyerStorefrontPath(input.pathname)) {
    return { shouldShow: false, variant: 'skip', headline: '', subline: null };
  }

  if (input.search) {
    try {
      const params = new URLSearchParams(input.search);
      if (params.get('autostart') === '1') {
        return { shouldShow: false, variant: 'skip', headline: '', subline: null };
      }
    } catch {
      // ignore malformed query strings
    }
  }

  if (input.sessionShown === '1') {
    return { shouldShow: false, variant: 'skip', headline: '', subline: null };
  }

  if (input.hasVisited === '1') {
    return {
      shouldShow: true,
      variant: 'returning',
      headline: 'Welcome back to Tokra',
      subline: "We've missed you.",
    };
  }

  return {
    shouldShow: true,
    variant: 'first_time',
    headline: 'Welcome to Tokra',
    subline: null,
  };
}
