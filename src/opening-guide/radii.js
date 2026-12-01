export const guideRadii = Object.freeze([500, 1000, 1500]);
export const defaultRadius = 1000;

export function radiusLabel(meters) {
  return meters < 1000 ? meters + 'm' : meters / 1000 + 'km';
}
