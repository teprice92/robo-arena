// Centered footprints. The size defines the outer boundary.
export const arenas = [
  {
    id: 'kallax', name: 'KALLAX Console Shelf',
    desc: 'Dodge between four console cubbies and hop the low controller docks on the home shelf.',
    size: [32, 24],
    walls: [
      { x: -7, z: -5, w: 4, d: 4, h: 4 }, { x: 7, z: -5, w: 4, d: 4, h: 4 },
      { x: -7, z: 5, w: 4, d: 4, h: 4 }, { x: 7, z: 5, w: 4, d: 4, h: 4 },
      { x: 0, z: -3, w: 2, d: 4, h: 1.5 }, { x: 0, z: 3, w: 2, d: 4, h: 1.5 },
    ],
    theme: { floor: '#bb905f', wall: '#fff5df', accent: '#ff8000', background: '#232336' },
  },
  {
    id: 'tideyard', name: 'Tideyard',
    desc: 'A floodlit dry dock with staggered breakwaters and a tall central lift.',
    size: [36, 26],
    walls: [
      { x: 0, z: 0, w: 5, d: 5, h: 5 },
      { x: -9, z: -4, w: 2, d: 9, h: 3 }, { x: 9, z: 4, w: 2, d: 9, h: 3 },
      { x: 5, z: -8, w: 7, d: 2, h: 1 }, { x: -5, z: 8, w: 7, d: 2, h: 1 },
    ],
    theme: { floor: '#285568', wall: '#72b9ba', accent: '#ffd452', background: '#091c30' },
  },
];

export default arenas;
