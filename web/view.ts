/** Height of the eyes of a person 1.70 m tall. */
const EYES = 1.58
/** Space kept between the eyes and a sloping ceiling. */
const HAIR = 0.12

/** Height of the eyes; under a slope one bends down. */
export const eyeHeight = (feet: number, ceiling: number) => Math.min(feet + EYES, ceiling - HAIR)

const ACROSS = 80
const [LEAST, MOST] = [45, 75]

/** Vertical angle of view in degrees for a window of the given width to height. */
export function verticalAngle(aspect: number): number {
  const degrees = (2 * Math.atan(Math.tan((ACROSS * Math.PI) / 360) / aspect) * 180) / Math.PI
  return Math.min(MOST, Math.max(LEAST, degrees))
}
