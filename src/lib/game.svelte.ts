import brJson from '$data/br/2026-11.json';
import { loadParams, type ParamFile } from '$engine/params';
import type { GameState, HistoryPoint, StartAge, Standing, CardPolicy, SaveTarget } from '$engine/state';
import { eatCoxinha, newGame, stepMonth, choose, setStanding, setCardPolicy, runWithPolicy, runWithPolicyFrom, debtTotal, committedMonthly, depositSavings, withdrawSavings } from '$engine/sim';
import { savedTotal } from '$engine/investments';
import { capivaraPolicy } from '$engine/policies';
import { costliestDecisions, type DecisionCost } from '$engine/review';
import { events } from './content';
import { loadSave, loadGhostFork, writeSave, clearSave } from './save';

export const params = loadParams(brJson as ParamFile);

/** What one choice did to the numbers, shown right after it so the feedback is immediate. */
export interface Outcome {
  eventId: string;
  choiceId: string;
  /** The stop's vars, so labels and the result text render with their numbers. */
  vars: Record<string, string | number>;
  cash: number;
  saved: number;
  debt: number;
  committed: number;
  wellbeing: number;
  /** The choice the ghost would have made, or null when no offered choice carries its tag. */
  ghostChoiceId: string | null;
  sameAsGhost: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]! || 1;
}

function snapshot(s: GameState) {
  return {
    cash: s.cash,
    saved: savedTotal(s),
    debt: debtTotal(s),
    committed: committedMonthly(s, params),
    wellbeing: s.wellbeing,
  };
}

export class Game {
  state = $state.raw<GameState | null>(null);
  /** The Capivara's life on the same seed. Built at the start, so every screen can compare. */
  ghost = $state.raw<GameState | null>(null);
  lastOutcome = $state.raw<Outcome | null>(null);
  busy = $state(false);
  hasSave = $state(false);
  /** The stored game comes from a newer build; the page must reload to pick up the new shell. */
  newerSave = $state(false);
  /** Age in months from which the Capivara plays, when the game was migrated; null when from birth. */
  ghostSince = $state<number | null>(null);
  /** The costliest decisions, computed once the game ends; null when the action log cannot replay the life. */
  review = $state.raw<DecisionCost[] | null>(null);

  async init(): Promise<void> {
    const r = await loadSave(params);
    this.newerSave = r.newer;
    this.hasSave = !!r.state && !r.state.ended;
  }

  async resume(): Promise<void> {
    const r = await loadSave(params);
    this.newerSave = r.newer;
    if (!r.state) return;
    this.state = r.state;
    this.lastOutcome = null;
    this.review = null;
    const fork = await loadGhostFork(params);
    if (fork && fork.seed === r.state.seed) {
      this.ghost = runWithPolicyFrom(fork, params, capivaraPolicy);
      this.ghostSince = fork.ageMonths;
    } else {
      this.ghost = this.buildGhost(r.state);
      this.ghostSince = null;
    }
  }

  start(startAge: StartAge, publicSchool: boolean): void {
    this.lastOutcome = null;
    this.ghostSince = null;
    this.state = newGame({ seed: randomSeed(), startAge, publicSchool }, params);
    this.review = null;
    this.ghost = this.buildGhost(this.state);
    void writeSave(this.state);
  }

  /** Deterministic: same seed, same macro draws, same luck. A few milliseconds. */
  private buildGhost(s: GameState): GameState {
    return runWithPolicy({ seed: s.seed, startAge: s.startAge, publicSchool: s.publicSchool }, params, capivaraPolicy);
  }

  /** The ghost's net worth at the player's current age, or null before the ghost exists. */
  ghostNetWorthNow(): number | null {
    return this.ghostNow()?.netWorth ?? null;
  }

  /** The ghost's month at the player's current age: her money and her wellbeing. */
  ghostNow(): HistoryPoint | null {
    const s = this.state;
    const g = this.ghost;
    if (!s || !g) return null;
    const h = g.history[s.ageMonths - s.startAge * 12];
    return h && h.ageMonths === s.ageMonths ? h : null;
  }

  /** The ghost's history up to the player's current age, for a chapter chart. */
  ghostHistorySoFar() {
    const s = this.state;
    const g = this.ghost;
    if (!s || !g) return [];
    return g.history.slice(0, s.ageMonths - s.startAge * 12 + 1);
  }

  /**
   * The engine mutates one object in place; the UI re-renders on a new reference.
   * Always clone the object the engine just touched, never `this.state`, which may
   * already be an older clone.
   */
  private touch(from: GameState): void {
    this.state = { ...from };
  }

