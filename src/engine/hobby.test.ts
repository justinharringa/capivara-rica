import { describe, expect, it } from 'vitest';
import { brParams } from './testParams';
import { choose, newGame, runWithPolicy, score, stepMonth, type Policy } from './sim';
import { capivaraPolicy } from './policies';
import { costliestDecisions, replay } from './review';
import { EVENTS } from './events';
import { BICO_MONTHS, HOBBIES, HOBBY_MAX, averageWellbeing, hobbyLift, hobbyOf, wellbeingFactors } from './wellbeing';
import { START_AGES, type GameState } from './state';
import strings from '../../content/pt-BR/strings.json';

const p = brParams();
const ev = (id: string) => EVENTS.find((e) => e.id === id)!;
const pick = (s: GameState, event: string, choice: string) => {
  const e = ev(event);
  e.choices.find((c) => c.id === choice)!.apply({ s, p }, e.vars?.({ s, p }) ?? {});
};
const offered = (s: GameState, event: string): string[] => {
  const e = ev(event);
  const v = e.vars?.({ s, p }) ?? {};
  return e.choices.filter((c) => !c.available || c.available({ s, p }, v)).map((c) => c.id);
};
const delta = (s: GameState, id: string): number => wellbeingFactors(s, p).find((f) => f.id === id)?.delta ?? 0;
function adult(): GameState {
  const s = newGame({ seed: 1, startAge: 18 }, p);
  s.pending = null;
  s.cash = 1000000;
  return s;
}
function pass(s: GameState, n: number): void {
  for (let i = 0; i < n; i += 1) {
    s.pending = null;
    stepMonth(s, p);
  }
  s.pending = null;
}
/** The Capivara's life with other answers to some stops. */
const answering = (answers: Record<string, string>): Policy => ({
  onStart: capivaraPolicy.onStart,
  choose: (s, pp, stop) => {
    const a = answers[stop.eventId];
    return a && stop.choices.some((c) => c.id === a) ? a : capivaraPolicy.choose(s, pp, stop);
  },
});

describe('a hobby grows like compound interest', () => {
  it('never shrinks, adds more in the later years than in the first ones, and has a ceiling', () => {
    const years = Array.from({ length: 21 }, (_, y) => hobbyLift(y * 12));
    for (let y = 1; y < years.length; y += 1) expect(years[y]!).toBeGreaterThanOrEqual(years[y - 1]!);
    expect(years[8]! - years[4]!).toBeGreaterThan(years[4]! - years[0]!);
    expect(years[20]).toBe(HOBBY_MAX);
  });

  it('the diary says so each time it grows', () => {
    const s = adult();
    pick(s, 'hobby', 'futebol');
    pass(s, 100);
    const said = s.log.filter((e) => e.key === 'hobby_cresceu').map((e) => e.vars!.pontos);
    expect(said).toEqual([3, 4, 5, 6]);
    expect(delta(s, 'hobby')).toBe(HOBBY_MAX);
  });

  it('guitar and drawing cost once, the others nothing, and none adds a monthly bill', () => {
    for (const [id, price] of [['futebol', 0], ['cozinha', 0], ['violao', p.hobbyGuitarPrice], ['desenho', p.hobbyDrawingPrice]] as const) {
      const s = adult();
      pick(s, 'hobby', id);
      expect(s.cash, id).toBe(1000000 - price);
      expect(hobbyOf(s)).toBe(id);
      const none = adult();
      none.cash = s.cash;
      stepMonth(s, p);
      stepMonth(none, p);
      expect(s.cash, id).toBe(none.cash);
    }
  });

  it('without money the free ones are still there, and a child who saves can buy the guitar', () => {
    const s = adult();
    s.cash = 0;
    expect(offered(s, 'hobby')).toEqual(['futebol', 'cozinha', 'nada']);
    const kid = newGame({ seed: 1, startAge: 10 }, p);
    capivaraPolicy.onStart!(kid, p);
    while (kid.pending?.eventId !== 'hobby') {
      if (kid.pending) choose(kid, p, capivaraPolicy.choose(kid, p, kid.pending));
      else stepMonth(kid, p);
    }
    expect(kid.ageMonths).toBeLessThan(11 * 12);
    expect(kid.pending.choices.map((c) => c.id)).toContain('violao');
  });

  it('switching lifts more today, and staying is worth more later', () => {
    const s = adult();
    pick(s, 'hobby', 'futebol');
    pass(s, 48);
    expect(ev('hobby_novo').eligible({ s, p })).toBe(true);
    expect(offered(s, 'hobby_novo')).not.toContain('futebol');
    const stay = structuredClone(s);
    pick(stay, 'hobby_novo', 'continuar');
    pick(s, 'hobby_novo', 'desenho');
    expect(s.wellbeing).toBeGreaterThan(stay.wellbeing);
    expect(delta(s, 'hobby')).toBe(hobbyLift(0));
    for (const x of [s, stay]) pass(x, 36);
    expect(s.wellbeing).toBeLessThan(stay.wellbeing);
  });

  it('weekend gigs pause the hobby and the lunch, and both come back where they were', () => {
    const s = adult();
    s.career.job = 'atendente';
    s.career.salary = p.minimumWage;
    pick(s, 'hobby', 'futebol');
    pick(s, 'domingo_vovo', 'todo');
    pass(s, 24);
    const practised = s.flags.hobbyMeses;
    pick(s, 'tempo_livre', 'bico');
    expect([delta(s, 'hobby'), delta(s, 'vovo')]).toEqual([0, 0]);
    pass(s, BICO_MONTHS);
    expect(delta(s, 'hobby')).toBe(hobbyLift(24));
    expect(delta(s, 'vovo')).toBe(3);
    expect(s.flags.hobbyMeses! - practised!).toBeLessThanOrEqual(1);
  });

  it('none of the three stops comes in a year of gigs, and none takes the month of another event', () => {
    const s = adult();
    s.month = 20;
    const asked = () => ['domingo_vovo', 'hobby'].map((id) => ev(id).eligible({ s, p }));
    expect(asked()).toEqual([true, true]);
    s.flags.bicoMeses = 3;
    expect(asked()).toEqual([false, false]);
    Object.assign(s.flags, { hobby: 1, hobbyMeses: 40 });
    expect(ev('hobby_novo').eligible({ s, p })).toBe(false);
    s.flags.bicoMeses = 0;
    expect(ev('hobby_novo').eligible({ s, p })).toBe(true);
    for (const id of ['domingo_vovo', 'hobby', 'hobby_novo']) expect(ev(id).kind, id).toBe('idle');
  });

  it('a player with no grandmother to visit says so once, at no cost', () => {
    const s = runWithPolicy({ seed: 3, startAge: 10 }, p, answering({ domingo_vovo: 'sem_vovo' }));
    expect(s.log.filter((e) => e.key === 'ev:domingo_vovo').length).toBe(1);
    const t = adult();
    const before = t.wellbeing;
    pick(t, 'domingo_vovo', 'sem_vovo');
    expect([t.wellbeing, delta(t, 'vovo')]).toEqual([before, 0]);
  });

  it('names every hobby in pt-BR', () => {
    for (const id of HOBBIES) expect((strings as { app: { hobbies: Record<string, string> } }).app.hobbies[id], id).toBeTruthy();
  });
});

