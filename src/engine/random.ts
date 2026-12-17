/**
 * Deterministic pseudo-random numbers for the generative engine.
 *
 * Every random choice in the engine flows through an {@link Rng} created from a
 * seed, so the same seed and inputs always produce the same music. Use
 * {@link Rng.fork} to give each independent decision (a bar, a track, a motif)
 * its own stream: adding a draw in one place then cannot shift every later
 * choice elsewhere.
 */

/** A seed accepted by {@link createRng}: any string or finite number. */
export type Seed = string | number;

/** A deterministic random source. */
export interface Rng {
  /** Return a float in [0, 1). */
  next(): number;
  /** Return an integer in [min, max], both inclusive. */
  int(min: number, max: number): number;
  /** Return true with probability `probability` (clamped to [0, 1]). */
  chance(probability: number): boolean;
  /**
   * Return a uniformly chosen element.
   * @throws {RangeError} When `items` is empty.
   */
  pick<T>(items: readonly T[]): T;
  /**
   * Return a value chosen in proportion to its non-negative weight.
   * @throws {RangeError} When there are no entries or every weight is zero.
   */
  weighted<T>(entries: readonly (readonly [T, number])[]): T;
  /** Return an independent generator derived from this one's seed and `label`. */
  fork(label: Seed): Rng;
}

/** Hash a seed to an unsigned 32-bit integer (FNV-1a over its string form). */
export function hashSeed(seed: Seed): number {
  const text = String(seed);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// mulberry32: small, fast, and good enough for musical decisions.
function mulberry32(state: number): () => number {
  let current = state >>> 0;
  return () => {
    current = (current + 0x6d2b79f5) >>> 0;
    let mixed = current;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Create a deterministic random generator.
 *
 * @param seed - Any string or number; equal seeds give equal sequences.
 * @returns A generator whose forks depend only on `seed` and the fork labels.
 */
export function createRng(seed: Seed): Rng {
  const root = hashSeed(seed);
  const next = mulberry32(root);
  const rng: Rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (Math.floor(max) - Math.ceil(min) + 1)),
    chance: (probability) => next() < Math.min(1, Math.max(0, probability)),
    pick: (items) => {
      if (items.length === 0) throw new RangeError("Cannot pick from an empty list");
      return items[Math.floor(next() * items.length)];
    },
    weighted: (entries) => {
      const total = entries.reduce((sum, [, weight]) => sum + Math.max(0, weight), 0);
      if (!(total > 0)) throw new RangeError("Weighted choice needs a positive total weight");
      let threshold = next() * total;
      for (const [value, weight] of entries) {
        threshold -= Math.max(0, weight);
        if (threshold < 0) return value;
      }
      return entries[entries.length - 1][0];
    },
    fork: (label) => createRng(`${root}:${String(label)}`),
  };
  return rng;
}
