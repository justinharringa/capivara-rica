import { describe, expect, it } from 'vitest';
import { brParams } from './testParams';
import { canTreat, eatCoxinha, newGame, runWithPolicy, setStanding, stepMonth, choose, treatCost, treatMood } from './sim';
import { capivaraPolicy, gastaoPolicy } from './policies';
import { replay } from './review';
import type { GameState } from './state';

const p = brParams();
function adult(): GameState {
  const s = newGame({ seed: 1, startAge: 18 }, p);
  s.pending = null;
  s.cash = 100000;
  return s;
}
function pass(s: GameState, n: number): void {
  for (let i = 0; i < n; i += 1) {
    s.pending = null;
    stepMonth(s, p);
  }
  s.pending = null;
}

describe('a coxinha once in a while', () => {
  it('costs one snack and lifts a little, and a second in the month does nothing more', () => {
    const s = adult();
    const before = s.wellbeing;
    expect(eatCoxinha(s, p, true)).toBe(2);
    expect(s.cash).toBe(100000 - p.lanchePrice);
    expect(s.wellbeing).toBe(before + 2);
    expect(eatCoxinha(s, p, true)).toBe(0);
    expect(s.wellbeing).toBe(before + 2);
    expect(s.cash).toBe(100000 - 2 * p.lanchePrice);
    expect(s.actions.filter((a) => a.kind === 'coxinha').length).toBe(2);
  });

  it('the third in a month is a tummy ache, gone the next month', () => {
    const eat = (n: number, wellbeing: number): GameState => {
      const s = adult();
      s.wellbeing = wellbeing;
      for (let i = 0; i < n; i += 1) eatCoxinha(s, p);
      return s;
    };
    for (const start of [0, 60, 99]) {
      const two = eat(2, start);
      const three = eat(3, start);
      expect(three.wellbeing).toBe(Math.max(0, two.wellbeing - 3));
      expect(three.log.at(-1)?.key).toBe('coxinha_dor');
      expect(canTreat(three, p)).toBe('mes');
      expect(eatCoxinha(three, p)).toBeNull();
      three.cash = two.cash;
      pass(two, 1);
      pass(three, 1);
      expect(three.wellbeing, `from ${start}`).toBe(two.wellbeing);
      expect(three.flags.coxinhaDor).toBe(0);
      expect(canTreat(three, p)).toBe('ok');
    }
  });

  it('at the ceiling there is nothing to gain, so nothing is taken back later', () => {
    const levels = (coxinha: boolean): number[] => {
      const s = adult();
      s.wellbeing = 100;
      if (coxinha) eatCoxinha(s, p);
      return Array.from({ length: 4 }, () => (pass(s, 1), s.wellbeing));
    };
    expect(levels(true)).toEqual(levels(false));
  });

  it('a save from when the limit was one a month counts the one already eaten', () => {
    const s = adult();
    s.flags.coxinhaMonth = s.month;
    expect(eatCoxinha(s, p)).toBe(0);
    expect(eatCoxinha(s, p)).toBe(-3);
  });

  it('is never bought on credit or from savings', () => {
    const s = adult();
    s.cash = treatCost(s, p) - 1;
    s.cofrinho = 100000;
    expect(canTreat(s, p)).toBe('dinheiro');
    expect(eatCoxinha(s, p)).toBeNull();
    expect(s.cofrinho).toBe(100000);
  });

  it('one right after another stops helping, and a child who buys every day feels nothing new', () => {
    const s = adult();
    eatCoxinha(s, p);
    pass(s, 1);
    s.cash = 100000;
    expect(eatCoxinha(s, p)).toBe(0);
    pass(s, 2);
    s.cash = 100000;
    expect(treatMood(s)).toBe('cedo');
    pass(s, 1);
    s.cash = 100000;
    expect(eatCoxinha(s, p)).toBe(2);
    const kid = newGame({ seed: 1, startAge: 10 }, p);
    kid.cash = 10000;
    setStanding(kid, { lanche: 'compra' });
    expect(eatCoxinha(kid, p)).toBe(0);
    const friday = adult();
    setStanding(friday, { lanche: 'sexta' });
    expect(eatCoxinha(friday, p)).toBe(0);
  });

  it('cannot hold wellbeing up: years of it end where a life without it does', () => {
    const years = (every: number): number => {
      const s = adult();
      for (let i = 0; i < 48; i += 1) {
        s.cash = 1000000;
        if (every && i % every === 0) eatCoxinha(s, p);
        pass(s, 1);
      }
      return s.wellbeing;
    };
    const without = years(0);
    for (const every of [1, 3]) expect(years(every) - without, `every ${every}`).toBeLessThanOrEqual(2);
  });

  it('does not keep another boost alive, and barely moves the average of a life', () => {
    const fade = (coxinha: boolean): number => {
      const s = adult();
      s.wellbeing = 75;
      if (coxinha) eatCoxinha(s, p);
      pass(s, 3);
      return s.wellbeing;
    };
    expect(fade(true)).toBe(fade(false));
    const average = (every: number): number => {
      let sum = 0;
      for (let seed = 1; seed <= 20; seed += 1) {
        const s = newGame({ seed, startAge: 18 }, p);
        while (!s.ended) {
          if (s.pending) choose(s, p, gastaoPolicy.choose(s, p, s.pending));
          else {
            if (every) eatCoxinha(s, p);
            stepMonth(s, p);
          }
          if (every && s.flags.coxinhaMonth !== undefined && treatMood(s) === 'cedo') while (!s.ended && !s.pending && treatMood(s) === 'cedo') stepMonth(s, p);
        }
        sum += s.history.reduce((a, h) => a + h.wellbeing, 0) / s.history.length;
      }
      return sum / 20;
    };
    expect(average(3) - average(0)).toBeLessThan(1.5);
  });

  it('follows prices, and a finished life eats no more', () => {
    const s = adult();
    s.macro.priceIndex = 2;
    expect(treatCost(s, p)).toBe(p.lanchePrice * 2);
    s.ended = true;
    expect(eatCoxinha(s, p)).toBeNull();
  });

  it('is part of the record, so the life replays exactly', () => {
    const s = newGame({ seed: 5, startAge: 18 }, p);
    capivaraPolicy.onStart?.(s, p);
    while (!s.ended) {
      if (s.pending) choose(s, p, capivaraPolicy.choose(s, p, s.pending));
      else {
        if (s.month % 4 === 1) for (let i = 0; i < 1 + (s.month % 3); i += 1) eatCoxinha(s, p, true);
        stepMonth(s, p);
      }
    }
    expect(s.log.some((l) => l.key === 'coxinha_dor')).toBe(true);
    const r = replay(s, p)!;
    expect(r.log).toEqual(s.log);
    expect([r.cash, r.history]).toEqual([s.cash, s.history]);
    expect(s.seed).toBe(5);
    expect(runWithPolicy({ seed: 5, startAge: 18 }, p, capivaraPolicy).actions.some((a) => a.kind === 'coxinha')).toBe(false);
  });
});
