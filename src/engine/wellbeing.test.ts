import { describe, expect, it } from 'vitest';
import { brParams } from './testParams';
import { lunchSavings, canCommit, newGame, monthlyFixedCosts, monthlyIncome, stepMonth, choose, runWithPolicy, score, setStanding } from './sim';
import { capivaraPolicy, chooseByTags } from './policies';
import { netPay } from './career';
import { costliestDecisions } from './review';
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
const emptyMonth = { month: 0, income: 0, costs: 0, committed: 0, saved: 0, interestEarned: 0, interestOnInterest: 0, interestPaid: 0, betsLost: 0, cashBefore: 0, cashAfter: 0 };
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
    s.lastMonth = { ...emptyMonth, saved: 100 };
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

  it('every factor moves the target by its own amount', () => {
    const cases: Array<[string, number, (s: GameState) => void]> = [
      ['turma', 8, (s) => (s.flags.habito = HABIT.turma)],
      ['hobby', 2, (s) => (s.flags.hobby = 1)],
      ['vovo', 3, (s) => (s.flags.vovo = 1)],
      ['bico', -6, (s) => (s.flags.bicoMeses = 3)],
      ['coxinha', 3, (s) => setStanding(s, { lanche: 'sexta' })],
      ['apoio', 6, (s) => (s.flags.apoioAte = s.month + 1)],
      ['companhia', 4, (s) => (s.flags.juntos = 1)],
      ['estilo', 5, (s) => setStanding(s, { lifestyle: 'folgado' })],
      ['reserva', 5, (s) => (s.cash = 100000000)],
      ['aperto', -6, (s) => (setStanding(s, { savePct: 0.8 }), (s.lastMonth = { ...emptyMonth, saved: 1 }))],
      ['dupla', -6, (s) => ((s.career.job = 'atendente'), (s.career.study = { track: 'tecnico', label: 'x', remaining: 9, monthlyCost: 0 }))],
      ['parcelas', -10, (s) => s.parcelas.push({ id: 'x', label: 'x', amount: 100000, remaining: 3, onCard: false })],
      ['vermelho', -10, (s) => (s.cash = -1)],
      ['nome', -10, (s) => (s.negativadoUntilMonth = s.month + 9)],
      ['apostas', -5, (s) => setStanding(s, { bets: 5000 })],
      ['pais', -8, (s) => (s.flags.paisMonth = s.month)],
    ];
    for (const [id, delta, arrange] of cases) {
      const s = adult();
      arrange(s);
      expect(wellbeingFactors(s, p), id).toEqual([{ id, delta }]);
    }
  });

  it('an exhausted student moves half as fast through the course', () => {
    const s = adult();
    s.career.study = { track: 'superiorPublica', label: 'x', remaining: 40, monthlyCost: 0 };
    for (let i = 0; i < 12; i += 1) {
      s.pending = null;
      s.wellbeing = 10;
      stepMonth(s, p);
    }
    expect(s.career.study?.remaining).toBe(34);
  });

  it('weekend gigs pay every month for a year, then the weekends come back; asking for help ends them too', () => {
    const s = adult();
    s.career.job = 'atendente';
    s.career.salary = p.minimumWage;
    const before = monthlyIncome(s, p);
    s.flags.habito = HABIT.turma;
    pick(s, 'tempo_livre', 'bico');
    expect(ids(s)).not.toContain('turma');
    expect(monthlyIncome(s, p) - before).toBe(p.bicoWeekPay);
    const t = structuredClone(s);
    for (let i = 0; i < 12; i += 1) {
      expect(monthlyIncome(s, p) - netPay(s, p), `month ${i}`).toBe(p.bicoWeekPay);
      s.pending = null;
      stepMonth(s, p);
    }
    expect(monthlyIncome(s, p)).toBe(netPay(s, p));
    expect(ids(s)).toContain('turma');
    pick(t, 'esgotamento', 'ajuda');
    expect(monthlyIncome(t, p)).toBe(before);
  });

  it('gig pay does not back a loan', () => {
    const s = adult();
    s.career.job = 'atendente';
    s.career.salary = 200000;
    const offers = Array.from({ length: 200 }, (_, i) => i * 1000);
    const before = offers.map((x) => canCommit(s, p, x));
    expect(new Set(before).size).toBe(2); // the range covers both a yes and a no
    pick(s, 'tempo_livre', 'bico');
    expect(monthlyIncome(s, p)).toBeGreaterThan(netPay(s, p));
    expect(offers.map((x) => canCommit(s, p, x))).toEqual(before);
  });

  it('a Friday coxinha costs a fifth of the daily cantina, as a child and as an adult', () => {
    for (const startAge of [10, 14, 18] as const) {
      const s = newGame({ seed: 1, startAge }, p);
      setStanding(s, { lanche: 'casa' });
      const without = monthlyFixedCosts(s, p);
      setStanding(s, { lanche: 'sexta' });
      expect(monthlyFixedCosts(s, p) - without, `start ${startAge}`).toBe((p.lanchePrice * p.schoolDaysPerMonth) / 5);
    }
  });

  it('in the red the coxinha waits: no cost, no lift, and it comes back on its own', () => {
    const s = adult();
    const without = monthlyFixedCosts(s, p);
    setStanding(s, { lanche: 'sexta' });
    s.cash = -1;
    expect(monthlyFixedCosts(s, p)).toBe(without);
    expect(ids(s)).not.toContain('coxinha');
    s.cash = 0;
    expect(ids(s)).toContain('coxinha');
    // A whole month: the salary makes the account positive for a moment, and still no charge.
    const month = (lanche: 'sexta' | 'casa', cash: number): GameState => {
      const m = adult();
      m.career.job = 'atendente';
      m.career.salary = 200000;
      setStanding(m, { lanche });
      m.cash = cash;
      stepMonth(m, p);
      return m;
    };
    expect(month('sexta', -100000).lastMonth!.costs).toBe(month('casa', -100000).lastMonth!.costs);
    expect(month('sexta', 100000).lastMonth!.costs - month('casa', 100000).lastMonth!.costs).toBe((p.lanchePrice * p.schoolDaysPerMonth) / 5);
  });

  it('an adult is offered the coxinha once settled: employed, not in the red, and without one already', () => {
    const s = adult();
    s.career.job = 'atendente';
    const offered = () => ev('coxinha').eligible({ s, p });
    expect(offered()).toBe(false);
    s.month = 7;
    expect(offered()).toBe(true);
    s.cash = -1;
    expect(offered()).toBe(false);
    s.cash = 0;
    s.career.job = 'nenhum';
    expect(offered()).toBe(false);
    s.career.job = 'atendente';
    setStanding(s, { lanche: 'sexta' });
    expect(offered()).toBe(false);
  });

  it('the exhaustion stop waits 25 months, so it does not fall in step with the yearly review', () => {
    const s = adult();
    s.flags.mesesExausto = LOW_MONTHS_TO_STOP;
    s.flags.esgotamentoMonth = 1;
    s.month = 25;
    expect(ev('esgotamento').eligible({ s, p })).toBe(false);
    s.month = 26;
    expect(ev('esgotamento').eligible({ s, p })).toBe(true);
  });

  it('the end review never blames a packed lunch', () => {
    const s = runWithPolicy({ seed: 11, startAge: 10 }, p, { onStart: capivaraPolicy.onStart, choose: (x, pp, stop) => (stop.eventId === 'lanche' ? 'casa' : stop.eventId === 'coxinha' ? 'nao' : capivaraPolicy.choose(x, pp, stop)) });
    expect(costliestDecisions(s, p, capivaraPolicy)).toEqual([]);
  });

  it('the Capivara eats her Friday coxinha all her life, and is asked about it exactly once', () => {
    for (const startAge of START_AGES) {
      const s = runWithPolicy({ seed: 2, startAge }, p, capivaraPolicy);
      expect(s.standing.lanche, `start ${startAge}`).toBe('sexta');
      expect(s.log.filter((e) => e.key === 'ev:lanche' || e.key === 'ev:coxinha').length, `start ${startAge}`).toBe(1);
    }
  });

  it('a bill the parents cover is a reason on screen that month, and gone once the money is there', () => {
    const s = newGame({ seed: 1, startAge: 14 }, p);
    s.pending = null;
    s.hasPhone = true;
    setStanding(s, { lanche: 'compra' });
    stepMonth(s, p);
    expect(ids(s)).toContain('pais');
    s.pending = null;
    s.cash = 1000000;
    stepMonth(s, p);
    expect(ids(s)).not.toContain('pais');
  });

  it('tiredness is asked about at most every two years, and the yearly review never goes missing', () => {
    const s = adult();
    s.career.job = 'atendente';
    s.career.study = { track: 'tecnico', label: 'x', remaining: 9, monthlyCost: 0 };
    pick(s, 'cansaco', 'menos');
    s.month = 10;
    s.flags.cansacoMonth = 10;
    expect(ev('cansaco').eligible({ s, p })).toBe(false);
    for (const startAge of START_AGES) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const life = runWithPolicy({ seed, startAge }, p, { onStart: capivaraPolicy.onStart, choose: (x, pp, stop) => (stop.eventId === 'estudar' ? 'nada' : capivaraPolicy.choose(x, pp, stop)) });
        const ages = life.log.filter((e) => e.key === 'ev:revisao_anual').map((e) => e.ageMonths / 12 - 0.5);
        // A graduation or a job offer can take one month; never two reviews in a row.
        for (let i = 1; i < ages.length; i += 1) expect(ages[i]! - ages[i - 1]!, `start ${startAge} seed ${seed}`).toBeLessThanOrEqual(4);
        expect(ages.length).toBeGreaterThanOrEqual([15, 17, 19, 21, 23, 25, 27, 29].filter((a) => a >= startAge).length - 2);
      }
    }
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
    for (const id of ['estilo', 'turma', 'hobby', 'vovo', 'coxinha', 'bico', 'apoio', 'reserva', 'companhia', 'aperto', 'parcelas', 'dupla', 'vermelho', 'nome', 'apostas', 'pais']) expect(names[id], id).toBeTruthy();
    for (const id of ['esgotamento', 'tempo_livre', 'coxinha', 'duas_capivaras', 'hobby', 'hobby_novo', 'domingo_vovo']) {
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

  it('the lunch money saved is what the cantina would really take, for a child, a teen and a teen with a job', () => {
    const kid = newGame({ seed: 6, startAge: 10 }, p);
    const teen = newGame({ seed: 6, startAge: 14 }, p);
    const worker = newGame({ seed: 6, startAge: 14 }, p);
    worker.career.job = 'aprendiz';
    worker.career.salary = 80000;
    const full = p.lanchePrice * p.schoolDaysPerMonth;
    for (const [s, gasto] of [[kid, p.mesadaMonthly], [teen, p.mesadaMonthly + 4 * p.mesadaYearlyStep], [worker, full]] as const) {
      const v = ev('lanche').vars!({ s, p });
      const friday = (p.lanchePrice * p.schoolDaysPerMonth) / 5;
      expect([v.casaAno1, v.casaAno4, v.sextaAno1, v.sextaAno4]).toEqual([[gasto, 1], [gasto, 4], [gasto - friday, 1], [gasto - friday, 4]].map(([m, y]) => lunchSavings(m!, y!, p)));
      setStanding(s, { lanche: 'casa' });
      const home = monthlyFixedCosts(s, p);
      setStanding(s, { lanche: 'compra' });
      expect(monthlyFixedCosts(s, p) - home).toBe(gasto);
    }
    const interest = (years: number) => lunchSavings(p.mesadaMonthly, years, p) - p.mesadaMonthly * 12 * years;
    expect(interest(1)).toBeGreaterThan(0);
    expect(interest(4)).toBeGreaterThan(4 * interest(1));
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
