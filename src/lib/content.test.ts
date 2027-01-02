import { describe, expect, it } from 'vitest';
import { brParams } from '$engine/testParams';
import { newGame, runWithPolicy } from '$engine/sim';
import { capivaraPolicy, gastaoPolicy } from '$engine/policies';
import { events, hasSavings, strings, t } from './content';

const p = brParams();

describe('texts as the player reads them', () => {
  it('the lunch boxes compare what each answer saves, in whole reais', () => {
    const s = newGame({ seed: 1, startAge: 14 }, p);
    expect(s.pending!.eventId).toBe('lanche');
    const { choices, savingsNote } = events.lanche!;
    const lines = [savingsNote!, ...['cantina', 'sexta', 'casa'].map((c) => choices[c]!.savings!)].map((x) => t(x, s.pending!.vars));
    for (const line of lines) expect(line).not.toMatch(/\{\w+\}|,\d\d/);
    expect(lines[0]).toMatch(/R\$\s532 dos R\$\s5\.524/);
    expect(lines[3]).toMatch(/R\$\s1\.725\sem\s1\sano · R\$\s7\.436\sem\s4\sanos/);
    // A question left open in an older build lacks some of the numbers: no note, no lines.
    const { sextaJuros4, ...older } = s.pending!.vars;
    expect(sextaJuros4).toBeDefined();
    expect([hasSavings(s.pending!.vars), hasSavings(older)]).toEqual([true, false]);
    expect(strings.help.lanche).toContain('{taxa}%');
  });

  it('no placeholder is left raw, and no large amount shows up as bare centavos', () => {
    for (const startAge of [10, 14, 18] as const) {
      for (const seed of [1, 2, 3, 4]) {
        for (const policy of [capivaraPolicy, gastaoPolicy]) {
          const s = runWithPolicy({ seed, startAge }, p, policy);
          for (const e of s.log) {
            const [kind, id, choice] = e.key.split(':');
            if (kind !== 'ev' && kind !== 'ch') continue;
            const ev = events[id!]!;
            const c = choice ? ev.choices[choice]! : null;
            const shown = (c ? [c.label, c.detail ?? '', c.result ?? ''] : [ev.title, ev.body, ev.capi]).map((x) => t(x, e.vars)).join(' ');
            expect(shown, e.key).not.toMatch(/\{\w+\}/);
            expect(shown, e.key).not.toMatch(/(?<![\d.,])\d{5,}(?![\d.,]*\d)/);
          }
        }
      }
    }
  });
});
