import { type Centavos, annualToMonthly, instalment, interestOn, futureValueOfSeries } from './money';
import type { Params } from './params';
import { initRng, random, randomNormal, clamp } from './rng';
import {
  type GameState,
  type StartAge,
  type Stop,
  type Choice,
  type LogKind,
  type Standing,
  type CardPolicy,
  type Lifestyle,
  type MonthSummary,
  type SaveTarget,
  emptyLot,
  chapterOf,
  END_AGE,
  isAdult,
  isChild,
  isTeen,
  ageYears,
  isNegativado,
} from './state';
import { accrueInvestments, deposit, drawDown, investedTotal, liquid, spendable, monthlyRate, previewRedeem, redeem, type Redemption } from './investments';
import { settleCard, chargeCard, accrueRotativo } from './card';
import { annualRaise, jobSalary, netPay, LEVEL_RANK } from './career';
import type { JobId } from './state';
import { doesGigs, driftWellbeing, practiceHobby, studyStalls } from './wellbeing';
import { EVENTS, type EventDef, type EventContext } from './events';

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

export interface NewGameOptions {
  seed: number;
  startAge: StartAge;
  /** Public school enables Pé-de-Meia. Defaults to true, which is the majority case. */
  publicSchool?: boolean;
}

export function newGame(opts: NewGameOptions, p: Params): GameState {
  const { seed, startAge } = opts;
  const adult = startAge >= 18;
  const s: GameState = {
    version: 5,
    seed,
    startAge,
    month: 0,
    ageMonths: startAge * 12,
    calendarMonth: 0,
    cash: adult ? 0 : 0,
    cofrinho: 0,
    fgts: 0,
    peDeMeiaLocked: 0,
    inv: { poupanca: emptyLot(), tesouroSelic: emptyLot(), cdb: emptyLot() },
    card: {
      has: false,
      blocked: false,
      limit: 0,
      statement: 0,
      revolving: 0,
      revolvingMonths: 0,
      capBase: 0,
      capCharges: 0,
      monthsUnpaid: 0,
      policy: 'integral',
    },
    parcelas: [],
    loans: [],
    standing: { savePct: 0, saveInto: 'cofrinho', lanche: 'compra', bets: 0, lifestyle: 'normal' },
    career: {
      job: 'nenhum',
      salary: 0,
      level: adult ? 'medio' : 'fundamental',
      study: null,
      monthsInJob: 0,
    },
    living: 'pais',
    hasPhone: adult,
    hasMoto: false,
    hasBankAccount: adult,
    publicSchool: opts.publicSchool ?? true,
    wellbeing: 60,
    negativadoUntilMonth: null,
    macro: {
      ipcaAnnual: p.ipcaExpected,
      selicAnnual: p.selicAnnual,
      cdiAnnual: p.cdiAnnual,
      priceIndex: 1,
      wageIndex: 1,
    },
    flags: {},
    stats: { interestEarned: 0, interestOnInterest: 0, interestPaid: 0, leisureSpent: 0 },
    lastMonth: null,
    chapterStart: { ageMonths: startAge * 12, netWorth: 0, interestEarned: 0, interestPaid: 0 },
    actions: [],
    rng: initRng(seed),
    history: [],
    log: [],
    pending: null,
    ended: false,
    stopsCount: 0,
    lastRandomStopMonth: -99,
  };
  if (adult) s.standing.saveInto = 'poupanca';
  pushHistory(s);
  pickEvent(s, p);
  return s;
}

// ---------------------------------------------------------------------------
// Helpers shared with events
// ---------------------------------------------------------------------------

export function log(s: GameState, kind: LogKind, key: string, vars?: Record<string, string | number>): void {
  s.log.push({ month: s.month, ageMonths: s.ageMonths, kind, key, vars });
  if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
}

export function bumpWellbeing(s: GameState, delta: number): void {
  s.wellbeing = clamp(s.wellbeing + delta, 0, 100);
}

/**
 * Spend from cash, then savings. Returns false and changes nothing when the money is not
 * there after income tax on redemptions. Any centavo-level rounding residue lands on cash.
 */
export function trySpend(s: GameState, p: Params, amount: Centavos): boolean {
  if (spendable(s, p) < amount) return false;
  const short = drawDown(s, p, amount);
  if (short > 0) s.cash -= short;
  return true;
}

export function addParcela(s: GameState, id: string, label: string, amount: Centavos, months: number, onCard: boolean): void {
  s.parcelas.push({ id: `${id}-${s.month}`, label, amount, remaining: months, onCard });
}

export function addLoan(s: GameState, id: string, label: string, principal: Centavos, rateMonthly: number, months: number): void {
  s.loans.push({
    id: `${id}-${s.month}`,
    label,
    balance: principal,
    rateMonthly,
    instalment: instalment(principal, rateMonthly, months),
    remaining: months,
  });
}

