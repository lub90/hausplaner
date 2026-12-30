/** Height of the eyes of a person 1.70 m tall. */
export const EYES = 1.58
/** Space kept between the eyes and a sloping ceiling. */
export const HAIR = 0.12

const ACROSS = 80
const [LEAST, MOST] = [45, 75]

/** Vertical angle of view in degrees for a window of the given width to height. */
export function verticalAngle(aspect: number): number {
  const degrees = (2 * Math.atan(Math.tan((ACROSS * Math.PI) / 360) / aspect) * 180) / Math.PI
  return Math.min(MOST, Math.max(LEAST, degrees))
}
