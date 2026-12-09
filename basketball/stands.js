// Courtside seats for the shared instanced crowd (src/crowd.js): seven rows
// along each sideline and three behind each basket, with aisle gaps.
export function arenaSeats(random) {
  const people = [];
  for (const side of [-1, 1]) {
    for (let row = 0; row < 7; row++) {
      for (let seat = 0; seat < 25; seat++) {
        if (seat === 6 || seat === 18 || random() < .07) continue;
        people.push({ x: (seat - 12) * 1.27 + random() * .12, y: .675 + row * .57, z: side * ((side > 0 ? 11.25 : 9.1) + row * 1.25),
          facing: (side > 0 ? Math.PI : 0) + (random() - .5) * .35, block: (Math.floor(seat / 6) + side + 1) % 2 });
      }
    }
    for (let row = 0; row < 3; row++) {
      for (let seat = 0; seat < 16; seat++) {
        if (seat === 8 || random() < .12) continue;
        people.push({ x: side * (17.3 + row * 1.55), y: .75 + row * .74, z: (seat - 7.5) * 1.72,
          facing: -side * Math.PI / 2 + (random() - .5) * .3, block: side > 0 ? 1 : 0 });
      }
    }
  }
  return people;
}
