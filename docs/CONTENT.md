# Robo Arena v0.2.0 content

Import the read-only arrays `parts`, `commanders` and `arenas` from their matching
`src/content/*.js` modules. Each array is also the default export. Resolve saved
builds by stable part ID and check the slot. All colors are six-digit hex strings.
Emblems are text glyphs.

## Signature builds

Commander | Body | Gun | Bomb | Pod | Legs
---|---|---|---|---|---
Taylor | Polecat RS | Needleline | Curbpop | Pitlight | Slickrail
Marshall | Veilfox | Fanbite | Moonbell | Paper Double | Hushstep
Guest | Keelback | Twinbuoy | Dockquake | Reefpin | Springfin

Taylor trades armor and braking for straight-line speed. Pitlight helps land
Needleline shots around a contested corner. Marshall can draw locks with a
decoy, dash under cloak and fire a close fan. Guest can mine a route around
cover and double-jump over it, but has no air dash.

The original presets remain in `signatureBuild`. Each `secondaryBuild` uses
the same five slot keys and can be passed directly to the build resolver.

Commander | Body | Gun | Bomb | Pod | Legs
---|---|---|---|---|---
Taylor | Apexwing | Gridpulse | Kerbskip | Pitflash | Latebrake
Marshall | Embermask | Wispfork | Ghost Plum | Tailshade | Mistpads
Guest | Keelback | Wispfork | Kerbskip | Reefpin | Latebrake

Taylor’s papaya qualifying setup sacrifices HP for fast straights and late
braking. Fire Gridpulse through Pitflash’s short tracking window. Marshall’s
kitsune setup trades a second air dash for longer concealment. Leave a
double behind and use two extra hops to line up a high lob. Guest can
brake at a mine and cover the approach with short, frequent blasts.

## Combat conventions

Sum one part per slot. The body supplies base values and other parts supply
signed modifiers. HP is starting health, armor is percentage damage reduction,
speed is ground units per second, dash is distance per dash and jump is apex
height. Times are seconds, distances use arena units and damage is before armor.

- Body sets air dashes per airtime, duration per dash and cloak time from
  dash start. Zero cloak time disables concealment.
- Gun fires pellets across the full spread in degrees. Damage is per pellet,
  speed is projectile speed and tracking is maximum turn in degrees per second.
- Bomb arc is peak height above the launch-to-target line. Fuse starts on
  landing. Radius measures the blast from its center.
- Pod radius defines the effect area during its lifetime. A beacon adds
  tracking in degrees per second against targets inside. A decoy attracts
  nearby locks. A mine detonates once on proximity.
- Legs set time to brake to rest, minimum interval between dash starts and
  additional jumps before landing. Weapon and pod cooldowns start on use.

## Arenas

The origin is floor center. Size gives full width along X and depth along Z.
The engine supplies the perimeter. Walls are interior boxes centered at
(x, z) with full width w, depth d and height h from the floor. Theme keys
are floor, wall, accent and background.

KALLAX (32 × 24) has four tall cubbies and low central docks.
Tideyard (36 × 26) blocks the center and offsets the side lanes.
Bloomcoil Conservatory (34 × 30) leaves a six-unit firing lane between
orchid beds with staggered gaps to the outer paths.
All three layouts have rotational symmetry.

Run `node --test tests/content.test.mjs` with Node 24. Tests cover schema,
references, cover bounds and all 3,125 loadout totals. Each part beats
every same-slot alternative on at least one stat and loses on another.
Combat balance still needs playtesting.
