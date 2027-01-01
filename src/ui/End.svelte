<script lang="ts">
  import { game, params } from '$lib/game.svelte';
  import { ui, t, events } from '$lib/content';
  import { formatBRL, growthSplit, parseReais, annualToMonthly } from '$engine/money';
  import { score, netWorth, monthlyIncome, monthlyFixedCosts, committedMonthly, debtTotal } from '$engine/sim';
  import { monthlyRate } from '$engine/investments';
  import { renderShareCard, shareOrDownload } from '$lib/shareCard';
  import Capivara from './Capivara.svelte';
  import { isNegativado } from '$engine/state';
  import { averageWellbeing, WELLBEING_BASE } from '$engine/wellbeing';
  import Chart from './Chart.svelte';
  import GrowthChart from './GrowthChart.svelte';

  const s = $derived(game.state!);
  const g = $derived(game.ghost);
  const yours = $derived(score(s));
  const theirs = $derived(g ? score(g) : 0);
  const wealth = $derived(yours >= 20000000 ? 3 : yours >= 5000000 ? 2 : yours >= 1000000 ? 1 : 0);
  const sprite = $derived(yours >= theirs ? (wealth === 0 ? 'happy' : `happy${wealth}`) : `wealth${wealth}`);
  const lived = $derived(averageWellbeing(s.history));
  const ghostLived = $derived(g ? averageWellbeing(g.history) : null);
  const well = $derived(lived >= WELLBEING_BASE);
  // A life paid for with interest is never praised as simply lived well.
  const indebted = $derived(s.stats.interestPaid > s.stats.interestEarned || isNegativado(s));
  const verdictKey = $derived(
    indebted ? (well ? 'verdictWellDebt' : 'verdictTiredDebt') : yours === theirs ? 'verdictSame' : yours > theirs ? (well ? 'verdictRichWell' : 'verdictRichTired') : well ? 'verdictPoorWell' : 'verdictPoorTired',
  );
  const verdict = $derived(t(ui(verdictKey), { jurosPagos: s.stats.interestPaid }));
  let copied = $state(false);
  let shared = $state(false);

  // "E aos 40?": the current standing order kept for ten more years, compounding at the REAL
  // rate of the chosen instrument (nominal minus the inflation the game is running at), so the
  // answer is in the same reais of today as the score. Debt and locked money do not compound
  // at a savings rate, so the base is what is actually invested, never negative. Decades ahead
  // nobody can count on today's unusually high real Selic, so the rate is capped at the
  // long-run one (params.realRateLongRun).
  const monthly = $derived(Math.max(0, Math.round(Math.max(0, monthlyIncome(s, params) - monthlyFixedCosts(s, params) - committedMonthly(s, params)) * s.standing.savePct)));
  const realRate = $derived(Math.min(annualToMonthly(params.realRateLongRun), (1 + monthlyRate(s, params, s.standing.saveInto)) / (1 + annualToMonthly(s.macro.ipcaAnnual)) - 1));
  const base = $derived(Math.max(0, netWorth(s) - s.fgts - s.peDeMeiaLocked));
  const HORIZONS = [40, 50, 60];
  let horizon = $state(40);
  const today = (v: number) => Math.round(v / s.macro.priceIndex);
  // Money lost in the last months had no time to outgrow the yearly price jump; then only the loss is shown.
  const betsInCdb = $derived(today(s.flags.betsForgone ?? 0));
  // With nothing saved and nothing left over, the question becomes "what if I start now?".
  const empty = $derived(base <= 0);
  const fresh = $derived(empty && monthly <= 0);
  const deposit = $derived(fresh ? params.snowballMonthly : today(monthly));
  const owed = $derived(debtTotal(s));
  // In debt, the first step is the debt: a card at 15% a month beats any investment, against you.
  const codaBody = $derived(ui(empty ? (owed > 0 ? 'codaBodyDebt' : 'codaBodyStart') : monthly <= 0 ? 'codaBodyNoSaving' : 'codaBody'));
  // Money that loses to inflation has no interest on interest to show, and must not look as if it did.
  const grows = $derived(realRate > 0);
  const codaResult = $derived(ui(!grows ? 'codaResultNoGrowth' : empty ? 'codaResultStart' : monthly <= 0 ? 'codaResultNoSaving' : 'codaResult'));
  const future = $derived(growthSplit(today(base), deposit, realRate, 30));
  const totalAt = (age: number) => {
    const d = future[age - 30]!;
    return d.deposited + d.interest + d.onInterest;
  };
  let guess = $state('');
  let revealed = $state(false);

  const review = $derived(game.review);
  // The stop's vars live on its diary entry, so titles and labels render with their numbers.
  const stopVars = (d: { eventId: string; month: number }) => s.log.find((e) => e.key === `ev:${d.eventId}` && e.month === d.month)?.vars ?? {};
  const reviewTitle = (d: { eventId: string; month: number }): string => t(events[d.eventId]?.title ?? d.eventId, stopVars(d));
  const choiceLabel = (d: { eventId: string; month: number }, choiceId: string): string => t(events[d.eventId]?.choices[choiceId]?.label ?? choiceId, stopVars(d));

  async function share() {
    const text = t(ui('shareText'), { start: s.startAge, score: yours, ghost: theirs, bemEstar: lived, url: location.origin + location.pathname });
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
    } catch {
      /* user cancelled */
    }
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      /* clipboard blocked */
    }
  }

  async function shareImage() {
    const blob = await renderShareCard({ startAge: s.startAge, score: yours, ghost: theirs, wellbeing: lived, ghostWellbeing: ghostLived, sprite, url: location.origin + location.pathname }, import.meta.env.BASE_URL);
    if (!blob) return;
    const text = t(ui('shareText'), { start: s.startAge, score: yours, ghost: theirs, bemEstar: lived, url: location.origin + location.pathname });
    const how = await shareOrDownload(blob, text);
    if (how === 'downloaded') {
      shared = true;
      setTimeout(() => (shared = false), 2000);
    }
  }
