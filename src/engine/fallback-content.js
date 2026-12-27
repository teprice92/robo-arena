// Starter set used only when src/content/* is missing. Same shapes as the real thing.
const p = (slot, id, name, desc, color, [hp, speed, armor, dash, jump], behavior) =>
  ({ slot, id, name, desc, color, stats: { hp, speed, armor, dash, jump }, behavior });
const none = [0, 0, 0, 0, 0];

export const parts = [
  p('body', 'fb-dart', 'Dart', 'Quick frame with one air dash.', '#f28a2e', [950, 9, 6, 6, 4], { airDashes: 1, dashDuration: 0.2, cloakTime: 0 }),
  p('body', 'fb-shade', 'Shade', 'Two short dashes that hide you.', '#7a55c7', [880, 8, 4, 4, 5], { airDashes: 2, dashDuration: 0.15, cloakTime: 0.25 }),
  p('body', 'fb-block', 'Block', 'Thick plating, no air dash.', '#3b8f8a', [1200, 6, 15, 3, 3], { airDashes: 0, dashDuration: 0.2, cloakTime: 0 }),
  p('gun', 'fb-single', 'Single', 'One fast shot.', '#ffc04d', none, { damage: 46, cooldown: 0.4, speed: 34, pellets: 1, spread: 0, tracking: 6 }),
  p('gun', 'fb-fan', 'Fan', 'Five-shot spread.', '#c58bff', none, { damage: 20, cooldown: 0.7, speed: 22, pellets: 5, spread: 36, tracking: 0 }),
  p('gun', 'fb-seek', 'Seek', 'Slow rounds that curve.', '#5fe0cf', none, { damage: 34, cooldown: 0.65, speed: 16, pellets: 2, spread: 14, tracking: 60 }),
  p('bomb', 'fb-pop', 'Pop', 'Low arc, instant blast.', '#ff6a42', none, { damage: 85, cooldown: 2, radius: 2, arc: 2, fuse: 0 }),
  p('bomb', 'fb-lob', 'Lob', 'Clears tall cover.', '#b3b1ff', none, { damage: 110, cooldown: 3, radius: 3, arc: 6, fuse: 0.6 }),
  p('bomb', 'fb-boom', 'Boom', 'Wide blast after a long fuse.', '#ecc955', none, { damage: 140, cooldown: 4.5, radius: 4, arc: 4, fuse: 1.2 }),
  p('pod', 'fb-beacon', 'Beacon', 'Sharpens tracking nearby.', '#ff9c30', none, { type: 'beacon', cooldown: 6, duration: 3, radius: 6, trackingBonus: 20 }),
  p('pod', 'fb-decoy', 'Decoy', 'Pulls enemy locks.', '#e0c2ff', none, { type: 'decoy', cooldown: 7, duration: 2.5, radius: 8 }),
  p('pod', 'fb-mine', 'Mine', 'Proximity blast.', '#3fcab4', none, { type: 'mine', cooldown: 5, duration: 8, radius: 2, damage: 90 }),
  p('legs', 'fb-skate', 'Skate', 'Fast with a long slide.', '#ff9138', [0, 1, 0, 0, 0], { brakeTime: 0.35, dashCooldown: 1, extraJumps: 0 }),
  p('legs', 'fb-soft', 'Soft', 'Stops at once.', '#9270e6', [0, -0.5, 0, 1, 0], { brakeTime: 0.06, dashCooldown: 0.65, extraJumps: 0 }),
  p('legs', 'fb-spring', 'Spring', 'One extra jump.', '#4fd3e0', [0, 0, 0, 0, 0.8], { brakeTime: 0.18, dashCooldown: 1.4, extraJumps: 1 }),
];

const build = (body, gun, bomb, pod, legs) => ({ body, gun, bomb, pod, legs });
export const commanders = [
  { id: 'taylor', name: 'Taylor', title: 'Racer', colors: { primary: '#ff8000', accent: '#1b2a3f' }, emblem: '🏁',
    signatureBuild: build('fb-dart', 'fb-single', 'fb-pop', 'fb-beacon', 'fb-skate'), taunts: ['Lights out.'] },
  { id: 'marshall', name: 'Marshall', title: 'Fox', colors: { primary: '#7543bf', accent: '#c9f7e8' }, emblem: '🦊',
    signatureBuild: build('fb-shade', 'fb-fan', 'fb-lob', 'fb-decoy', 'fb-soft'), taunts: ['Wrong one.'] },
  { id: 'guest', name: 'Guest', title: 'Visitor', colors: { primary: '#15807f', accent: '#ffe07a' }, emblem: '⚓',
    signatureBuild: build('fb-block', 'fb-seek', 'fb-boom', 'fb-mine', 'fb-spring'), taunts: ['Just visiting.'] },
];

export const arenas = [{
  id: 'fb-shelf', name: 'Cube Shelf', desc: 'Four cubbies and a low divider.', size: [30, 22],
  walls: [
    { x: -7, z: -5, w: 4, d: 4, h: 3.5 }, { x: 7, z: -5, w: 4, d: 4, h: 3.5 },
    { x: -7, z: 5, w: 4, d: 4, h: 3.5 }, { x: 7, z: 5, w: 4, d: 4, h: 3.5 },
    { x: 0, z: 0, w: 2, d: 5, h: 1.4 },
  ],
  theme: { floor: '#bb905f', wall: '#fff5df', accent: '#ff8000', background: '#232336' },
}];
