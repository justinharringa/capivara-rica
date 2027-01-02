import { describe, expect, it } from 'vitest';
import { Game, params } from './game.svelte';
import { chooseByTags } from '$engine/policies';
import { stepMonth } from '$engine/sim';
import { replay } from '$engine/review';

describe('the store while months are running', () => {
  it('keeps what the player does between two months of a fast-forward', async () => {
    const g = new Game();
    g.start(18, true);
    const settle = async () => {
      while (g.state!.pending) await g.choose(chooseByTags(g.state!.pending, ['capivara', 'capivara2']));
    };
    await settle();
    await g.advance();
    await settle();
    // Fast-forward until one run is long enough to act in the middle of it.
    for (let i = 0; i < 20; i += 1) {
      const from = g.state!.month;
      const run = g.advance(true);
      if (!g.state!.pending && g.busy) {
        const cash = g.state!.cash;
        expect(g.eatCoxinha()).not.toBeNull();
        expect(g.state!.cash).toBeLessThan(cash);
        g.updateStanding({ savePct: 0.5 });
        await run;
        expect(g.state!.month).toBeGreaterThan(from + 1);
        expect(g.state!.standing.savePct).toBe(0.5);
        const r = replay(g.state!, params)!;
        while (r.month < g.state!.month) stepMonth(r, params);
        expect([r.cash, r.wellbeing, r.log]).toEqual([g.state!.cash, g.state!.wellbeing, g.state!.log]);
        return;
      }
      await run;
      await settle();
    }
    throw new Error('no run was long enough');
  });
});

describe('the outcome card', () => {
  it('shows how to save the lunch money before the job offer a 14-year-old gets in the same month', async () => {
    for (const [choice, first] of [['casa', true], ['sexta', true], ['cantina', false]] as const) {
      const g = new Game();
      g.start(14, true);
      await g.choose(choice);
      expect(g.state!.pending!.eventId).toBe('aprendiz');
      expect(g.outcomeFirst, choice).toBe(first);
      g.dismissOutcome();
      expect(g.outcomeFirst).toBe(false);
      await g.choose(g.state!.pending!.choices[0]!.id);
      expect(g.outcomeFirst).toBe(false);
    }
  });

  it('never corrects which hobby the player took, nor the answer to Grandma', async () => {
    for (const [stop, choice, ghost] of [['hobby', 'futebol', null], ['hobby', 'cozinha', 'cozinha'], ['domingo_vovo', 'sem_vovo', null], ['domingo_vovo', 'todo', 'todo']] as const) {
      const g = new Game();
      g.start(10, true);
      while (g.state!.pending?.eventId !== stop) {
        if (g.state!.pending) await g.choose(chooseByTags(g.state!.pending, ['capivara', 'capivara2']));
        else await g.advance();
      }
      await g.choose(choice);
      expect(g.lastOutcome!.ghostChoiceId, `${stop}/${choice}`).toBe(ghost);
    }
  });
});
