// A logger that replaces every secret value with a mask before the line leaves it.

const MASK = '***';

export function createMasker(secretValues) {
  const values = [...secretValues].filter(Boolean);
  const mask = (text) => values.reduce((out, v) => out.split(v).join(MASK), String(text));
  mask.add = (value) => values.push(value);
  return mask;
}

export function createLogger(sink, mask) {
  return (line) => sink(mask(line));
}
