/**
 * Worker build shim for opentype.js's optional Node `fs` require (only used by
 * Font.prototype.save, which this project never calls).
 */
const unavailable = (): never => {
  throw new Error('filesystem access is not available in the Workers runtime');
};

export const writeFileSync = unavailable;
export const readFileSync = unavailable;
export default { writeFileSync, readFileSync };
