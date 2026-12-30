import { BadRequestException } from '@nestjs/common';

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Longest period the sales figures may be asked for (a month, with margin). */
const MAX_STATS_RANGE_DAYS = 92;

export function parsePeriod(start: string, end: string): [Date, Date] {
  const from = new Date(start);
  const to = new Date(end);
  if (from.getTime() >= to.getTime()) {
    throw new BadRequestException('La date de début doit précéder la date de fin.');
  }
  if (to.getTime() - from.getTime() > MAX_STATS_RANGE_DAYS * DAY_MS) {
    throw new BadRequestException(`Période trop longue (${MAX_STATS_RANGE_DAYS} jours au plus).`);
  }
  return [from, to];
}
