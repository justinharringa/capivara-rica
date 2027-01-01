import { describe, expect, it } from 'vitest';
import { brParams } from './testParams';
import { choose, newGame, runWithPolicy, score, setStanding, stepMonth, type Policy } from './sim';
import { EVENTS } from './events';
import { capivaraPolicy } from './policies';
import { migrateSave } from './migrate';
import { costliestDecisions, replay } from './review';
import { START_AGES, type GameState } from './state';

const p = brParams();
const bettor: Policy = {
  onStart: capivaraPolicy.onStart,
  choose: (s, pp, stop) => (stop.eventId === 'tigrinho' ? 'mensal' : stop.eventId === 'parar_apostas' ? 'continuar' : capivaraPolicy.choose(s, pp, stop)),
};
function life(startAge: 14 | 18): GameState {
  const s = newGame({ seed: 1, startAge }, p);
  s.pending = null;
  setStanding(s, { bets: p.betsStake });
  return s;
}
function months(s: GameState, n: number): void {
  for (let i = 0; i < n; i += 1) {
    s.pending = null;
    s.cash = 1000000;
    stepMonth(s, p);
  }
  s.pending = null;
}

describe('a monthly bet costs what it costs in real life', () => {
  it('an adult ends up losing the average bettor loss, and a minor stays at the entry stake', () => {
    const adult = life(18);
    months(adult, 30);
    const real = adult.lastMonth!.betsLost / adult.macro.priceIndex;
    expect(Math.abs(real - p.betsMeanMonthlyLoss)).toBeLessThan(p.betsMeanMonthlyLoss * 0.05);
    const teen = life(14);
    months(teen, 30);
    expect(teen.standing.bets).toBe(p.betsStake);
  });

  it('the same life with a monthly bet ends poorer, from every start age', () => {
    for (const startAge of START_AGES) {
      let poorer = 0;
      const gaps: number[] = [];
      for (let seed = 1; seed <= 30; seed += 1) {
        const without = score(runWithPolicy({ seed, startAge }, p, capivaraPolicy));
        const withBets = score(runWithPolicy({ seed, startAge }, p, bettor));
        gaps.push((without - withBets) / without);
        if (withBets <= without) poorer += 1;
      }
      gaps.sort((a, b) => a - b);
      expect(poorer, `start ${startAge}`).toBeGreaterThanOrEqual(27);
      expect(gaps[15]!, `start ${startAge}: median share of the score`).toBeGreaterThan(0.03);
    }
  });

  it('the end review names the habit once, with a real cost', () => {
    const s = runWithPolicy({ seed: 4, startAge: 10 }, p, bettor);
    const bets = costliestDecisions(s, p, capivaraPolicy)!.filter((d) => d.eventId === 'tigrinho' || d.eventId === 'parar_apostas');
    expect(bets.length).toBe(1);
    expect(bets[0]!.cost).toBeGreaterThan(p.betsMeanMonthlyLoss * 24);
  });

  it('the talk about stopping comes after six months, then yearly, and stopping ends the loss', () => {
    const s = runWithPolicy({ seed: 3, startAge: 18 }, p, bettor);
    const asked = s.log.filter((e) => e.key === 'ev:parar_apostas').map((e) => e.month);
    expect(asked.length).toBeGreaterThan(1);
    for (let i = 1; i < asked.length; i += 1) expect(asked[i]! - asked[i - 1]!).toBeGreaterThanOrEqual(12);
    expect(replay(s, p)!.log).toEqual(s.log);

    const t = life(18);
    months(t, 8);
    const lost = t.flags.betsLostTotal;
    t.pending = { eventId: 'parar_apostas', choices: [{ id: 'parar', tags: [] }], vars: {} };
    choose(t, p, 'parar');
    months(t, 3);
    expect(t.flags.betsLostTotal).toBe(lost);
    expect(t.flags.betsMonths).toBe(0);
    // The money that is gone would have kept growing.
    expect(t.flags.betsForgone!).toBeGreaterThan(lost!);
  });

  it('the stake is about half way after a year, and the diary notes doublings, not inflation', () => {
    const s = life(18);
    months(s, 12);
    const target = p.betsMeanMonthlyLoss / p.betsExpectedLoss;
    const real = s.standing.bets / s.macro.priceIndex;
    expect(real).toBeGreaterThan(target * 0.4);
    expect(real).toBeLessThan(target * 0.7);
    months(s, 100);
    const notes = s.log.filter((e) => e.key === 'apostas_subiram').length;
    expect(notes).toBeGreaterThanOrEqual(2);
    expect(notes).toBeLessThanOrEqual(4);
  });

  it('the talk never takes the place of a random event, and waits for six months of betting', () => {
    const s = life(18);
    let asked = 0;
    for (let i = 0; i < 40; i += 1) {
      s.pending = null;
      s.cash = 1000000;
      const before = s.lastRandomStopMonth;
      stepMonth(s, p);
      if (s.pending && (s.pending as { eventId: string }).eventId === 'parar_apostas') {
        asked += 1;
        expect(s.lastRandomStopMonth).toBe(before);
        expect(s.flags.betsMonths).toBeGreaterThanOrEqual(6);
        choose(s, p, 'continuar');
      }
    }
    expect(asked).toBeGreaterThan(0);
  });

  it('keeps the loss in start-year reais, month by month', () => {
    const s = life(18);
    let sum = 0;
    for (let i = 0; i < 40; i += 1) {
      months(s, 1);
      sum += s.lastMonth!.betsLost / s.macro.priceIndex;
    }
    expect(s.flags.betsLostReal! / sum).toBeGreaterThan(0.98);
    expect(s.flags.betsLostTotal!).toBeGreaterThan(s.flags.betsLostReal! * 1.02);
  });

  it('after two refusals the talk comes every two years, and stopping starts the count again', () => {
    const s = life(18);
    const ok = () => EVENTS.find((e) => e.id === 'parar_apostas')!.eligible({ s, p });
    Object.assign(s.flags, { betsMonths: 20, apostasMonth: 10, apostasSeguiu: 1 });
    s.month = 22;
    expect(ok()).toBe(true);
    s.flags.apostasSeguiu = 2;
    expect(ok()).toBe(false);
    s.month = 34;
    expect(ok()).toBe(true);
    setStanding(s, { bets: 0 });
    months(s, 1);
    expect([s.flags.betsMonths, s.flags.betsNoted, s.flags.apostasSeguiu]).toEqual([0, 0, 0]);
  });

  it('a month without money is not a month of betting', () => {
    const s = life(18);
    s.cash = -5000000;
    stepMonth(s, p);
    expect(s.lastMonth!.betsLost).toBe(0);
    expect(s.flags.betsMonths ?? 0).toBe(0);
    expect(s.standing.bets).toBe(p.betsStake);
  });

  it('a v4 save with past losses keeps them, and an open talk about stopping gains its numbers', () => {
    const s = life(18);
    (s as { version: number }).version = 4;
    s.flags.betsLostTotal = 50000;
    s.macro.priceIndex = 1.25;
    s.pending = { eventId: 'parar_apostas', choices: [{ id: 'parar', tags: [] }], vars: { perdido: 50000 } };
    const m = migrateSave(s, p)!;
    expect(m.flags.betsForgone).toBe(50000);
    expect(m.flags.betsLostReal).toBe(40000);
    expect(m.pending!.vars).toEqual({ perdido: 50000, aposta: p.betsStake, perda: Math.round(p.betsStake * p.betsExpectedLoss) });
  });
});
