import { DAY, randomHash } from "./meterproof";

/**
 * 40 days of SAMPLE readings for the demo.
 * Story: the household used 190 units in the correct 30-day cycle (protected slab),
 * then 50 more units by day 38. The DISCO read the meter late (day 38) AND printed
 * 258 units on the bill, more than the meter really moved.
 */
export const DEMO_START_VALUE = 10_000;
export const DEMO_DAYS = [0, 3, 6, 10, 13, 17, 20, 24, 27, 30, 33, 36, 38, 40];
export const DEMO_BILL = { readingDay: 38, billedUnits: 258, disco: "LESCO", area: "Johar Town, Lahore" };

function valueOnDay(d: number): number {
  if (d <= 30) return DEMO_START_VALUE + Math.round((190 * d) / 30);
  return DEMO_START_VALUE + 190 + Math.round((50 * (d - 30)) / 8);
}

/** Day 0 = local midnight 40 days ago, so the last reading (day 40) is today. */
export function demoCycleStart(): number {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  return Math.floor(midnight.getTime() / 1000) - 40 * DAY;
}

export function buildDemoReadings() {
  const start = demoCycleStart();
  const values: bigint[] = [];
  const times: bigint[] = [];
  const hashes: `0x${string}`[] = [];
  for (const d of DEMO_DAYS) {
    values.push(BigInt(valueOnDay(d)));
    times.push(BigInt(start + d * DAY));
    hashes.push(randomHash()); // stands in for the SHA-256 of a meter photo
  }
  return { values, times, hashes, start };
}