export function saveInto(s: GameState, amount: Centavos): void {
  if (amount <= 0) return;
  switch (s.standing.saveInto) {
    case 'cofrinho':
      s.cofrinho += amount;
      break;
    case 'poupanca':
      deposit(s.inv.poupanca, amount);
      break;
    case 'tesouroSelic':
      deposit(s.inv.tesouroSelic, amount);
      break;
    case 'cdb':
      deposit(s.inv.cdb, amount);
      break;
  }
}

export const priced = (s: GameState, base: Centavos): Centavos => Math.round(base * s.macro.priceIndex);

/** Start a job: salary at today's market, tenure reset, an account opened, any seguro-desemprego over. */
export function takeJob(s: GameState, p: Params, job: Exclude<JobId, 'nenhum'>): void {
  s.career.job = job;
  s.career.salary = jobSalary(s, p, job);
  s.career.monthsInJob = 0;
  s.hasBankAccount = true;
  s.flags.seguroMeses = 0;
  s.flags.seguroValor = 0;
}

/**
 * Would one more monthly commitment keep the player under the red line? A bank would ask the
 * same question before financing; the first players were being handed a R$ 40k car loan on a
 * minimum wage.
 */
export function canCommit(s: GameState, p: Params, instalment: Centavos): boolean {
  // A year of weekend gigs does not back a five-year loan.
  const income = monthlyIncome(s, p) - (doesGigs(s) ? priced(s, p.bicoWeekPay) : 0);
  if (income <= 0) return false;
  return (committedMonthly(s, p) + instalment) / income < p.comprometimentoRed;
}

// ---------------------------------------------------------------------------
// Derived figures
// ---------------------------------------------------------------------------

export function debtTotal(s: GameState): Centavos {
  const parcelas = s.parcelas.reduce((a, x) => a + x.amount * x.remaining, 0);
  const loans = s.loans.reduce((a, x) => a + x.balance, 0);
  const overdraft = s.cash < 0 ? -s.cash : 0;
  return s.card.statement + s.card.revolving + parcelas + loans + overdraft;
}

export function netWorth(s: GameState): Centavos {
  return Math.max(0, s.cash) + s.cofrinho + s.peDeMeiaLocked + s.fgts + investedTotal(s) - debtTotal(s);
}

/** Net worth in reais of the start year. */
export const score = (s: GameState): Centavos => Math.round(netWorth(s) / s.macro.priceIndex);

export function monthlyIncome(s: GameState, p: Params): Centavos {
  let total = 0;
  if (s.career.job !== 'nenhum') total += netPay(s, p);
  if (!isAdult(s) && s.living === 'pais' && s.career.job === 'nenhum') {
    total += Math.round((p.mesadaMonthly + p.mesadaYearlyStep * Math.max(0, ageYears(s) - 10)) * s.macro.wageIndex);
  }
  if (s.flags.peDeMeia && isTeen(s)) total += priced(s, p.peDeMeiaMonthly);
  if ((s.flags.seguroMeses ?? 0) > 0) total += s.flags.seguroValor ?? 0;
  if (doesGigs(s)) total += priced(s, p.bicoWeekPay);
  return total;
}

/** CLT jobs carry FGTS; the apprentice at a lower rate; gig work and no job carry none. */
export function fgtsMonthly(s: GameState, p: Params): Centavos {
  switch (s.career.job) {
    case 'aprendiz':
      return Math.round(s.career.salary * p.fgtsRateApprentice);
    case 'atendente':
    case 'tecnico':
    case 'superior':
      return Math.round(s.career.salary * p.fgtsRate);
    default:
      return 0;
  }
}

/** The lifestyle multiplier on the discretionary budget. */
export function lifestyleFactor(p: Params, lifestyle: Lifestyle): number {
  switch (lifestyle) {
    case 'economico':
      return p.lifestyleEconomicoFactor;
    case 'normal':
      return 1;
    case 'folgado':
      return p.lifestyleFolgadoFactor;
  }
}

/**
 * Discretionary spending (rolê, roupa, lazer, transporte) every month. A teen with a salary
 * pays the teen base; an adult pays the adult base; a child or a teen on mesada pays nothing
 * here, their pocket money is the lanche and the one-off events. Scaled by the lifestyle.
 */
export function leisureCost(s: GameState, p: Params, lifestyle: Lifestyle = s.standing.lifestyle): Centavos {
  let base = 0;
  if (isAdult(s)) base = p.leisureAdultMonthly;
  else if (isTeen(s) && s.career.job !== 'nenhum') base = p.leisureTeenMonthly;
  return Math.round(priced(s, base) * lifestyleFactor(p, lifestyle));
}

/**
 * How the lifestyle moves the wellbeing level the player drifts back to (60 by default).
 * Only while the lifestyle actually costs something: a child picking "folgado" pays nothing
 * and gets nothing.
 */
export function lifestyleMood(s: GameState, p: Params): number {
  if (leisureCost(s, p) <= 0) return 0;
  const l = s.standing.lifestyle;
  return l === 'economico' ? -5 : l === 'folgado' ? 5 : 0;
}

