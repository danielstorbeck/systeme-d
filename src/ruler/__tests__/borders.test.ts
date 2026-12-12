import { describe, expect, it } from 'vitest';
import { moveBorder, placeBorders } from '../borders';

/** A ruler with marks at 1.5, 2, 2.5, … and one with marks at whole numbers. */
const half = { origin: 1.5, interval: 0.5 };
const whole = { origin: 0, interval: 1 };

describe('borders', () => {
  it('start on the leftmost mark in view and the mark nearest the middle', () => {
    // The view shows world x 1.2 to 6.2: the leftmost mark is 1.5, the middle 3.7 is nearest 3.5.
    expect(placeBorders(half, { offsetX: 1.2, scale: 100 }, 500)).toEqual({ left: 1.5, right: 3.5 });
  });

  it('keep at least one mark between them when they start', () => {
    expect(placeBorders({ origin: 0, interval: 10 }, { offsetX: 0.5, scale: 1 }, 20)).toEqual({ left: 10, right: 20 });
  });

  it('move one mark at a time, but never onto or past each other', () => {
    const borders = { left: 1.5, right: 3.5 };
    expect(moveBorder(borders, half, 'left', 1)).toEqual({ left: 2, right: 3.5 });
    expect(moveBorder(borders, half, 'right', 1)).toEqual({ left: 1.5, right: 4 });
    const close = { left: 2.5, right: 3 };
    expect(moveBorder(close, half, 'left', 1)).toBe(close);
    expect(moveBorder(close, half, 'right', -1)).toBe(close);
  });

  it('move on the marks of the given ruler, leaving the other border where it is', () => {
    const borders = { left: 2, right: 3.5 };
    expect(moveBorder(borders, whole, 'right', 1)).toEqual({ left: 2, right: 4 });
  });

  it('step from between two marks to the neighbouring mark first, e.g. after the rulers changed', () => {
    const borders = { left: 2, right: 3.5 };
    expect(moveBorder(borders, whole, 'right', -1).right).toBe(3);
    expect(moveBorder(borders, whole, 'right', 2).right).toBe(5);
  });
});
