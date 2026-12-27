// Bodies set base stats. Equipment contributes signed modifiers.
function part(slot, id, name, desc, color, [hp, speed, armor, dash, jump], behavior) {
  return { id, slot, name, desc, color, stats: { hp, speed, armor, dash, jump }, behavior };
}

export const parts = [
  part('body', 'polecat', 'Polecat RS', 'Carry speed through a long, precise air dash.', '#ff8000',
    [980, 9, 8, 6, 4], { airDashes: 1, dashDuration: 0.22, cloakTime: 0 }),
  part('body', 'veilfox', 'Veilfox', 'Blink out of sight on each of two short air dashes.', '#764ac4',
    [900, 8, 5, 4, 5], { airDashes: 2, dashDuration: 0.15, cloakTime: 0.24 }),
  part('body', 'keelback', 'Keelback', 'Heavy plating trades air dashes for staying power.', '#218d91',
    [1200, 6, 16, 3, 3], { airDashes: 0, dashDuration: 0.18, cloakTime: 0 }),

  part('body', 'apexwing', 'Apexwing', 'Sprint on the flat with a low jump and a short, sharp dash.', '#ff790e',
    [930, 10, 7, 5, 3], { airDashes: 1, dashDuration: 0.14, cloakTime: 0 }),
  part('body', 'embermask', 'Embermask', 'One long cloak per dash covers a slower approach.', '#613899',
    [1040, 7, 10, 4, 4], { airDashes: 1, dashDuration: 0.28, cloakTime: 0.42 }),

  part('gun', 'needleline', 'Needleline', 'A fast single shot with little aim correction.', '#ffb34c',
    [0, 0.4, -1, 0, 0], { damage: 48, cooldown: 0.4, speed: 36, pellets: 1, spread: 0, tracking: 4 }),
  part('gun', 'fanbite', 'Fanbite', 'Catch a sidestep with a wide five-shot fan.', '#cb86ff',
    [0, 0, 0, 0.5, -0.3], { damage: 21, cooldown: 0.72, speed: 23, pellets: 5, spread: 36, tracking: 0 }),
  part('gun', 'twinbuoy', 'Twinbuoy', 'Two slow rounds curve toward the target.', '#52e5d3',
    [30, -0.5, 0, 0, 0], { damage: 34, cooldown: 0.62, speed: 16, pellets: 2, spread: 14, tracking: 60 }),

  part('gun', 'gridpulse', 'Gridpulse', 'Walk rapid straight shots onto a moving target.', '#ffab32',
    [-40, 0.6, 0, 0, 0], { damage: 20, cooldown: 0.17, speed: 30, pellets: 1, spread: 0, tracking: 0 }),
  part('gun', 'wispfork', 'Wispfork', 'Three converging sparks hit hard between long reloads.', '#ac85ff',
    [0, 0, 1, -0.3, 0], { damage: 38, cooldown: 0.96, speed: 20, pellets: 3, spread: 20, tracking: 32 }),

  part('bomb', 'curbpop', 'Curbpop', 'A low arc and instant impact punish a tight turn.', '#ff6038',
    [-20, 0, 0, 0.4, 0], { damage: 85, cooldown: 2, radius: 2, arc: 2, fuse: 0 }),
  part('bomb', 'moonbell', 'Moonbell', 'Lob over tall cover and leave a delayed blast.', '#adadff',
    [0, -0.3, 0, 0, 0.5], { damage: 110, cooldown: 3, radius: 3, arc: 6, fuse: 0.65 }),
  part('bomb', 'dockquake', 'Dockquake', 'Clear a broad landing zone after a long warning.', '#eec852',
    [0, 0, 2, -0.5, 0], { damage: 145, cooldown: 4.5, radius: 4, arc: 4, fuse: 1.2 }),

  part('bomb', 'kerbskip', 'Kerbskip', 'Skim a tiny blast into successive corners.', '#ff6325',
    [0, 0.3, -1, 0, 0], { damage: 54, cooldown: 1.25, radius: 1.5, arc: 1.2, fuse: 0 }),
  part('bomb', 'ghostplum', 'Ghost Plum', 'A high toss bursts on landing in a tight circle.', '#ee93ec',
    [25, 0, 0, 0, -0.3], { damage: 124, cooldown: 3.4, radius: 2.3, arc: 7, fuse: 0 }),

  part('pod', 'pitlight', 'Pitlight', 'Mark nearby rivals for stronger gun tracking.', '#ff9621',
    [0, 0.3, 0, 0, -0.3], { type: 'beacon', cooldown: 6, duration: 3, radius: 6, trackingBonus: 20 }),
  part('pod', 'paperdouble', 'Paper Double', 'A false silhouette draws enemy locks.', '#e2baff',
    [-30, 0, 0, 0.6, 0], { type: 'decoy', cooldown: 7, duration: 2.5, radius: 8 }),
  part('pod', 'reefpin', 'Reefpin', 'Guard a lane with a single proximity blast.', '#33ccb3',
    [40, -0.4, 0, 0, 0], { type: 'mine', cooldown: 5, duration: 8, radius: 2, damage: 90 }),

  part('pod', 'pitflash', 'Pitflash', 'A small beacon gives a brief burst of strong tracking.', '#ffc144',
    [0, 0, -1, 0.4, 0], { type: 'beacon', cooldown: 4, duration: 1.5, radius: 4, trackingBonus: 48 }),
  part('pod', 'tailshade', 'Tailshade', 'Leave a lingering double to draw locks at close range.', '#dbc2ff',
    [0, -0.2, 0, 0, 0.4], { type: 'decoy', cooldown: 9, duration: 4, radius: 5 }),

  part('legs', 'slickrail', 'Slickrail', 'Fast straights with a long braking slide.', '#ff872e',
    [0, 1, -2, 0, -0.4], { brakeTime: 0.35, dashCooldown: 1, extraJumps: 0 }),
  part('legs', 'hushstep', 'Hushstep', 'Stop sharply and chain dashes at the cost of running speed.', '#9169ee',
    [0, -0.6, 0, 1, 0], { brakeTime: 0.06, dashCooldown: 0.65, extraJumps: 0 }),
  part('legs', 'springfin', 'Springfin', 'Kick off again in midair with slower dash recovery.', '#46dce8',
    [0, 0, 0, -0.6, 0.8], { brakeTime: 0.18, dashCooldown: 1.4, extraJumps: 1 }),
  part('legs', 'latebrake', 'Latebrake', 'Brake deep into turns with quick stops but slow dash recovery.', '#ff9122',
    [-50, 0.6, 0, 0.3, 0], { brakeTime: 0.08, dashCooldown: 1.25, extraJumps: 0 }),
  part('legs', 'mistpads', 'Mistpads', 'Two extra hops trade height for midair changes of course.', '#9877dd',
    [0, -0.4, 1, 0, -0.5], { brakeTime: 0.14, dashCooldown: 1.1, extraJumps: 2 }),
];

export default parts;
