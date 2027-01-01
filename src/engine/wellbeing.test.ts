import { describe, expect, it } from 'vitest';
import { brParams } from './testParams';
import { newGame, stepMonth, choose, runWithPolicy, score, setStanding } from './sim';
import { capivaraPolicy, chooseByTags } from './policies';
import { EVENTS } from './events';
import { deposit, accrueInvestments } from './investments';
import { growthSplit, futureValueOfSeries } from './money';
import { HABIT, LOW_MONTHS_TO_STOP, WELLBEING_BASE, WELLBEING_LOW, averageWellbeing, studyStalls, wellbeingFactors, wellbeingTarget } from './wellbeing';
import { START_AGES, type GameState } from './state';
import strings from '../../content/pt-BR/strings.json';
import texts from '../../content/pt-BR/events.json';

const p = brParams();
const ev = (id: string) => EVENTS.find((e) => e.id === id)!;
const pick = (s: GameState, event: string, choice: string) => {
  const e = ev(event);
  e.choices.find((c) => c.id === choice)!.apply({ s, p }, e.vars?.({ s, p }) ?? {});
};
function adult(): GameState {
  const s = newGame({ seed: 1, startAge: 18 }, p);
  s.pending = null;
  return s;
}
const ids = (s: GameState) => wellbeingFactors(s, p).map((f) => f.id);

describe('wellbeing follows how the player lives', () => {
  it('a purchase fades and a habit stays', () => {
    const run = (choice: string): number[] => {
      const s = newGame({ seed: 1, startAge: 14 }, p);
      s.pending = null;
      s.cash = 1000000;
      pick(s, 'tempo_livre', choice);
      const first = s.wellbeing;
      for (let i = 0; i < 9; i += 1) {
        s.pending = null;
        stepMonth(s, p);
      }
      return [first, s.wellbeing];
    };
    const [bought, boughtLater] = run('comprar') as [number, number];
    const [friends, friendsLater] = run('turma') as [number, number];
    expect(bought).toBeGreaterThan(friends);
    expect(friendsLater).toBeGreaterThan(boughtLater);
  });

  it('debt, a dirty name, a double shift and hoarding pull it down; a reserve pulls it up', () => {
    const s = adult();
    expect(wellbeingTarget(s, p)).toBe(WELLBEING_BASE);
    s.career.job = 'atendente';
    s.career.salary = p.minimumWage;
    s.career.study = { track: 'tecnico', label: 'x', remaining: 9, monthlyCost: 0 };
    s.cash = -100;
    s.negativadoUntilMonth = 50;
    setStanding(s, { savePct: 1 });
    expect(ids(s)).toEqual(expect.arrayContaining(['dupla', 'vermelho', 'nome', 'aperto']));
    expect(wellbeingTarget(s, p)).toBeLessThan(WELLBEING_LOW);
    const calm = adult();
    calm.cash = 100000000;
    expect(ids(calm)).toEqual(['reserva']);
  });

  it('exhaustion halves study speed, blocks a promotion and, after a few months, stops the game to talk', () => {
    const s = adult();
    s.career.job = 'atendente';
    s.career.monthsInJob = 24;
    s.wellbeing = WELLBEING_LOW - 1;
    s.month = 2;
    expect(studyStalls(s)).toBe(true);
    s.month = 3;
    expect(studyStalls(s)).toBe(false);
    expect(ev('promocao').eligible({ s, p })).toBe(false);
    s.flags.mesesExausto = LOW_MONTHS_TO_STOP;
    expect(ev('esgotamento').eligible({ s, p })).toBe(true);
    pick(s, 'esgotamento', 'ajuda');
    expect(ids(s)).toContain('apoio');
    expect(ev('esgotamento').eligible({ s, p })).toBe(false);
  });

  it('two weeks of rest cost a gig worker income and a CLT worker nothing', () => {
    const s = adult();
    s.career.salary = p.salaryIfood;
    s.career.job = 'ifood';
    expect(Number(ev('esgotamento').vars!({ s, p }).custo)).toBeGreaterThan(0);
    s.career.job = 'atendente';
    expect(ev('esgotamento').vars!({ s, p }).custo).toBe(0);
  });

  it('the Capivara lives well, and a miser with the same luck ends richer but worse off', () => {
    let richer = 0;
    for (const startAge of START_AGES) {
      for (let seed = 1; seed <= 8; seed += 1) {
        const capi = runWithPolicy({ seed, startAge }, p, capivaraPolicy);
        const miser = runWithPolicy({ seed, startAge }, p, {
          onStart: (s, pp) => {
            capivaraPolicy.onStart!(s, pp);
            setStanding(s, { savePct: 1, lifestyle: 'economico' }, true);
          },
          choose: (s, pp, stop) => (stop.eventId === 'tempo_livre' ? 'nada' : capivaraPolicy.choose(s, pp, stop)),
        });
        expect(capi.flags.habito).toBe(HABIT.turma);
        expect(averageWellbeing(capi.history), `seed ${seed} start ${startAge}`).toBeGreaterThan(WELLBEING_BASE);
        expect(averageWellbeing(miser.history), `seed ${seed} start ${startAge}`).toBeLessThan(averageWellbeing(capi.history));
        if (score(miser) > score(capi)) richer += 1;
      }
    }
    expect(richer).toBeGreaterThan(18);
  });

  it('names every factor in pt-BR, and every wellbeing choice explains what it did', () => {
    const names = (strings as { app: { wbFactors: Record<string, string> } }).app.wbFactors;
    for (const id of ['estilo', 'turma', 'bico', 'apoio', 'reserva', 'companhia', 'aperto', 'parcelas', 'dupla', 'vermelho', 'nome']) expect(names[id], id).toBeTruthy();
    for (const id of ['esgotamento', 'tempo_livre', 'duas_capivaras']) {
      for (const c of ev(id).choices) expect((texts as Record<string, { choices: Record<string, { result?: string }> }>)[id]!.choices[c.id]!.result, `${id}/${c.id}`).toBeTruthy();
    }
  });
});