</script>

<div class="container">
  <header class="row">
    <Capivara size={96} {wealth} mood={well || yours >= theirs ? 'happy' : 'calm'} />
    <div>
      <h1>{ui('endTitle')}</h1>
      <p class="muted">{ui('endScore')}</p>
    </div>
  </header>

  <div class="grid two">
    <div class="stat"><div class="label">{ui('you')}</div><div class="value big">{formatBRL(yours)}</div></div>
    <div class="stat"><div class="label">{ui('ghost')}</div><div class="value big">{formatBRL(theirs)}</div></div>
    <div class="stat"><div class="label">{ui('endWellbeing')}</div><div class="value big">{lived} <span class="small muted">de 100</span></div></div>
    {#if ghostLived !== null}
      <div class="stat"><div class="label">{ui('endGhostWellbeing')}</div><div class="value big">{ghostLived} <span class="small muted">de 100</span></div></div>
    {/if}
  </div>
  <p class="verdict">{verdict}</p>

  <div class="grid two">
    <div class="stat"><div class="label">{ui('endInterest')}</div><div class="value good">{formatBRL(s.stats.interestEarned)}</div><div class="small muted">{ui('endOnInterest')}: {formatBRL(s.stats.interestOnInterest)}</div></div>
    <div class="stat"><div class="label">{ui('endInterestPaid')}</div><div class="value" class:bad={s.stats.interestPaid > 0}>{formatBRL(s.stats.interestPaid)}</div></div>
  </div>
  {#if s.flags.betsLostReal}
    <div class="stat bets">
      <div class="label">{ui('endBets')}</div>
      <div class="value bad">{formatBRL(s.flags.betsLostReal)}</div>
      {#if betsInCdb > s.flags.betsLostReal}<div class="small muted">{t(ui('endBetsCdb'), { seria: betsInCdb })}</div>{/if}
    </div>
  {/if}
  {#if s.flags.migratedAtMonth !== undefined}
    <p class="small muted">{t(ui('statsSince'), { idade: Math.floor((s.startAge * 12 + s.flags.migratedAtMonth) / 12) })}</p>
  {/if}

  {#if s.flags.onInterestSince !== undefined}
    <p class="small muted">{t(ui('onInterestSince'), { idade: Math.floor((s.startAge * 12 + s.flags.onInterestSince) / 12) })}</p>
  {/if}

  <section class="card coda">
    <h2>{ui('codaTitle')}</h2>
    <p>{t(codaBody, { divida: today(owed), mensal: deposit, onde: s.standing.saveInto })}</p>
    {#if !revealed}
      <label class="small">
        {ui('codaGuess')}
        <input type="text" inputmode="numeric" bind:value={guess} placeholder="ex.: 300000" />
      </label>
      <button class="primary" onclick={() => (revealed = true)} disabled={!guess}>{ui('codaReveal')}</button>
    {:else}
      <p class="reveal">
        Seu palpite: <strong>{formatBRL(Math.max(0, parseReais(guess)))}</strong>.
        {t(codaResult, { aos40: totalAt(40), depositado: deposit * 120 })}
      </p>
      <div class="row horizons" role="group" aria-label={ui('codaPick')}>
        {#each HORIZONS as h (h)}
          <button type="button" aria-pressed={horizon === h} onclick={() => (horizon = h)}>{t(ui('codaHorizon'), { idade: h })}</button>
        {/each}
      </div>
      {#if grows}
      <p aria-live="polite"><strong>{t(ui('codaLong'), { idade: horizon, valor: totalAt(horizon), juros: Math.max(0, future[horizon - 30]!.onInterest) })}</strong></p>
      <GrowthChart points={future.slice(0, horizon - 30 + 1)} startAge={30} depositedLabel={ui(empty ? 'splitDeposited' : monthly <= 0 ? 'splitBaseOnly' : 'splitBase')} interestLabel={ui('splitBaseInterest')} note={t(ui('codaNote'), { taxa: Math.round(params.realRateLongRun * 100) })} />
      <p class="capi-line small"><span aria-hidden="true">🐾</span> {ui('codaCapi')}</p>
      {:else}
      <p aria-live="polite"><strong>{t(ui('codaNoGrowth'), { idade: horizon, valor: totalAt(horizon), onde: s.standing.saveInto })}</strong></p>
      {/if}
    {/if}
  </section>

  {#if g}
    <section class="card">
      <h2>{ui('ghostTitle')}</h2>
      <p class="muted small">{ui('ghostDesc')}{#if game.ghostSince !== null} {t(ui('ghostSince'), { idade: Math.floor(game.ghostSince / 12) })}{/if}</p>
      <Chart you={s.history} ghost={g.history} deflateYou={s.macro.priceIndex} deflateGhost={g.macro.priceIndex} />
      <p class="small" style="margin-top:8px">
        {#if yours === theirs}
          Empate. Vocês fizeram as mesmas contas.
        {:else if yours > theirs}
          Você venceu a Capivara por {formatBRL(yours - theirs)}. Ela quer saber como.
        {:else}
          A Capivara terminou {formatBRL(theirs - yours)} à frente, com a mesma sorte que você. As escolhas fizeram a diferença.
        {/if}
      </p>
    </section>
  {/if}

  <section class="card review">
    <h2>{ui('reviewTitle')}</h2>
    <p class="muted small">{ui('reviewDesc')}</p>
    {#if review === null}
      <p class="small muted">{ui('reviewUnavailable')}</p>
    {:else if review.length === 0}
      <p class="small">{ui('reviewNone')}</p>
    {:else}
      <ol class="decisions">
        {#each review as d (d.month + d.eventId)}
          <li>
            <strong>{reviewTitle(d)}</strong> <span class="small muted">({Math.floor(d.ageMonths / 12)} anos)</span>
            <div class="small">{ui('reviewYou')}: {choiceLabel(d, d.choiceId)} · {ui('reviewGhost')}: {choiceLabel(d, d.ghostChoiceId)}</div>
            <div class="bad">{t(ui('reviewCost'), { valor: d.cost })}</div>
          </li>
        {/each}
      </ol>
    {/if}
  </section>

  <div class="card row">
    <button class="primary" onclick={() => game.reset()}>{ui('playAgain')}</button>
    <button onclick={share}>{copied ? ui('shared') : ui('share')}</button>
    <button onclick={shareImage}>{shared ? ui('sharedImage') : ui('shareImage')}</button>
  </div>
</div>

<style>
  .two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin: 12px 0;
  }
  .big {
    font-size: 1.25rem;
  }
  .bets {
    margin: 10px 0;
  }
  .coda {
    border-color: var(--brand);
  }
  .verdict {
    font-weight: 600;
  }
  .horizons {
    margin-bottom: 10px;
  }
  .horizons [aria-pressed='true'] {
    border-color: var(--brand);
    box-shadow: inset 0 0 0 1px var(--brand);
    font-weight: 600;
  }
  .reveal {
    background: var(--surface-2);
    padding: 10px;
    border-radius: 10px;
  }
  .capi-line {
    font-style: italic;
    color: var(--ink-2);
    border-left: 3px solid var(--brand);
    padding-left: 10px;
  }
  label {
    display: grid;
    gap: 4px;
    margin-bottom: 8px;
  }
  .decisions {
    padding-left: 20px;
    display: grid;
    gap: 10px;
    margin: 8px 0 0;
  }
</style>
