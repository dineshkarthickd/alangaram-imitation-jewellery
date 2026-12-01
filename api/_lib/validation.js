export const ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidId(value) {
  return typeof value === 'string' && ID_REGEX.test(value);
}
