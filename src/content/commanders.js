export const commanders = [
  {
    id: 'taylor', name: 'Taylor', title: 'Papaya Polesitter',
    colors: { primary: '#ff8000', accent: '#152234' }, emblem: '🏁',
    signatureBuild: { body: 'polecat', gun: 'needleline', bomb: 'curbpop', pod: 'pitlight', legs: 'slickrail' },
    secondaryBuild: { body: 'apexwing', gun: 'gridpulse', bomb: 'kerbskip', pod: 'pitflash', legs: 'latebrake' },
    taunts: ['I timed that gap.', 'One lap. No misses.', 'You left the inside open.',
      'Papaya in your mirrors!', 'Box this lap. You need it.', 'That was my out-lap.'],
  },
  {
    id: 'marshall', name: 'Marshall', title: 'Kitsune Operative',
    colors: { primary: '#7543bf', accent: '#caffea' }, emblem: '🦊',
    signatureBuild: { body: 'veilfox', gun: 'fanbite', bomb: 'moonbell', pod: 'paperdouble', legs: 'hushstep' },
    secondaryBuild: { body: 'embermask', gun: 'wispfork', bomb: 'ghostplum', pod: 'tailshade', legs: 'mistpads' },
    taunts: ['Wrong fox.', 'Keep watching that doorway.', 'My shadow says thanks.',
      'Count the tails again.', 'That mask was empty.', 'You heard the bell too late.'],
  },
  {
    id: 'guest', name: 'Guest', title: 'Harbor Warden',
    colors: { primary: '#137e82', accent: '#ffe073' }, emblem: '⚓',
    signatureBuild: { body: 'keelback', gun: 'twinbuoy', bomb: 'dockquake', pod: 'reefpin', legs: 'springfin' },
    secondaryBuild: { body: 'keelback', gun: 'wispfork', bomb: 'kerbskip', pod: 'reefpin', legs: 'latebrake' },
    taunts: ['Dock’s closed.', 'Mind the tide.', 'I saved you a landing spot.',
      'Last ferry just left.', 'You drifted past the buoy.', 'I know every piling here.'],
  },
];

export default commanders;
