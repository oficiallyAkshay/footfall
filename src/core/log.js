// A logger that replaces every secret value with a mask before the line leaves it.

export const MASK = '***';

export function createMasker(secretValues) {
  const values = [...secretValues].filter(Boolean);
  return (text) => values.reduce((out, v) => out.split(v).join(MASK), String(text));
}

export function createLogger(sink, mask) {
  return (line) => sink(mask(line));
}
