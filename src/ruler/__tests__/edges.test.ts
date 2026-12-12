import { describe, expect, it } from 'vitest';
import { toNumber } from '../../fraction';
import { chainOf, type RulerChain } from '../chains';
import { attributeEdge, chainInterval, commonPeriod, keepOrAttribute, lineAtOrAfter, nearestLine, onLines } from '../edges';
import { addSubRuler, INITIAL_RULERS, setRatio } from '../rulers';

const sub = (m: number, n: number, offset = 0): RulerChain => [{ ratio: { m, n }, offset }];

describe('edges', () => {
  it('knows the interval of a chain exactly', () => {
    expect(chainInterval([])).toEqual({ n: 1, d: 1 });
    expect(chainInterval(sub(3, 2))).toEqual({ n: 2, d: 3 });
    expect(toNumber(chainInterval([...sub(2, 1), ...sub(3, 1)]))).toBeCloseTo(1 / 6);
  });

  it('tells whether a place is on a line of a chain', () => {
    expect(onLines([], 4)).toBe(true);
    expect(onLines([], 4.5)).toBe(false);
    expect(onLines(sub(3, 2), 1 + 2 / 3)).toBe(true);
    expect(onLines(sub(3, 2), 1.5)).toBe(false);
  });

  it('finds the period all the rulers share', () => {
    expect(commonPeriod([])).toBe(1);
    expect(commonPeriod([sub(3, 1), sub(4, 1)])).toBe(1);
    expect(commonPeriod([sub(3, 2), sub(5, 4)])).toBe(4);
    expect(commonPeriod([sub(3, 1), sub(3, 1)])).toBeCloseTo(1 / 3);
  });

  it('finds lines near a place, never left of the lanes’ start', () => {
    const grid = { origin: 1, interval: 0.5 };
    expect(nearestLine(grid, 2.2)).toBe(2);
    expect(nearestLine(grid, 2.3)).toBe(2.5);
    expect(nearestLine(grid, -3)).toBe(1);
    expect(lineAtOrAfter(grid, 2.1)).toBe(2.5);
    expect(lineAtOrAfter(grid, 2)).toBe(2);
  });

  describe('attributing an edge to a ruler', () => {
    // The main ruler, an eighth ruler (2:1) and a triplet ruler (3:1) under it.
    const rulers = setRatio(setRatio(addSubRuler(addSubRuler(INITIAL_RULERS, 0, 1), 0, 2), 1, { m: 2, n: 1 }), 2, { m: 3, n: 1 });

    it('takes the coarsest ruler with a line there', () => {
      expect(attributeEdge(3, rulers)).toEqual([]);
      expect(attributeEdge(1.5, rulers)).toEqual(chainOf(rulers, 1));
      expect(attributeEdge(1 + 1 / 3, rulers)).toEqual(chainOf(rulers, 2));
    });

    it('else makes a q:1 sub-ruler of the main ruler', () => {
      expect(attributeEdge(1 + 2 / 5, rulers)).toEqual(sub(5, 1));
      expect(attributeEdge(2 + 1 / 6, rulers)).toEqual(sub(6, 1));
      expect(onLines(attributeEdge(2 + 1 / 6, rulers), 2 + 1 / 6)).toBe(true);
    });

    it('keeps the chain an edge is on', () => {
      const chain = sub(3, 1);
      expect(keepOrAttribute(chain, 1 + 1 / 3, rulers)).toBe(chain);
      expect(keepOrAttribute(chain, 1.5, rulers)).toEqual(chainOf(rulers, 1));
    });
  });
});
