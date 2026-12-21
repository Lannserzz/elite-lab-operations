export const SESSION_HOURS = 365 * 24;
// Refresh an active session once a month to limit database writes and cookie updates.
export const SESSION_RENEW_BELOW_HOURS = SESSION_HOURS - 30 * 24;
export const SESSION_MS = SESSION_HOURS * 60 * 60 * 1000;
