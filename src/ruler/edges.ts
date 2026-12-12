import { frac, lcmFraction, toFraction, toNumber, type Fraction } from '../fraction';
import { chainGrid, chainOf, type RulerChain } from './chains';
import { composeRatios, orderRulers, UNIT_RATIO, type Grid, type RulerNode } from './rulers';
import { FIRST_MARK } from './viewport';

/**
 * The edges of rectangles: each edge of a rectangle lies on a line of its own ruler, described by a chain. The two
 * edges of a rectangle may lie on different rulers.
 */

/** Tolerance for "on a line", in intervals of the ruler. */
const ON_LINE = 1e-6;

/** The distance between neighbouring lines of the ruler the chain describes, in main-ruler intervals, exactly. */
export function chainInterval(chain: RulerChain): Fraction {
  const ratio = chain.reduce((acc, link) => composeRatios(acc, link.ratio), UNIT_RATIO);
  return frac(ratio.n, ratio.m);
}

/** Whether x lies on a line of the grid. */
export function onGrid(grid: Grid, x: number): boolean {
  const t = (x - grid.origin) / grid.interval;
  return Math.abs(t - Math.round(t)) < ON_LINE;
}

/** Whether x lies on a line of the ruler the chain describes. */
export const onLines = (chain: RulerChain, x: number): boolean => onGrid(chainGrid(chain), x);

/** The line of the grid nearest x, never left of the lanes' start. */
export function nearestLine(grid: Grid, x: number): number {
  const first = Math.ceil((FIRST_MARK - grid.origin) / grid.interval - ON_LINE);
  return grid.origin + Math.max(first, Math.round((x - grid.origin) / grid.interval)) * grid.interval;
}

/** The first line of the grid at or right of x. */
export function lineAtOrAfter(grid: Grid, x: number): number {
  return grid.origin + Math.ceil((x - grid.origin) / grid.interval - ON_LINE) * grid.interval;
}

/**
 * The smallest distance by which every one of the chains' rulers repeats: moving an edge on any of their lines by a
 * whole multiple of it leaves it on a line of its ruler. In main-ruler intervals.
 */
export function commonPeriod(chains: RulerChain[]): number {
  return chains.length === 0 ? 1 : toNumber(lcmFraction(chains.map(chainInterval)));
}

/**
 * A ruler for an edge at x that isn't on a line of its own: the coarsest ruler of the tree that has a line at x (the
 * main ruler included), or else a q:1 sub-ruler of the main ruler, whose lines at mark 1 + k/q include x = 1 + p/q.
 */
export function attributeEdge(x: number, rulers: RulerNode[]): RulerChain {
  let best: { chain: RulerChain; interval: number } | undefined;
  for (const ruler of orderRulers(rulers)) {
    if (!onGrid(ruler, x)) continue;
    if (!best || ruler.interval > best.interval + 1e-12) best = { chain: chainOf(rulers, ruler.node.id), interval: ruler.interval };
  }
  if (best) return best.chain;
  const { d } = toFraction(x - FIRST_MARK);
  return [{ ratio: { m: d, n: 1 }, offset: 0 }];
}

/** The chain if x is on one of its lines, else one from attributeEdge. */
export const keepOrAttribute = (chain: RulerChain, x: number, rulers: RulerNode[]): RulerChain =>
  onLines(chain, x) ? chain : attributeEdge(x, rulers);