/** A coxinha and a drink every Friday: one school day in five of the daily cantina. */
export const fridayTreatCost = (s: GameState, p: Params): Centavos => priced(s, Math.round((p.lanchePrice * p.schoolDaysPerMonth) / 5));

/**
 * What buying at the cantina every school day really takes from a month. A child on a mesada buys
 * on the days the money allows: the cantina cannot cost more than what comes in (a sourced R$ 9
 * snack on 20 days is R$ 180 against a R$ 100 mesada).
 */
export function cantinaCost(s: GameState, p: Params): Centavos {
  const full = priced(s, p.lanchePrice * p.schoolDaysPerMonth);
  return s.career.job === 'nenhum' ? Math.min(full, monthlyIncome(s, p)) : full;
}

/** Lunch money saved every month for some years instead of spent at the cantina, in today's reais. */
export const lunchSavings = (monthly: Centavos, years: number, p: Params): Centavos =>
  futureValueOfSeries(monthly, annualToMonthly(p.realRateLongRun), years * 12);

/** Months an adult's monthly bet takes to grow from the entry stake to the average bettor's. */
const BETS_GROWTH_MONTHS = 24;

/** The habit grows: an adult's stake climbs until its expected loss is the national average. */
function growBets(s: GameState, p: Params): void {
  if (!isAdult(s)) return;
  const entry = priced(s, p.betsStake);
  const average = priced(s, Math.round(p.betsMeanMonthlyLoss / p.betsExpectedLoss));
  if (s.standing.bets >= average) return;
  s.standing.bets = Math.min(average, s.standing.bets + Math.round((average - entry) / BETS_GROWTH_MONTHS));
  // A diary line each time the stake doubles in real terms, so inflation alone never writes one.
  const real = Math.round(s.standing.bets / s.macro.priceIndex);
  if (real >= 2 * (s.flags.betsNoted || p.betsStake)) {
    s.flags.betsNoted = real;
    log(s, 'bad', 'apostas_subiram', { aposta: s.standing.bets });
  }
}

/** In the red the padaria waits: no cost and no lift until the account is positive again. */
export const hasFridayTreat = (s: GameState): boolean => s.standing.lanche === 'sexta' && s.cash >= 0;

export function monthlyFixedCosts(s: GameState, p: Params): Centavos {
  let total = leisureCost(s, p);
  if (!isAdult(s) && s.standing.lanche === 'compra') total += cantinaCost(s, p);
  if (hasFridayTreat(s)) total += fridayTreatCost(s, p);
  if (s.hasPhone) total += priced(s, p.phonePlan);
  if (isAdult(s)) {
    if (s.living === 'sozinho') {
      // Living with a partner splits the rent; each still eats.
      const rent = s.flags.juntos ? Math.round(p.rentKitnetSP / 2) : p.rentKitnetSP;
      total += priced(s, rent + p.cestaBasicaSP);
    } else if (s.career.job !== 'nenhum') total += priced(s, p.familyContribution);
    if (s.career.job === 'ifood' || s.career.job === 'nenhum') total += priced(s, p.busFareSP * 40);
    if (s.flags.planoSaude) total += priced(s, p.healthPlanYoung);
  }
  if (s.hasMoto) total += priced(s, p.motoRunningCost);
  if (s.flags.carro) total += priced(s, p.carRunningCost);
  // A child's cost is a family figure; with a partner in the house each pays half.
  if (s.flags.filhos) total += Math.round((priced(s, p.childMonthlyCost) * s.flags.filhos * (s.flags.crecheParticular ? 1.5 : 1)) / (s.flags.juntos ? 2 : 1));
  if (s.career.study) total += s.career.study.monthlyCost;
  return total;
}

export function committedMonthly(s: GameState, p: Params): Centavos {
  const parcelas = s.parcelas.reduce((a, x) => a + x.amount, 0);
  const loans = s.loans.reduce((a, x) => a + x.instalment, 0);
  const cardMin = s.card.revolving > 0 ? Math.round(s.card.revolving * p.cardMinimumPaymentPct) : 0;
  return parcelas + loans + cardMin;
}

/** Share of net income already promised to instalments and loans. */
export function comprometimento(s: GameState, p: Params): number {
  const income = monthlyIncome(s, p);
  if (income <= 0) return committedMonthly(s, p) > 0 ? 1 : 0;
  return committedMonthly(s, p) / income;
}

export function projectSavings(s: GameState, p: Params, monthly: Centavos, months: number): Centavos {
  return futureValueOfSeries(monthly, monthlyRate(s, p, s.standing.saveInto), months);
}

// ---------------------------------------------------------------------------
// The month
// ---------------------------------------------------------------------------

function pushHistory(s: GameState): void {
  s.history.push({
    month: s.month,
    ageMonths: s.ageMonths,
    netWorth: netWorth(s),
    cash: s.cash,
    invested: investedTotal(s) + s.cofrinho,
    debt: debtTotal(s),
    wellbeing: s.wellbeing,
  });
}

