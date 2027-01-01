import type { Params } from './params';
import type { GameState, HistoryPoint } from './state';
import { isAdult } from './state';
import { clamp } from './rng';
import { spendable } from './investments';
import { comprometimento, hasFridayTreat, lifestyleMood, log, monthlyFixedCosts, committedMonthly } from './sim';
import { isNegativado } from './state';

/**
 * Wellbeing is a level (0 to 100) that drifts toward a target, and the target is the sum of what
 * the player's life looks like right now. A purchase bumps the level and the bump fades; a habit,
 * a debt or a double shift moves the target and stays. That is the lesson: how you live weighs
 * more than what you buy. These are game points, not economic figures, so they live in code.
 */
export const WELLBEING_BASE = 60;
/** Below this the player is running on empty: study slows, no promotion, and `esgotamento` may come. */
export const WELLBEING_LOW = 40;
/** From here up the Capivara smiles. */
export const WELLBEING_HIGH = 68;
/** Months in a row below WELLBEING_LOW before the game stops to talk about it. */
export const LOW_MONTHS_TO_STOP = 3;
/** Saving at least this share of every surplus leaves nothing for the player. */
export const TIGHT_SAVE_PCT = 0.8;

export type WellbeingFactorId = 'estilo' | 'turma' | 'hobby' | 'vovo' | 'coxinha' | 'bico' | 'apoio' | 'reserva' | 'companhia' | 'aperto' | 'parcelas' | 'dupla' | 'vermelho' | 'nome' | 'apostas' | 'pais';
export interface WellbeingFactor {
  id: WellbeingFactorId;
  delta: number;
}

/** `flags.habito`: what the player does with their free time. */
export const HABIT = { nenhum: 0, turma: 1 } as const;
/** Weekend gigs (`flags.bicoMeses` paid months left) put the friends, the hobby and Grandma's lunch on hold; they come back when the gigs end. */
export const BICO_MONTHS = 12;
export const doesGigs = (s: GameState): boolean => (s.flags.bicoMeses ?? 0) > 0;

/** `flags.hobby` is the position in this list plus one; 0 or absent means no hobby. */
export const HOBBIES = ['futebol', 'violao', 'desenho', 'cozinha'] as const;
export type HobbyId = (typeof HOBBIES)[number];
export const hobbyOf = (s: GameState): HobbyId | null => HOBBIES[(s.flags.hobby ?? 0) - 1] ?? null;
const HOBBY_START = 2;
const HOBBY_GROWTH = 1.15;
export const HOBBY_MAX = 6;
/**
 * Compound interest for happiness: each full year of practice adds to what the earlier years
 * built, so the later years lift more than the first ones. Starting over starts from the bottom.
 */
export const hobbyLift = (months: number): number => Math.min(HOBBY_MAX, Math.round(HOBBY_START * HOBBY_GROWTH ** Math.floor(months / 12)));

/** A month of practice (`flags.hobbyMeses`). Weekend gigs pause the count; nothing learned is lost. */
export function practiceHobby(s: GameState): void {
  const hobby = hobbyOf(s);
  if (!hobby || doesGigs(s)) return;
  const months = s.flags.hobbyMeses ?? 0;
  s.flags.hobbyMeses = months + 1;
  const pontos = hobbyLift(months + 1);
  if (pontos > hobbyLift(months)) log(s, 'good', 'hobby_cresceu', { hobby, pontos });
}

/** Everything moving the target away from the base right now, for the engine and for the screen. */
export function wellbeingFactors(s: GameState, p: Params): WellbeingFactor[] {
  const out: WellbeingFactor[] = [];
  const add = (id: WellbeingFactorId, delta: number) => {
    if (delta !== 0) out.push({ id, delta });
  };
  add('turma', s.flags.habito === HABIT.turma && !doesGigs(s) ? 8 : 0);
  add('hobby', hobbyOf(s) && !doesGigs(s) ? hobbyLift(s.flags.hobbyMeses ?? 0) : 0);
  add('vovo', s.flags.vovo && !doesGigs(s) ? 3 : 0);
  // Once a week is a small party. Every day is routine, so the daily cantina moves nothing.
  add('coxinha', hasFridayTreat(s) ? 3 : 0);
  add('apoio', s.month < (s.flags.apoioAte ?? 0) ? 6 : 0);
  if (isAdult(s)) {
    const bills = monthlyFixedCosts(s, p) + committedMonthly(s, p);
    add('reserva', bills > 0 && spendable(s, p) >= 3 * bills ? 5 : 0);
  }
  add('companhia', s.flags.juntos ? 4 : 0);
  add('estilo', lifestyleMood(s, p));
  add('aperto', s.standing.savePct >= TIGHT_SAVE_PCT && (s.lastMonth?.saved ?? 0) > 0 ? -6 : 0);
  add('bico', doesGigs(s) ? -6 : 0);
  add('dupla', s.career.study && s.career.job !== 'nenhum' ? -6 : 0);
  const comp = comprometimento(s, p);
  add('parcelas', comp >= p.comprometimentoRed ? -10 : comp >= p.comprometimentoYellow ? -4 : 0);
  add('apostas', s.standing.bets > 0 ? -5 : 0);
  add('pais', s.flags.paisMonth !== undefined && s.flags.paisMonth === s.month ? -8 : 0);
  add('vermelho', s.cash < 0 ? -10 : 0);
  add('nome', isNegativado(s) ? -10 : 0);
  return out;
}

export function wellbeingTarget(s: GameState, p: Params): number {
  return clamp(wellbeingFactors(s, p).reduce((a, f) => a + f.delta, WELLBEING_BASE), 0, 100);
}

/** An exhausted student learns at half speed: every other month does not count toward the degree. */
export const studyStalls = (s: GameState): boolean => isExhausted(s) && s.month % 2 === 0;

export const isExhausted = (s: GameState): boolean => s.wellbeing < WELLBEING_LOW;

/** One month of drift: a point toward the target, two when it is far. */
export function driftWellbeing(s: GameState, p: Params): void {
  const gap = wellbeingTarget(s, p) - s.wellbeing;
  const step = Math.abs(gap) > 12 ? 2 : 1;
  s.wellbeing = clamp(s.wellbeing + Math.sign(gap) * Math.min(step, Math.abs(gap)), 0, 100);
  // What is left of a one-off coxinha goes a point a month, on top of the drift.
  if (s.flags.coxinhaSobra) {
    const above = s.wellbeing > wellbeingTarget(s, p);
    if (above) s.wellbeing -= 1;
    s.flags.coxinhaSobra = above ? s.flags.coxinhaSobra - 1 : 0;
  }
  s.flags.mesesExausto = isExhausted(s) ? (s.flags.mesesExausto ?? 0) + 1 : 0;
  if (s.flags.mesesExausto === 1 && s.career.study) log(s, 'bad', 'estudo_lento');
}

/** Average wellbeing over a stretch of life, rounded; `fromAgeMonths` starts it at a chapter. */
export function averageWellbeing(history: readonly HistoryPoint[], fromAgeMonths = 0): number {
  const h = history.filter((x) => x.ageMonths >= fromAgeMonths);
  return h.length ? Math.round(h.reduce((a, x) => a + x.wellbeing, 0) / h.length) : WELLBEING_BASE;
}
