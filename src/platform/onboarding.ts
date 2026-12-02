export const ONBOARDING_STORAGE_KEY = 'ripplepose:onboarding-seen:v1';

export function hasSeenOnboarding(): boolean {
  try {
    const val = localStorage.getItem(ONBOARDING_STORAGE_KEY);
    return val === '1' || val === 'true';
  } catch {
    return false;
  }
}

export function markOnboardingSeen(): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // Private mode or blocked storage: ignore.
  }
}

export function resetOnboardingSeen(): void {
  try {
    localStorage.removeItem(ONBOARDING_STORAGE_KEY);
  } catch {
    // Private mode or blocked storage: ignore.
  }
}

export function isE2eSession(): boolean {
  try {
    if (typeof window === 'undefined' || !window.location) return false;
    return new URLSearchParams(window.location.search).has('e2e');
  } catch {
    return false;
  }
}

export function shouldAutoShowWelcome(): boolean {
  return !isE2eSession() && !hasSeenOnboarding();
}
