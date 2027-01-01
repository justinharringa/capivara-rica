import { describe, expect, it } from 'vitest';
import { brParams } from '$engine/testParams';
import { runWithPolicy } from '$engine/sim';
import { capivaraPolicy, gastaoPolicy } from '$engine/policies';
import { events, t } from './content';

const p = brParams();

describe('texts as the player reads them', () => {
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