describe('compound interest, split by origin', () => {
  it('the split adds up to the future value, and interest on interest overtakes the deposits', () => {
    const r = 0.005;
    const g = growthSplit(0, 10000, r, 40);
    for (const d of g) expect(Math.abs(d.deposited + d.interest + d.onInterest - futureValueOfSeries(10000, r, d.year * 12))).toBeLessThanOrEqual(1);
    expect(g[5]!.onInterest).toBeLessThan(g[5]!.interest);
    expect(g[40]!.onInterest).toBeGreaterThan(g[40]!.deposited);
  });

  it('a month of interest on a fresh deposit is all principal; later part of it is interest on interest', () => {
    const s = adult();
    deposit(s.inv.cdb, 10000000);
    expect(accrueInvestments(s, p)).toBe(0);
    expect(accrueInvestments(s, p)).toBeGreaterThan(0);
    const life = runWithPolicy({ seed: 4, startAge: 10 }, p, capivaraPolicy);
    expect(life.stats.interestOnInterest).toBeGreaterThan(0);
    expect(life.stats.interestOnInterest).toBeLessThan(life.stats.interestEarned);
  });

  it('Lia and Téo deposit the same, and ten more years are worth exactly ten years of growth', () => {
    const s = adult();
    const v = ev('duas_capivaras').vars!({ s, p });
    expect(Number(v.cedo) / Number(v.tarde)).toBeCloseTo(Math.pow(1 + p.realRateLongRun, 10), 3);
    expect(Number(v.tarde)).toBeGreaterThan(Number(v.depositado));
  });

  it('is asked once in every life, and answering changes nothing but the diary', () => {
    for (const startAge of START_AGES) {
      const s = newGame({ seed: 6, startAge }, p);
      let asked = 0;
      while (!s.ended) {
        if (!s.pending) stepMonth(s, p);
        else if (s.pending.eventId === 'duas_capivaras') {
          asked += 1;
          const before = [s.cash, s.wellbeing, score(s)];
          choose(s, p, 'igual');
          expect([s.cash, s.wellbeing, score(s)]).toEqual(before);
        } else choose(s, p, chooseByTags(s.pending, ['capivara', 'capivara2']));
      }
      expect(asked, `start ${startAge}`).toBe(1);
    }
  });

  it('the diary marks the first time interest pays for something everyday', () => {
    const s = runWithPolicy({ seed: 4, startAge: 10 }, p, capivaraPolicy);
    for (const k of ['marco_lanche', 'marco_celular']) expect(s.flags[k], k).toBe(1);
  });
});
