// Every number that changes with difficulty lives here. `skill` scales how well bots play.
export const DIFFS = {
  easy: { id: 'easy', name: 'Easy', blurb: 'Fewer switches, a slower hunter, plenty of time', switches: 2, repair: 9, snares: 2, hSpd: 0.92, hBeam: 0.9, head: 12, ammo: 10, locks: 0, time: 270, skill: 0.6 },
  normal: { id: 'normal', name: 'Normal', blurb: 'The intended game', switches: 3, repair: 8, snares: 3, hSpd: 1, hBeam: 1, head: 8, ammo: 8, locks: 1, time: 240, skill: 0.7 },
  hard: { id: 'hard', name: 'Hard', blurb: 'Slower repairs, a sharper hunter, less time', switches: 3, repair: 10, snares: 3, hSpd: 1.02, hBeam: 1.02, head: 6, ammo: 7, locks: 2, time: 210, skill: 0.9 },
  nightmare: { id: 'nightmare', name: 'Nightmare', blurb: 'Slow repairs, a fast hunter, a ticking clock', switches: 3, repair: 12, snares: 4, hSpd: 1.05, hBeam: 1.05, head: 5, ammo: 6, locks: 2, time: 180, skill: 1.05 },
};
export const DIFF_IDS = Object.keys(DIFFS);
export const diffOf = (id) => DIFFS[id] || DIFFS.normal;
