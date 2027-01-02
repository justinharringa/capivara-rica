<script lang="ts">
  import { game } from '$lib/game.svelte';
  import { events, hasSavings, t, ui } from '$lib/content';
  import type { SaveTarget, Stop } from '$engine/state';
  import { formatBRL, parseReais } from '$engine/money';
  import Chart from './Chart.svelte';
  import GrowthChart from './GrowthChart.svelte';
  import { growthSplit } from '$engine/money';
  import { monthlyRate } from '$engine/investments';
  import { averageWellbeing } from '$engine/wellbeing';
  import { params } from '$lib/game.svelte';
  import { seen, markSeen } from '$lib/seen';

  /** `answersFrom`: event time before which a tap on an answer is ignored. */
  let { stop, answersFrom = 0 }: { stop: Stop; answersFrom?: number } = $props();
  const text = $derived(events[stop.eventId]);
  const showSavings = $derived(hasSavings(stop.vars));
  const isChapter = $derived(stop.eventId === 'capitulo');
  const ghostNow = $derived(isChapter ? game.ghostNetWorthNow() : null);
  const you = $derived(isChapter ? game.state!.history : []);
  const ghostHistory = $derived(isChapter ? game.ghostHistorySoFar() : []);
  const signed = (v: number): string => (v < 0 ? '−' : '+') + formatBRL(Math.abs(v));
  // The first chapter card on this device also says that it is a save point.
  const firstChapterCard = $derived(isChapter && !seen('chapter'));
  $effect(() => {
    if (firstChapterCard) markSeen('chapter');
  });
  // The guess-then-reveal step: hide the number until the player has committed a guess.
  let guess = $state('');
  let revealed = $state(false);
  const isGuess = $derived(stop.eventId === 'primeira_aplicacao');
  const growth = $derived(isGuess ? growthSplit(0, Number(stop.vars.mensal), monthlyRate(game.state!, params, stop.vars.onde as SaveTarget), 10) : []);
  const ghostWellbeing = $derived(isChapter && ghostHistory.length ? averageWellbeing(ghostHistory, game.state!.chapterStart.ageMonths) : null);
</script>

<section class="card stop" aria-live="polite">
  <h2>{t(text?.title ?? stop.eventId, stop.vars)}</h2>
  <p>{t(text?.body ?? '', stop.vars)}</p>

  {#if isGuess && !revealed}
    <label class="small">
      Seu palpite (em reais)
      <input type="text" inputmode="numeric" bind:value={guess} placeholder="ex.: 15000" />
    </label>
    <button class="primary" onclick={() => (revealed = true)} disabled={!guess}>Revelar</button>
  {:else}
    {#if isGuess}
      <p class="reveal">
        Seu palpite: <strong>{formatBRL(Math.max(0, parseReais(guess)))}</strong>.
        Resultado: <strong>{formatBRL(Number(stop.vars.dezAnos))}</strong>, dos quais {formatBRL(Number(stop.vars.depositado))} foram depósitos.
      </p>
      <GrowthChart points={growth} note={ui('splitNominal')} />
    {/if}
    {#if isChapter}
      <div class="grid two chapter-grid">
        <div class="stat"><div class="label">{ui('chapterYou')}</div><div class="value">{formatBRL(Number(stop.vars.patrimonio))}</div></div>
        {#if ghostNow !== null}
          <div class="stat ghost">
            <div class="label">{ui('chapterGhost')}</div>
            <div class="value">
              {formatBRL(ghostNow)}
              <span class="small" class:good={Number(stop.vars.patrimonio) >= ghostNow} class:bad={Number(stop.vars.patrimonio) < ghostNow}>({signed(Number(stop.vars.patrimonio) - ghostNow)})</span>
            </div>
          </div>
        {/if}
        <div class="stat"><div class="label">{ui('chapterInterest')}</div><div class="value good">{formatBRL(Number(stop.vars.juros))}</div></div>
        <div class="stat"><div class="label">{ui('chapterInterestPaid')}</div><div class="value" class:bad={Number(stop.vars.jurosPagos) > 0}>{formatBRL(Number(stop.vars.jurosPagos))}</div></div>
        <div class="stat"><div class="label">{ui('chapterWellbeing')}</div><div class="value">{stop.vars.bemEstar}</div></div>
        {#if ghostWellbeing !== null}
          <div class="stat ghost"><div class="label">{ui('chapterGhostWellbeing')}</div><div class="value">{ghostWellbeing}</div></div>
        {/if}
      </div>
      {#if game.state!.flags.migratedAtMonth !== undefined && game.state!.chapterStart.ageMonths === game.state!.startAge * 12 + game.state!.flags.migratedAtMonth}
        <p class="small muted">{t(ui('statsSince'), { idade: Math.floor(game.state!.chapterStart.ageMonths / 12) })}</p>
      {/if}
      {#if ghostHistory.length > 1}
        <Chart {you} ghost={ghostHistory} />
      {/if}
      {#if firstChapterCard}
        <p class="small save-hint">{ui('chapterSaveHint')}</p>
      {/if}
    {/if}
    <p class="capi-line"><span aria-hidden="true">🐾</span> {t(text?.capi ?? '', stop.vars)}</p>
    {#if showSavings && text?.savingsNote}<p class="small muted"><span aria-hidden="true">💰</span> {t(text.savingsNote, stop.vars)}</p>{/if}
    <div class="choices">
      {#each stop.choices as c (c.id)}
        {@const ct = text?.choices[c.id]}
        <button onclick={(e) => e.timeStamp >= answersFrom && game.choose(c.id)}>
          <strong>{t(ct?.label ?? c.id, { ...stop.vars, ...(c.vars ?? {}) })}</strong>
          {#if ct?.detail}
            <span class="small muted">{t(ct.detail, { ...stop.vars, ...(c.vars ?? {}) })}</span>
          {/if}
          {#if showSavings && ct?.savings}<span class="small"><span aria-hidden="true">💰</span> {t(ct.savings, stop.vars)}</span>{/if}
        </button>
      {/each}
    </div>
  {/if}
</section>

<style>
  .stop {
    border-color: var(--brand);
  }
  .chapter-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin: 8px 0 12px;
  }
  .stat.ghost {
    border-left: 3px solid var(--series-ghost);
  }
  .save-hint {
    color: var(--ink-2);
    margin: 8px 0 0;
  }
  .capi-line {
    font-style: italic;
    color: var(--ink-2);
    border-left: 3px solid var(--brand);
    padding-left: 10px;
  }
  .choices {
    display: grid;
    gap: 8px;
  }
  .choices button {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-align: left;
    gap: 2px;
    padding: 10px 14px;
  }
  .reveal {
    background: var(--surface-2);
    padding: 10px;
    border-radius: 10px;
  }
  label {
    display: grid;
    gap: 4px;
    margin-bottom: 8px;
  }
</style>
