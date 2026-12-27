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

  part('gun', 'needleline', 'Needleline', 'A fast single shot with little aim correction.', '#ffb34c',
    [0, 0.4, -1, 0, 0], { damage: 48, cooldown: 0.4, speed: 36, pellets: 1, spread: 0, tracking: 4 }),
  part('gun', 'fanbite', 'Fanbite', 'Catch a sidestep with a wide five-shot fan.', '#cb86ff',
    [0, 0, 0, 0.5, -0.3], { damage: 21, cooldown: 0.72, speed: 23, pellets: 5, spread: 36, tracking: 0 }),
  part('gun', 'twinbuoy', 'Twinbuoy', 'Two slow rounds curve toward the target.', '#52e5d3',
    [30, -0.5, 0, 0, 0], { damage: 34, cooldown: 0.62, speed: 16, pellets: 2, spread: 14, tracking: 60 }),

  part('bomb', 'curbpop', 'Curbpop', 'A low arc and instant impact punish a tight turn.', '#ff6038',
    [-20, 0, 0, 0.4, 0], { damage: 85, cooldown: 2, radius: 2, arc: 2, fuse: 0 }),
  part('bomb', 'moonbell', 'Moonbell', 'Lob over tall cover and leave a delayed blast.', '#adadff',
    [0, -0.3, 0, 0, 0.5], { damage: 110, cooldown: 3, radius: 3, arc: 6, fuse: 0.65 }),
  part('bomb', 'dockquake', 'Dockquake', 'Clear a broad landing zone after a long warning.', '#eec852',
    [0, 0, 2, -0.5, 0], { damage: 145, cooldown: 4.5, radius: 4, arc: 4, fuse: 1.2 }),

  part('pod', 'pitlight', 'Pitlight', 'Mark nearby rivals for stronger gun tracking.', '#ff9621',
    [0, 0.3, 0, 0, -0.3], { type: 'beacon', cooldown: 6, duration: 3, radius: 6, trackingBonus: 20 }),
  part('pod', 'paperdouble', 'Paper Double', 'A false silhouette draws enemy locks.', '#e2baff',
    [-30, 0, 0, 0.6, 0], { type: 'decoy', cooldown: 7, duration: 2.5, radius: 8 }),
  part('pod', 'reefpin', 'Reefpin', 'Guard a lane with a single proximity blast.', '#33ccb3',
    [40, -0.4, 0, 0, 0], { type: 'mine', cooldown: 5, duration: 8, radius: 2, damage: 90 }),

  part('legs', 'slickrail', 'Slickrail', 'Fast straights with a long braking slide.', '#ff872e',
    [0, 1, -2, 0, -0.4], { brakeTime: 0.35, dashCooldown: 1, extraJumps: 0 }),
  part('legs', 'hushstep', 'Hushstep', 'Stop sharply and chain dashes at the cost of running speed.', '#9169ee',
    [0, -0.6, 0, 1, 0], { brakeTime: 0.06, dashCooldown: 0.65, extraJumps: 0 }),
  part('legs', 'springfin', 'Springfin', 'Kick off again in midair with slower dash recovery.', '#46dce8',
    [0, 0, 0, -0.6, 0.8], { brakeTime: 0.18, dashCooldown: 1.4, extraJumps: 1 }),
];

export default parts;
