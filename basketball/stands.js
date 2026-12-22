// The arena bowl: a lower tier around the court, an upper ring above the
// suites, and who sits where.
import { spectators } from '../src/bowl.js';

export const FLOOR = { hx: 17.6, hz: 11.4, r: 3 };
export const LOWER = { rows: 11, depth: .88, rise: .42, base: .55, spacing: .62, block: 8.5, gap: .6, near: 7, empty: .06 };
export const UPPER = { rows: 8, depth: .88, rise: .62, base: 9.2, offset: 10.6, spacing: .66, block: 9.5, gap: .6, near: 0, empty: .16 };
export const tiers = [[FLOOR, LOWER], [FLOOR, UPPER]];
export const BACK = LOWER.rows * LOWER.depth;

// Premium chairs on the floor itself, across from the benches.
const COURTSIDE = [{ hx: 11.5, hz: 9.75, side: -1 }, { rows: 1, depth: .8, rise: 0, base: 0, spacing: .7, block: 7.6, gap: .5, near: 1, empty: .03 }];
export const seating = [...tiers, COURTSIDE];

export function arenaSeats(random) {
  return spectators(seating, random, seat => ({
    block: seat.x < 0 ? 0 : 1,
    fan: seat.y > UPPER.base - 1 ? .3 : Math.abs(seat.nx) > .7 ? .66 : .38,
    // House lights stay down: only the first rows catch the court lights.
    light: seat.y > UPPER.base - 1 ? .26 : .8 - Math.min(10, seat.row) * .045,
  }));
}
