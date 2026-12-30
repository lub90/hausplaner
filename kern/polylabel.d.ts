declare module 'polylabel' {
  /** The point inside the polygon (outer ring, then holes) that is farthest from its edges. */
  export default function polylabel(polygon: number[][][], precision?: number): number[] & { distance: number }
}
