// Picks a look for each part from what it does. New parts from content get a
// fitting model without the renderer knowing their ids. No Three.js here.

export function bodyStyle({ behavior: b }) {
  if (b.cloakTime >= 0.35) return 'mask';                  // hooded, long cloak
  if (b.cloakTime > 0) return 'fox';
  if (b.airDashes === 0) return 'heavy';
  return b.dashDuration < 0.18 ? 'wing' : 'racer';         // short sharp dash: swept wings
}
export function gunStyle({ behavior: b }) {
  if (b.pellets >= 4) return 'fan';
  if (b.pellets === 3) return 'fork';
  if (b.tracking >= 30) return 'seeker';
  return b.cooldown < 0.25 ? 'rapid' : 'rail';
}
export function bombStyle({ behavior: b }) {
  if (b.radius >= 4) return 'keg';
  if (b.arc >= 5) return b.fuse > 0 ? 'bell' : 'plum';
  return b.radius < 1.8 ? 'puck' : 'cone';
}
export const podStyle = ({ behavior: b }) => b.type;
export function legStyle({ behavior: b }) {
  if (b.extraJumps >= 2) return 'pads';
  if (b.extraJumps === 1) return 'spring';
  if (b.brakeTime >= 0.3) return 'skate';
  return b.dashCooldown > 1 ? 'disc' : 'paw';
}
export const STYLES = { body: bodyStyle, gun: gunStyle, bomb: bombStyle, pod: podStyle, legs: legStyle };