/** The first time a month's interest alone pays for something everyday, the diary says so. */
function logInterestMilestone(s: GameState, p: Params, interest: Centavos): void {
  const marks: Array<[string, Centavos]> = [
    ['marco_lanche', priced(s, p.lanchePrice)],
    ['marco_celular', priced(s, p.phonePlan)],
    ['marco_cesta', priced(s, p.cestaBasicaSP)],
  ];
  for (const [key, price] of marks) {
    if (interest < price || s.flags[key]) continue;
    s.flags[key] = 1;
    log(s, 'good', key, { juros: interest });
  }
}

function yearlyMacro(s: GameState, p: Params): void {
  const m = s.macro;
  // Inflation mean-reverts toward 4.5% a year, with noise; clamped to 2%..12%.
  const ipcaMean = 0.5 * m.ipcaAnnual + 0.5 * 0.045;
  m.ipcaAnnual = clamp(randomNormal(s.rng, 'macro', ipcaMean, 0.015), 0.02, 0.12);
  // The real Selic drifts around 5%; 2026's 8% is unusually high and should not persist.
  const realMean = 0.5 * (m.selicAnnual - m.ipcaAnnual) + 0.5 * 0.05;
  const real = clamp(randomNormal(s.rng, 'macro', realMean, 0.02), 0.0, 0.09);
  m.selicAnnual = clamp(m.ipcaAnnual + real, 0.05, 0.2);
  m.cdiAnnual = m.selicAnnual - 0.001;
  const gdp = clamp(randomNormal(s.rng, 'macro', 0.02, 0.01), 0, 0.03);
  m.priceIndex *= 1 + m.ipcaAnnual;
  m.wageIndex *= 1 + m.ipcaAnnual + gdp;
  annualRaise(s, p);
  // A card paid on time all year earns a larger limit, up to three months of pay.
  if (s.card.has && !s.card.blocked && !s.flags.cardMissedThisYear) {
    const ceiling = Math.max(s.card.limit, 3 * Math.max(s.career.salary, p.minimumWage));
    s.card.limit = Math.min(ceiling, Math.round(s.card.limit * 1.2));
  }
  s.flags.cardMissedThisYear = 0;
  log(s, 'macro', 'ano_novo', {
    ipca: (m.ipcaAnnual * 100).toFixed(1),
    selic: (m.selicAnnual * 100).toFixed(2),
  });
}