describe('hobby and Sunday lunch in whole lives', () => {
  it('make a life better for free: same money as a life without them, more wellbeing', () => {
    for (const startAge of START_AGES) {
      for (let seed = 1; seed <= 6; seed += 1) {
        const withThem = runWithPolicy({ seed, startAge }, p, capivaraPolicy);
        const without = runWithPolicy({ seed, startAge }, p, answering({ hobby: 'nada', domingo_vovo: 'nao' }));
        expect(withThem.flags.vovo).toBe(1);
        expect(hobbyOf(withThem)).toBe('cozinha');
        expect(averageWellbeing(withThem.history), `seed ${seed} start ${startAge}`).toBeGreaterThan(averageWellbeing(without.history));
        if (startAge < 18) expect(score(withThem), `seed ${seed} start ${startAge}`).toBe(score(without));
      }
    }
  });

  it('asks a player who says no again, but years later, and one who says yes never again', () => {
    const no = runWithPolicy({ seed: 3, startAge: 10 }, p, answering({ hobby: 'nada', domingo_vovo: 'as_vezes' }));
    const yes = runWithPolicy({ seed: 3, startAge: 10 }, p, capivaraPolicy);
    for (const id of ['hobby', 'domingo_vovo']) {
      const months = no.log.filter((e) => e.key === `ev:${id}`).map((e) => e.month);
      expect(months.length).toBeGreaterThan(1);
      for (let i = 1; i < months.length; i += 1) expect(months[i]! - months[i - 1]!).toBeGreaterThanOrEqual(60);
      expect(yes.log.filter((e) => e.key === `ev:${id}`).length, id).toBe(1);
    }
  });

  it('a life with a guitar replays exactly, and the end review never calls it a costly decision', () => {
    const s = runWithPolicy({ seed: 5, startAge: 10 }, p, answering({ hobby: 'violao', hobby_novo: 'desenho', domingo_vovo: 'nao' }));
    expect(s.log.some((e) => e.key === 'ch:hobby:violao')).toBe(true);
    expect(replay(s, p)!.history).toEqual(s.history);
    expect(costliestDecisions(s, p, capivaraPolicy)).toEqual([]);
  });
});
