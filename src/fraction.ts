/** Exact fractions n/d in lowest terms with d > 0; the denominators that occur in the app are small. */
export interface Fraction {
  n: number;
  d: number;
}

export const gcd = (a: number, b: number): number => {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
};

export const frac = (n: number, d = 1): Fraction => {
  if (d < 0) [n, d] = [-n, -d];
  const g = gcd(n, d) || 1;
  return { n: n / g, d: d / g };
};

export const add = (a: Fraction, b: Fraction) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Fraction, b: Fraction) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Fraction, b: Fraction) => frac(a.n * b.n, a.d * b.d);
export const cmp = (a: Fraction, b: Fraction) => a.n * b.d - b.n * a.d;
export const toNumber = (f: Fraction) => f.n / f.d;
export const ZERO = frac(0);

/** The least common multiple of positive fractions: the smallest fraction that is a whole multiple of each. */
export function lcmFraction(fractions: Fraction[]): Fraction {
  const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;
  // lcm(a/b, c/d) = lcm(a, c) / gcd(b, d) for fractions in lowest terms.
  return fractions.reduce((acc, f) => frac(lcm(acc.n, f.n), gcd(acc.d, f.d)));
}

/** The fraction nearest x with a denominator of at most maxDenominator, found by continued fractions. */
export function toFraction(x: number, maxDenominator = 1_000_000): Fraction {
  let [h0, h1, k0, k1] = [0, 1, 1, 0];
  let v = x;
  for (let i = 0; i < 64; i++) {
    const a = Math.floor(v);
    const [h2, k2] = [a * h1 + h0, a * k1 + k0];
    if (k2 > maxDenominator) break;
    [h0, h1, k0, k1] = [h1, h2, k1, k2];
    if (Math.abs(x - h1 / k1) < 1e-9 || v - a < 1e-12) break;
    v = 1 / (v - a);
  }
  return frac(h1, k1);
}
