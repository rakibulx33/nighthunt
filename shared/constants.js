// Tile ids and every gameplay tuning number. Change balance here.
export const TILE = 32;

export const T = {
  GRASS: 0, WOOD: 1, CONCRETE: 2, METAL: 3, DIRT: 4,
  WALL: 10, TREE: 11, OBST: 12,
  BUSH: 20, DOOR: 21, HIDE: 22, GLASS: 23,
};

// Per-surface footstep loudness, and whether it keeps footprints.
export const SURFACE = {
  grass: { noise: 0.6, prints: true },
  dirt: { noise: 0.7, prints: true },
  wood: { noise: 1.0, prints: false },
  concrete: { noise: 0.9, prints: false },
  metal: { noise: 1.5, prints: false },
};

export const MAPS = [
  { id: 'forest', name: 'Dark Forest' },
  { id: 'hospital', name: 'Abandoned Hospital' },
  { id: 'school', name: 'Haunted School' },
  { id: 'village', name: 'Empty Village' },
  { id: 'factory', name: 'Abandoned Factory' },
  { id: 'house', name: 'Haunted House' },
];

export const WEATHER = {
  clear: { name: 'Clear night', vision: 1, noise: 1, fuzz: 1, printLife: 12 },
  rain: { name: 'Rain', vision: 0.9, noise: 0.7, fuzz: 1.6, printLife: 7 },
  fog: { name: 'Fog', vision: 0.65, noise: 1, fuzz: 1.3, printLife: 12 },
  storm: { name: 'Thunderstorm', vision: 0.88, noise: 0.7, fuzz: 1.6, printLife: 7 },
};

export const C = {
  TICK: 30, SNAP_EVERY: 2, DT: 1 / 30,
  MIN_PLAYERS: 3, MAX_PLAYERS: 10,
  R_HUNTER: 11, R_SURV: 10,

  // speeds, px/s
  SPD_WALK: 95, SPD_SNEAK: 55, SPD_SPRINT: 165, SPD_CRAWL: 32,
  SPD_HUNTER: 118, SPD_LISTEN: 62, BUSH_SLOW: 0.8,
  STAM_DRAIN: 28, STAM_REGEN: 14, STAM_DELAY: 1, STAM_UNLOCK: 30,

  // vision, px
  HUNTER_AWARE: 70, CONE_RANGE: 300, CONE_HALF: (37.5 * Math.PI) / 180,
  SURV_VIEW: 170, HIDDEN_VIEW: 60, BEAM_SEEN: 520, FLASH_VIEW: 450,

  // noise radii, px
  N_WALK: 75, N_SPRINT: 260, N_BUSH: 130, N_HUNTER: 150, N_DOOR: 150,
  N_STONE: 290, N_SHOT: 760, N_HIDE: 70, N_GLASS: 210,
  STRIDE: 38,

  // hiding and finding
  DWELL_TIME: 1.2, DWELL_RANGE: 45, EXPOSED_TIME: 4, BUMP: 16,
  HIDE_REACH: 46, SEARCH_REACH: 46, SEARCH_CD: 1.2, HIDE_CD: 0.4,

  // gun
  MAG: 3, RESERVE: 5, RELOAD: 1.5, FIRE_CD: 0.6, SPREAD: (3 * Math.PI) / 180, GUN_RANGE: 520,
  // downed
  BLEED: 15, REVIVE_TIME: 4, FINISH_TIME: 2.5, TOUCH_REACH: 32,
  // abilities
  SENSOR_CD: 25, SENSOR_TIME: 3, SENSOR_RANGE: 320,
  STONES: 3, STONE_DIST: 220, STONE_TIME: 0.45, PING_CD: 3, PING_LIFE: 5,

  // round
  HEAD_START: 8,
  INTRO: 4, ROUND_END: 7, RESULTS: 30,
  PTS_WIN: 3, PTS_KILL: 1, PTS_ESCAPE: 2, PTS_REVIVE: 1, PTS_REPAIR: 1, PTS_TRAP: 2, PTS_CORRUPT: 1, PTS_DOWN: 1,
  // the exit gate
  EXIT_R: 46, EXIT_TIME: 2.2, N_GATE: 170, GATE_NOISE_EVERY: 1.4, GATE_SEQ: 8, GATE_SEQ_KO: 3,
  EXIT_SPAWN_MIN: 14 * TILE, HUNTER_SPAWN_MIN: 10 * TILE,
  // power switches: survivors repair them together, the hunter corrupts them
  SW_R: 40, N_REPAIR: 150, REPAIR_NOISE_EVERY: 1.3, REPAIR_TEAM: [0, 1, 1.7, 2.2],
  SURGE_MIN: 3.5, SURGE_MAX: 6.5, SURGE_GREEN0: 0.55, SURGE_GREEN1: 0.9, SURGE_END: 1.2, SURGE_COST: 0.08, N_BANG: 280,
  CORRUPT_TIME: 3, CORRUPT_TAKE: 0.5, FLARE_LIFE: 2,
  // traps: lure the hunter into them
  PICK_R: 30, SET_TIME: 1.2, SPRING_R: 18, SNARE_TIME: 4, MAX_TRAPS: 3, DISARM_TIME: 1.5, TRAP_SEE: 70, N_SNAP: 320,
  KO_TIME: 15, ENRAGED_TIME: 20, ENRAGED_SPD: 1.15, BOOST_TIME: 15, BOOST_SPD: 1.1,
  // the hunter's lockdown of the gate
  LOCK_HOLD: 3, LOCK_TIME: 15,
  // the director: the game leans against whoever is winning
  THREAT_SPD: 0.04, ADRENALINE_REGEN: 0.25, STALL_TIME: 50, STALL_EVERY: 20,
};

export const COLORS = ['#5ec8ff', '#ffd166', '#7ee081', '#ff8fab', '#c79bff', '#ffa65c', '#5ee0c8', '#e8e8e8', '#b7d65a', '#f07cf0'];

/** A player who is out of the round: eliminated or escaped through the gate. */
export const gone = (p) => p.state === 'dead' || p.state === 'escaped';

export const solid = (t) => t === T.WALL || t === T.TREE || t === T.OBST || t === T.HIDE;

export function surfaceOf(t) {
  switch (t) {
    case T.GRASS: case T.BUSH: case T.TREE: return 'grass';
    case T.DIRT: return 'dirt';
    case T.METAL: return 'metal';
    case T.CONCRETE: case T.OBST: case T.GLASS: return 'concrete';
    default: return 'wood';
  }
}