/** Advance one month. No-op while a stop is pending or after the end. */
export function stepMonth(s: GameState, p: Params): void {
  if (s.ended || s.pending) return;
  s.month += 1;
  s.ageMonths += 1;
  s.calendarMonth = (s.calendarMonth + 1) % 12;
  if (s.calendarMonth === 0) yearlyMacro(s, p);
  // Last month's tummy ache is over.
  if (s.flags.coxinhaDor) {
    bumpWellbeing(s, s.flags.coxinhaDor);
    s.flags.coxinhaDor = 0;
  }
  const summary: MonthSummary = {
    month: s.month,
    income: 0,
    costs: 0,
    committed: 0,
    saved: 0,
    interestEarned: 0,
    interestOnInterest: 0,
    interestPaid: 0,
    betsLost: 0,
    cashBefore: s.cash,
    cashAfter: 0,
  };

  // 1. Income.
  const income = monthlyIncome(s, p);
  // Priced before the pay lands: whether the Friday treat is on hold depends on the balance the
  // player was looking at, not on the few days a salary keeps an overdrawn account positive.
  const costs = monthlyFixedCosts(s, p);
  s.cash += income;
  summary.income = income;
  if (s.career.job !== 'nenhum') s.career.monthsInJob += 1;
  s.fgts += fgtsMonthly(s, p);
  if ((s.flags.seguroMeses ?? 0) > 0) {
    s.flags.seguroMeses = (s.flags.seguroMeses ?? 0) - 1;
    if (s.flags.seguroMeses === 0) s.flags.seguroValor = 0;
  }
  if (s.flags.inglesAte && s.month >= s.flags.inglesAte && !s.flags.ingles) {
    s.flags.ingles = 1;
    s.flags.inglesAte = 0;
    if (s.career.job !== 'nenhum') s.career.salary = Math.round(s.career.salary * (1 + p.englishPremium));
    log(s, 'good', 'ingles_concluido');
  }
  if (s.flags.peDeMeia && isTeen(s) && s.calendarMonth === 11) {
    s.peDeMeiaLocked += priced(s, p.peDeMeiaAnnualLocked);
  }
  if (s.ageMonths === 18 * 12 && s.peDeMeiaLocked > 0) {
    log(s, 'good', 'pedemeia_liberado', { valor: s.peDeMeiaLocked });
    s.cash += s.peDeMeiaLocked;
    s.peDeMeiaLocked = 0;
  }

  // 2. Compulsory costs.
  s.cash -= costs;
  summary.costs = costs;
  s.stats.leisureSpent += leisureCost(s, p);

  // 3. Instalments and loans. Card instalments go to the statement; the rest leaves cash.
  let committedPaid = 0;
  let refinanced = 0;
  for (const x of s.parcelas) {
    if (x.onCard) {
      s.card.statement += x.amount;
      // Instalments of a parcelada fatura are the old debt coming round again, not new credit.
      if (x.label === 'fatura parcelada') refinanced += x.amount;
    } else s.cash -= x.amount;
    committedPaid += x.amount;
    // A parcelada fatura carries its interest inside each instalment.
    summary.interestPaid += x.interest ?? 0;
    x.remaining -= 1;
  }
  s.parcelas = s.parcelas.filter((x) => x.remaining > 0);
  for (const l of s.loans) {
    const interest = interestOn(l.balance, l.rateMonthly);
    summary.interestPaid += interest;
    l.balance = Math.max(0, l.balance + interest - l.instalment);
    s.cash -= l.instalment;
    committedPaid += l.instalment;
    l.remaining -= 1;
    if (l.remaining <= 0) l.balance = 0;
  }
  s.loans = s.loans.filter((l) => l.remaining > 0 && l.balance > 0);

  // 4. The fatura.
  if (s.card.has) {
    const r = settleCard(s, p, refinanced);
    // Rotativo interest accrued this month. Parcelamento interest is attributed per
    // instalment above, not all at once when the balance converts.
    summary.interestPaid += r.interest;
    if (r.missedMinimum) {
      s.flags.cardMissedThisYear = 1;
      log(s, 'bad', 'fatura_nao_paga', { valor: r.due });
    } else if (r.parcelou) {
      log(s, 'bad', 'fatura_parcelada', { valor: r.toRevolving });
    } else if (r.interest > 0) {
      log(s, 'bad', 'rotativo', { juros: r.interest, saldo: r.toRevolving });
    }
    if (s.card.capBase > 0 && s.card.capCharges >= Math.round(s.card.capBase * p.cardCapMultiple) && !s.flags.capLogged) {
      s.flags.capLogged = 1;
      log(s, 'info', 'cap_atingido', { base: s.card.capBase });
    }
    if (s.card.capBase === 0) s.flags.capLogged = 0;
    committedPaid += r.paid;
  }

  // 5. Bets, as a narrated expected loss. Nothing is animated and nothing is won.
  if (s.standing.bets > 0) {
    const stake = Math.min(s.standing.bets, Math.max(0, s.cash));
    const lost = Math.round(stake * p.betsExpectedLoss);
    s.cash -= lost;
    summary.betsLost = lost;
    // A month with no money to bet neither counts nor feeds the habit.
    if (lost > 0) {
      // What the same money would be worth in a CDB, for the end screen: the loss compounds too.
      s.flags.betsForgone = (s.flags.betsForgone ?? 0) + lost;
      s.flags.betsLostReal = (s.flags.betsLostReal ?? 0) + Math.round(lost / s.macro.priceIndex);
      s.flags.betsLostTotal = (s.flags.betsLostTotal ?? 0) + lost;
      s.flags.betsMonths = (s.flags.betsMonths ?? 0) + 1;
      growBets(s, p);
    }
  } else if (s.flags.betsMonths) {
    s.flags.betsMonths = 0;
    s.flags.betsNoted = 0;
    s.flags.apostasSeguiu = 0;
  }
  if (s.flags.betsForgone) s.flags.betsForgone = Math.round(s.flags.betsForgone * (1 + monthlyRate(s, p, 'cdb')));

  // 6. Standing order: put away a share of what is left.
  const surplus = income - costs - committedPaid;
  if (surplus > 0 && s.standing.savePct > 0 && s.cash > 0) {
    const amount = Math.min(s.cash, Math.round(surplus * s.standing.savePct));
    s.cash -= amount;
    saveInto(s, amount);
    summary.saved = amount;
    if (s.standing.saveInto !== 'cofrinho' && !s.flags.primeiraAplicacao) {
      s.flags.primeiraAplicacao = 1;
      s.flags.primeiraAplicacaoValor = amount;
    }
  }

  // 7. Overdraft. Adults with an account pay cheque especial up to a limit of one month's
  //    income; past it the bank cuts the account off and the name goes to Serasa. Children
  //    get bailed out by their parents, with a cost.
  if (s.cash < 0) {
    if (isAdult(s) && s.hasBankAccount) {
      // Savings cover the hole first; only what they cannot cover is an overdraft. Until
      // 2026-11-08 the interest was charged before the drawdown, so a player with savings and
      // R$ 0,01 in the account paid cheque especial every month (common at a 100% standing order).
      const short = drawDown(s, p, -s.cash);
      s.cash = short === 0 ? 0 : -short;
      if (s.cash < 0) {
        const juros = interestOn(-s.cash, p.chequeEspecialMonthly);
        s.cash -= juros;
        summary.interestPaid += juros;
        log(s, 'bad', 'cheque_especial', { juros, saldo: -s.cash });
      }
      const limit = Math.max(income, priced(s, p.overdraftFloor));
      if (s.cash < -limit) {
        s.cash = -limit;
        if (!isNegativado(s)) {
          // Once, at the blow; from then on the dirty name weighs on the wellbeing target.
          bumpWellbeing(s, -5);
          s.negativadoUntilMonth = s.month + p.negativacaoYears * 12;
          s.card.blocked = true;
          log(s, 'bad', 'conta_estourada', { limite: limit });
        }
      }
    } else {
      const short = drawDown(s, p, -s.cash);
      s.cash = short > 0 ? 0 : s.cash;
      if (short > 0) {
        log(s, 'bad', 'pais_cobriram', { valor: short });
        // A factor while it lasts (wellbeing.ts), so the screen can say why the level is falling.
        s.flags.paisMonth = s.month;
      } else {
        s.cash = 0;
      }
    }
  }

  // 8. Interest on savings.
  const investedBefore = investedTotal(s);
  summary.interestOnInterest = accrueInvestments(s, p);
  summary.interestEarned = investedTotal(s) - investedBefore;
  logInterestMilestone(s, p, summary.interestEarned);

  // 9. Study progress. Exhausted, every other month is paid for but does not count.
  if (s.career.study && !studyStalls(s)) {
    s.career.study.remaining -= 1;
    if (s.career.study.remaining <= 0) {
      const t = s.career.study;
      s.career.study = null;
      if (t.track === 'cursinho') {
        s.flags.cursinhoDone = 1;
        log(s, 'good', 'cursinho_concluido');
      } else {
        const level = t.track === 'tecnico' ? 'tecnico' : 'superior';
        if (LEVEL_RANK[level] > LEVEL_RANK[s.career.level]) s.career.level = level;
        s.flags.formatura = 1;
        log(s, 'good', 'formatura', { curso: t.label });
      }
    }
  }
  if (s.ageMonths === 18 * 12 && LEVEL_RANK[s.career.level] < LEVEL_RANK.medio) s.career.level = 'medio';

  // 10. Wellbeing drifts toward what this life looks like: habits, debts, rest (wellbeing.ts).
  driftWellbeing(s, p);
  practiceHobby(s);
  if (doesGigs(s)) s.flags.bicoMeses = s.flags.bicoMeses! - 1;
  if (s.negativadoUntilMonth !== null && s.month >= s.negativadoUntilMonth) {
    s.negativadoUntilMonth = null;
    s.card.blocked = false;
    log(s, 'good', 'nome_limpo');
  }

  summary.committed = committedPaid;
  summary.cashAfter = s.cash;
  s.lastMonth = summary;
  s.stats.interestEarned += summary.interestEarned;
  s.stats.interestOnInterest += summary.interestOnInterest;
  s.stats.interestPaid += summary.interestPaid;

  pushHistory(s);
  if (s.ageMonths >= END_AGE * 12) {
    s.ended = true;
    return;
  }
  pickEvent(s, p);
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** Rebuild a pending stop's choices and vars from the current state (save migration). */
export function rebuildStop(s: GameState, p: Params, eventId: string): Stop | null {
  const ev = EVENTS.find((e) => e.id === eventId);
  return ev ? buildStop(s, p, ev) : null;
}

function buildStop(s: GameState, p: Params, ev: EventDef): Stop {
  const ctx: EventContext = { s, p };
  const vars = ev.vars ? ev.vars(ctx) : {};
  const choices: Choice[] = ev.choices
    .filter((c) => !c.available || c.available(ctx, vars))
    .map((c) => ({ id: c.id, tags: c.tags ?? [], vars: c.vars ? c.vars(ctx, vars) : undefined }));
  return { eventId: ev.id, choices, vars };
}

function fire(s: GameState, p: Params, ev: EventDef): void {
  s.pending = buildStop(s, p, ev);
  s.stopsCount += 1;
  if (ev.once) s.flags[`ev:${ev.id}`] = 1;
  if (ev.yearly) s.flags[`ev:${ev.id}:${Math.floor(s.month / 12)}`] = 1;
  if (ev.kind === 'random') s.lastRandomStopMonth = s.month;
  log(s, 'event', `ev:${ev.id}`, s.pending.vars);
}

function eligible(s: GameState, p: Params, ev: EventDef): boolean {
  if (ev.once && s.flags[`ev:${ev.id}`]) return false;
  if (ev.yearly && s.flags[`ev:${ev.id}:${Math.floor(s.month / 12)}`]) return false;
  return ev.eligible({ s, p });
}

export function pickEvent(s: GameState, p: Params): void {
  if (s.pending || s.ended) return;
  // One draw per month from the events stream, before anything else can return, so that two
  // lives with the same seed see the same luck whatever their scheduled stops did. (Until
  // 2026-11-08 the draw sat after the scheduled loop: one shifted stop moved every later
  // random event, which broke both the ghost comparison and the costed-decisions replay.)
  // A month that opens with a passthrough stop (grandma's gift, the lunch question, a chapter
  // card) picks twice and so draws twice. Those months are fixed by age, never by choice, so
  // every life with the seed draws the same number of times; the fairness test in
  // feedback.test.ts pins that.
  const roll = random(s.rng, 'events');
  for (const ev of EVENTS) {
    if (ev.kind === 'random' || ev.kind === 'idle') continue;
    if (eligible(s, p, ev)) {
      fire(s, p, ev);
      return;
    }
  }
  if (s.month - s.lastRandomStopMonth < 2) return;
  let acc = 0;
  for (const ev of EVENTS) {
    if (ev.kind !== 'random') continue;
    // Every event owns its slice of the roll, eligible or not. When an ineligible one gave its
    // slice up, a single different choice (betting, say) re-dealt all the luck after it.
    const from = acc;
    acc += ev.monthlyProb ? ev.monthlyProb({ s, p }) : 0;
    if (roll >= from && roll < acc && eligible(s, p, ev)) {
      fire(s, p, ev);
      return;
    }
  }
  const idle = EVENTS.find((ev) => ev.kind === 'idle' && eligible(s, p, ev));
  if (idle) fire(s, p, idle);
}

/** Apply a choice to the pending stop. Throws on an unknown or unavailable choice. */
export function choose(s: GameState, p: Params, choiceId: string): void {
  const stop = s.pending;
  if (!stop) throw new Error('No pending stop');
  const ev = EVENTS.find((e) => e.id === stop.eventId);
  if (!ev) throw new Error(`Unknown event ${stop.eventId}`);
  const offered = stop.choices.find((c) => c.id === choiceId);
  const def = ev.choices.find((c) => c.id === choiceId);
  if (!offered || !def) throw new Error(`Choice ${choiceId} is not available for ${stop.eventId}`);
  def.apply({ s, p }, stop.vars);
  log(s, 'choice', `ch:${stop.eventId}:${choiceId}`, { ...stop.vars, ...(offered.vars ?? {}) });
  s.actions.push({ kind: 'choice', month: s.month, eventId: stop.eventId, choiceId });
  s.pending = null;
  // An overlay (the chapter card) must not eat the month's one event slot: the 14th birthday
  // and the age-22 "sair de casa" offer share its month and were silently skipped.
  if (ev.passthrough) pickEvent(s, p);
}

export function setStanding(s: GameState, patch: Partial<Standing>, record = false): void {
  if (record) s.actions.push({ kind: 'standing', month: s.month, patch });
  s.standing = { ...s.standing, ...patch };
  if (s.standing.saveInto !== 'cofrinho' && !s.hasBankAccount) s.standing.saveInto = 'cofrinho';
  s.standing.savePct = clamp(s.standing.savePct, 0, 1);
}

export function setCardPolicy(s: GameState, policy: CardPolicy, record = false): void {
  if (record) s.actions.push({ kind: 'cardPolicy', month: s.month, policy });
  s.card.policy = policy;
}

// ---------------------------------------------------------------------------
// Moving money by hand: conta ⇄ guardado
// ---------------------------------------------------------------------------

/** How much a bucket holds. The locked Pé-de-Meia is not a bucket: it cannot be touched. */
export function bucketBalance(s: GameState, target: SaveTarget): Centavos {
  return target === 'cofrinho' ? s.cofrinho : s.inv[target].balance;
}

/**
 * Put `amount` from the account into the standing-order target. Clamped to the positive
 * cash balance; a player in overdraft cannot deposit. Returns what was moved.
 */
export function depositSavings(s: GameState, amount: Centavos, record = false): Centavos {
  const amt = Math.min(Math.max(0, Math.round(amount)), Math.max(0, s.cash));
  if (amt <= 0) return 0;
  if (record) s.actions.push({ kind: 'deposit', month: s.month, amount: amt });
  s.cash -= amt;
  saveInto(s, amt);
  log(s, 'info', 'deposito', { valor: amt, onde: s.standing.saveInto });
  return amt;
}

/** A one-off coxinha lifts only when it is a novelty: this many months after the last one. */
export const TREAT_NOVELTY_MONTHS = 3;
export const TREAT_LIFT = 2;
/** The last one-off of a month is one too many: a tummy ache that is gone the next month. */
export const TREATS_A_MONTH = 3;
export const TREAT_ACHE = 3;

export const treatCost = (s: GameState, p: Params): Centavos => priced(s, p.lanchePrice);

/** One-offs eaten this month. Saves from when the limit was one have the month but no count. */
export const treatsThisMonth = (s: GameState): number => (s.flags.coxinhaMonth === s.month ? (s.flags.coxinhaQtd ?? 1) : 0);

/** Up to three a month, paid from the account: never from savings and never on credit. */
export function canTreat(s: GameState, p: Params): 'ok' | 'mes' | 'dinheiro' {
  if (treatsThisMonth(s) >= TREATS_A_MONTH) return 'mes';
  return s.cash >= treatCost(s, p) ? 'ok' : 'dinheiro';
}

/** Whether one now would lift: not for someone who already has it every day or week, nor too soon. */
export function treatMood(s: GameState): 'novidade' | 'sempre' | 'cedo' {
  if (hasFridayTreat(s) || (!isAdult(s) && s.standing.lanche === 'compra')) return 'sempre';
  const last = s.flags.coxinhaMonth;
  return last !== undefined && s.month - last < TREAT_NOVELTY_MONTHS ? 'cedo' : 'novidade';
}

/**
 * A coxinha because the player felt like one. Its lift wears off on top of the usual drift
 * (`coxinhaSobra`, in driftWellbeing), so it cannot keep another boost alive: small and cheap, it
 * must not do the work of a habit. The third in a month gives a tummy ache (`coxinhaDor`, given
 * back by stepMonth). Returns the change in wellbeing, or null when it did not happen.
 */
export function eatCoxinha(s: GameState, p: Params, record = false): number | null {
  if (s.ended || canTreat(s, p) !== 'ok') return null;
  if (record) s.actions.push({ kind: 'coxinha', month: s.month });
  const valor = treatCost(s, p);
  const count = treatsThisMonth(s) + 1;
  const ache = count === TREATS_A_MONTH;
  const change = ache ? -TREAT_ACHE : treatMood(s) === 'novidade' ? TREAT_LIFT : 0;
  const before = s.wellbeing;
  s.cash -= valor;
  s.flags.coxinhaMonth = s.month;
  s.flags.coxinhaQtd = count;
  bumpWellbeing(s, change);
  // What really moved: near 0 or 100 it is less than the nominal change.
  if (ache) s.flags.coxinhaDor = before - s.wellbeing;
  else if (change > 0) s.flags.coxinhaSobra = s.wellbeing - before;
  log(s, 'info', ache ? 'coxinha_dor' : change > 0 ? 'coxinha' : 'coxinha_rotina', { valor });
  return change;
}

/** What a withdrawal would do: the cofrinho and poupança pay no IR; Tesouro and CDB do. */
export function previewWithdrawal(s: GameState, p: Params, target: SaveTarget, amount: Centavos): Redemption {
  if (target === 'cofrinho') {
    const gross = Math.max(0, Math.min(Math.round(amount), s.cofrinho));
    return { gross, gain: 0, rate: 0, tax: 0, net: gross };
  }
  return previewRedeem(s.inv[target], p, Math.round(amount), target !== 'poupanca');
}

/** Move `amount` from a bucket back to the account, net of IR. Returns what reached the account. */
export function withdrawSavings(s: GameState, p: Params, target: SaveTarget, amount: Centavos, record = false): Centavos {
  const r = previewWithdrawal(s, p, target, amount);
  if (r.gross <= 0) return 0;
  if (record) s.actions.push({ kind: 'withdraw', month: s.month, target, amount: r.gross });
  if (target === 'cofrinho') s.cofrinho -= r.gross;
  else redeem(s.inv[target], p, r.gross, target !== 'poupanca');
  s.cash += r.net;
  log(s, 'info', 'resgate', { bruto: r.gross, liquido: r.net, imposto: r.tax, onde: target });
  return r.net;
}

/** Move everything from the cofrinho into the chosen instrument (used once an account exists). */
export function moveCofrinho(s: GameState): void {
  if (s.cofrinho > 0 && s.standing.saveInto !== 'cofrinho') {
    const amt = s.cofrinho;
    s.cofrinho = 0;
    saveInto(s, amt);
  }
}

// ---------------------------------------------------------------------------
// Policies and full runs (the ghost)
// ---------------------------------------------------------------------------

export interface Policy {
  onStart?: (s: GameState, p: Params) => void;
  choose: (s: GameState, p: Params, stop: Stop) => string;
}

export function runWithPolicy(opts: NewGameOptions, p: Params, policy: Policy, maxMonths = 400): GameState {
  return runWithPolicyFrom(newGame(opts, p), p, policy, maxMonths);
}

/**
 * Play a policy from a given state to the end, on a copy. Used for the ghost of a migrated save:
 * replaying from birth under a newer engine would not be the same life the player lived, so
 * the Capivara takes over from the moment of the update instead, with the same luck from there.
 */
export function runWithPolicyFrom(start: GameState, p: Params, policy: Policy, maxMonths = 400): GameState {
  const s = structuredClone(start);
  policy.onStart?.(s, p);
  let guard = 0;
  while (!s.ended && guard < maxMonths * 4) {
    guard += 1;
    if (s.pending) choose(s, p, policy.choose(s, p, s.pending));
    else stepMonth(s, p);
  }
  return s;
}

/** Called by the chapter event when a new chapter opens: snapshot the baseline for the next card. */
export function startChapter(s: GameState): void {
  s.chapterStart = {
    ageMonths: s.ageMonths,
    netWorth: netWorth(s),
    interestEarned: s.stats.interestEarned,
    interestPaid: s.stats.interestPaid,
  };
}

/** True on the first month of a chapter that is not the one the game started in. */
export function atChapterBoundary(s: GameState): boolean {
  const c = chapterOf(s.ageMonths);
  return s.ageMonths === c.fromAge * 12 && s.ageMonths > s.startAge * 12;
}

export const END_MONTHS = END_AGE * 12;
export { chargeCard, accrueRotativo, isChild, isTeen, isAdult, ageYears, liquid, spendable, chapterOf };
