/** How far ahead of the server's clock a device timestamp may be. */
export const MAX_CLIENT_CLOCK_AHEAD_MS = 5 * 60 * 1000;

/**
 * A timestamp sent by the mobile app (e.g. when a sale was printed), parsed
 * and never later than the server's own clock: a phone with a wrong clock or
 * timezone would otherwise date a sale hours into the future, out of every
 * dashboard period. A past timestamp — a sale queued offline and sent later
 * — is kept as is.
 */
export function clampClientTimestamp(iso: string, now: Date = new Date()): Date {
  const date = new Date(iso);
  return date.getTime() > now.getTime() + MAX_CLIENT_CLOCK_AHEAD_MS ? now : date;
}