  /** Advance one month (`untilStop` false) or month by month until the next stop or the end. */
  async advance(untilStop = false): Promise<void> {
    let s = this.state;
    if (!s || this.busy || s.pending || s.ended) return;
    this.busy = true;
    try {
      do {
        stepMonth(s, params);
        this.touch(s);
        if (untilStop && !s.pending && !s.ended) await sleep(25);
        // Read it again: a standing order, a transfer or a coxinha during the pause mutated the
        // newest clone, and stepping the old object would undo half of it.
        s = this.state;
      } while (untilStop && s && !s.pending && !s.ended);
    } finally {
      this.busy = false;
      // Null when the game was reset while months were running.
      if (s) {
        // A new stop replaces the last outcome; between stops it stays as a reminder.
        if (s.pending) this.lastOutcome = null;
        this.touch(s);
        await this.afterChange();
      }
    }
  }

  async choose(choiceId: string): Promise<void> {
    const s = this.state;
    if (!s || !s.pending) return;
    const stop = s.pending;
    const before = snapshot(s);
    // Only a tagged choice is the Capivara's; chooseByTags' first-choice fallback is for the
    // ghost run, not for attributing an arbitrary option (often the credit one) to it.
    const ghostChoice = (stop.choices.find((c) => c.tags.includes('capivara')) ?? stop.choices.find((c) => c.tags.includes('capivara2')))?.id ?? null;
    // Which hobby, and whether there is a grandmother to visit, are not for the Capivara to correct.
    const personal = stop.eventId === 'hobby' || stop.eventId === 'domingo_vovo';
    choose(s, params, choiceId);
    const after = snapshot(s);
    this.lastOutcome = {
      eventId: stop.eventId,
      choiceId,
      vars: { ...stop.vars, ...(stop.choices.find((c) => c.id === choiceId)?.vars ?? {}) },
      cash: after.cash - before.cash,
      saved: after.saved - before.saved,
      debt: after.debt - before.debt,
      committed: after.committed - before.committed,
      wellbeing: after.wellbeing - before.wellbeing,
      ghostChoiceId: personal && ghostChoice !== choiceId ? null : ghostChoice,
      sameAsGhost: ghostChoice === choiceId,
    };
    this.touch(s);
    await this.afterChange();
  }

  /** The lunch result says how to save. At 14 a job offer opens in the same month, so that question waits behind this. */
  get outcomeFirst(): boolean {
    const o = this.lastOutcome;
    return !!this.state?.pending && o?.eventId === 'lanche' && !!events.lanche?.choices[o.choiceId]?.result;
  }

  dismissOutcome(): void {
    this.lastOutcome = null;
  }

  updateStanding(patch: Partial<Standing>): void {
    const s = this.state;
    if (!s) return;
    setStanding(s, patch, true);
    this.touch(s);
    void writeSave(s);
  }

  /** A coxinha because the player felt like one. Returns the wellbeing lift, null when refused. */
  eatCoxinha(): number | null {
    const s = this.state;
    if (!s) return null;
    const lift = eatCoxinha(s, params, true);
    this.touch(s);
    void writeSave(s);
    return lift;
  }

  /** Conta → Guardado, into the standing-order target. */
  deposit(amount: number): void {
    const s = this.state;
    if (!s) return;
    depositSavings(s, amount, true);
    this.touch(s);
    void writeSave(s);
  }

  /** Guardado → Conta, net of IR. */
  withdraw(target: SaveTarget, amount: number): void {
    const s = this.state;
    if (!s) return;
    withdrawSavings(s, params, target, amount, true);
    this.touch(s);
    void writeSave(s);
  }

  updateCardPolicy(policy: CardPolicy): void {
    const s = this.state;
    if (!s) return;
    setCardPolicy(s, policy, true);
    this.touch(s);
    void writeSave(s);
  }

  private async afterChange(): Promise<void> {
    const s = this.state;
    if (!s) return;
    if (s.ended) {
      if (!this.ghost) this.ghost = this.buildGhost(s);
      if (this.review === null) this.review = costliestDecisions(s, params, capivaraPolicy);
      await clearSave();
      this.hasSave = false;
    } else {
      await writeSave(s);
    }
  }

  async reset(): Promise<void> {
    await clearSave();
    this.state = null;
    this.ghost = null;
    this.ghostSince = null;
    this.review = null;
    this.lastOutcome = null;
    this.hasSave = false;
  }
}

export const game = new Game();
