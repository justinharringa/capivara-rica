<script lang="ts">
  import { game, params } from '$lib/game.svelte';
  import { ui, strings, events, t } from '$lib/content';
  import { formatBRL } from '$engine/money';
  import { netWorth, monthlyIncome, comprometimento, debtTotal, canTreat, treatCost, treatMood, treatsThisMonth, TREATS_A_MONTH } from '$engine/sim';
  import { savedTotal } from '$engine/investments';
  import { capRoom } from '$engine/card';
  import { isNegativado, chapterOf, CHAPTERS } from '$engine/state';
  import Capivara from './Capivara.svelte';
  import StopCard from './StopCard.svelte';
  import Standing from './Standing.svelte';
  import Outcome from './Outcome.svelte';
  import Stat from './Stat.svelte';
  import MoveMoney from './MoveMoney.svelte';
  import { WELLBEING_HIGH, WELLBEING_LOW, hobbyOf, isExhausted, wellbeingFactors, wellbeingTarget } from '$engine/wellbeing';
  import { seen, markSeen } from '$lib/seen';
  import { soundEnabled, setSoundEnabled, playTick } from '$lib/sound';
  import { untrack } from 'svelte';

  const s = $derived(game.state!);
  const nw = $derived(netWorth(s));
  const years = $derived(Math.floor(s.ageMonths / 12));
  const months = $derived(s.ageMonths % 12);
  const income = $derived(monthlyIncome(s, params));
  const comp = $derived(comprometimento(s, params));
  const compClass = $derived(comp >= params.comprometimentoRed ? 'bad' : comp >= params.comprometimentoYellow ? 'warn' : 'good');
  const compLabel = $derived(comp >= params.comprometimentoRed ? 'alto' : comp >= params.comprometimentoYellow ? 'atenção' : 'ok');
  const wealth = $derived(nw >= 20000000 ? 3 : nw >= 5000000 ? 2 : nw >= 1000000 ? 1 : 0);
  // The accessories follow the money; the face follows how the player is doing.
  const mood = $derived(isNegativado(s) || comp >= params.comprometimentoRed || isExhausted(s) || s.flags.coxinhaDor ? 'worried' : s.wellbeing >= WELLBEING_HIGH ? 'happy' : 'calm');
  const factors = $derived(wellbeingFactors(s, params));
  const hobby = $derived(hobbyOf(s));
  const wbGap = $derived(wellbeingTarget(s, params) - s.wellbeing);
  const ghostWb = $derived(game.ghostNow()?.wellbeing ?? null);
  // Three sheets: child to 14, teen to 18, adult after (the game's own isAdult boundary).
  const age = $derived(s.ageMonths < 14 * 12 ? 'child' : s.ageMonths < 18 * 12 ? 'teen' : 'adult');
  const ghostNow = $derived(game.ghostNetWorthNow());
  const chapter = $derived(chapterOf(s.ageMonths));
  const chapterFrom = $derived(Math.max(chapter.fromAge, s.startAge) * 12);
  const chapterPct = $derived(Math.round(((s.ageMonths - chapterFrom) / (chapter.toAge * 12 - chapterFrom)) * 100));
  const lm = $derived(s.lastMonth);
  let moveOpen = $state(false);
  const treat = $derived(canTreat(s, params));
  // What the last coxinha did, shown only in the month it was eaten; then what the next one will do.
  let treatLift = $state<number | null>(null);
  const treatNote = $derived.by(() => {
    if (treat === 'mes') return ui('coxinhaDor');
    const eaten = treatsThisMonth(s);
    const notes: string[] = [];
    if (treat === 'ok' && eaten === TREATS_A_MONTH - 1) return ui('coxinhaAviso');
    if (eaten && treatLift !== null) notes.push(treatLift > 0 ? 'coxinhaBoa' : 'coxinhaRotina');
    if (treat === 'dinheiro') notes.push('coxinhaSemDinheiro');
    else if (!notes.length) notes.push({ novidade: 'coxinhaVai', cedo: 'coxinhaCedo', sempre: 'coxinhaSempre' }[treatMood(s)]);
    return notes.map((n) => ui(n)).join(' ');
  });
  const treatOff = $derived(treat !== 'ok' || game.busy);
  // One press, one coxinha: a double tap or a held key must not run past the warning unread.
  const TREAT_PAUSE_MS = 800;
  // The next question's answers land where "Continuar" was: a double tap must not answer it unread.
  let answersFrom = $state(0);
  function continueToStop(e: MouseEvent) {
    answersFrom = e.timeStamp + TREAT_PAUSE_MS;
    game.dismissOutcome();
  }
  let lastTreat = -Infinity;
  function eat(e: MouseEvent) {
    if (treatOff || e.timeStamp - lastTreat < TREAT_PAUSE_MS) return;
    lastTreat = e.timeStamp;
    treatLift = game.eatCoxinha();
  }
  // One-time guide on the first Play screen of this device; dismissed with one tap.
  let showGuide = $state(!seen('guide'));
  function dismissGuide() {
    markSeen('guide');
    showGuide = false;
  }
  // The monthly tick: the age line and the Capivara nudge for 220 ms when a month passes. A
  // tick already running is left to finish (fast-forward steps every 25 ms, so restarting it
  // would only jitter); the next month after it ends starts a new one, a steady beat while
  // time runs. Cleared by a timer, not by animationend, which never fires when
  // prefers-reduced-motion removes the animation.
  let ticking = $state(false);
  let seenAge: number | null = null;
  let tickTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const age = s.ageMonths;
    untrack(() => {
      if (seenAge !== null && age !== seenAge && !ticking) {
        ticking = true;
        clearTimeout(tickTimer);
        tickTimer = setTimeout(() => (ticking = false), 240);
      }
      seenAge = age;
    });
    return () => clearTimeout(tickTimer);
  });
  // Optional click on a single "Próximo mês" tap; off by default, remembered per device.
  let sound = $state(soundEnabled());
  function toggleSound() {
    sound = !sound;
    setSoundEnabled(sound);
    if (sound) playTick();
  }
  function nextMonth() {
    if (sound) playTick();
    void game.advance(false);
  }
  // Keyed by the entry's absolute position in the log, which is stable while the log only grows.
  const recent = $derived(s.log.slice(-8).map((e, i, arr) => ({ e, key: s.log.length - arr.length + i })).reverse());

  const signed = (v: number): string => (v < 0 ? '−' : '+') + formatBRL(Math.abs(v));

  function logText(e: (typeof s.log)[number]): string {
    if (e.key.startsWith('ev:')) return events[e.key.slice(3)]?.title ? t(events[e.key.slice(3)]!.title, e.vars) : e.key;
    if (e.key.startsWith('ch:')) {
      const [, ev, ch] = e.key.split(':');
      const label = events[ev!]?.choices[ch!]?.label;
      return label ? `→ ${t(label, e.vars)}` : e.key;
    }
    const tpl = strings.log[e.key];
    return tpl ? t(tpl, e.vars) : e.key;
  }
</script>

<!-- Under the choices while a stop is open, so it never pushes them below the fold. -->
{#snippet wellbeingLine()}
  <p class="lastmonth small muted">
    <strong>{ui('wbTitle')}</strong> ({wbGap > 0 ? ui('wbUp') : wbGap < 0 ? ui('wbDown') : ui('wbSteady')}):
    {#each factors as f, i (f.id)}{i ? ' · ' : ''}<span class:good={f.delta > 0} class:bad={f.delta < 0}>{f.delta > 0 ? '+' : '−'}{Math.abs(f.delta)} {strings.app.wbFactors[f.id]}{f.id === 'hobby' && hobby ? ` (${strings.app.hobbies[hobby]})` : ''}</span>{:else}{ui('wbNone')}{/each}
    {#if s.wellbeing + (s.flags.coxinhaDor ?? 0) < WELLBEING_LOW}<br /><span class="bad">{ui('wbLow')}</span>{/if}
  </p>
{/snippet}

{#snippet treatAction()}
  <!-- aria-disabled, not disabled: the button turns itself off and must keep the keyboard focus. -->
  <button type="button" aria-disabled={treatOff} onclick={eat} onkeydown={(e) => e.repeat && e.key === 'Enter' && e.preventDefault()}>{t(ui('coxinhaComer'), { valor: treatCost(s, params) })}</button>
  <span class="small muted" role="status">{treatNote}</span>
{/snippet}

<div class="container">
  <header class="row top">
    <span class="capi-wrap" class:hop={ticking}>
      <Capivara size={64} {wealth} {mood} {age} />
    </span>
    <div class="who">
      <strong class:tick={ticking}>{ui('age')}: {years} anos{months ? ` e ${months} ${months === 1 ? 'mês' : 'meses'}` : ''}</strong>
      <div class="small muted">
        {strings.app.jobs[s.career.job]} · {strings.app.living[s.living]}
        {#if s.career.study} · {ui('studying')}: {s.career.study.label} ({s.career.study.remaining} meses){/if}
        {#if isNegativado(s)} · <span class="bad">{ui('negativado')}</span>{/if}
      </div>
      <div class="chapter small">
        <span>{ui('chapter')} {chapter.n} de {CHAPTERS.length} · {strings.app.chapters[chapter.id]}</span>
        <progress max="100" value={chapterPct} aria-label="Progresso do capítulo">{chapterPct}%</progress>
      </div>
    </div>
  </header>

  {#if showGuide}
    <section class="card guide" aria-label={ui('guideTitle')}>
      <h3>{ui('guideTitle')}</h3>
      <ul class="small">
        <li>{ui('guide1')}</li>
        <li>{ui('guide2')}</li>
        <li>{ui('guide3')}</li>
      </ul>
      <button type="button" class="primary" onclick={dismissGuide}>{ui('guideDismiss')}</button>
    </section>
  {/if}

  <div class="grid">
    <Stat id="netWorth" label={ui('netWorth')} valueClass={nw < 0 ? 'bad' : ''}>{formatBRL(nw)}</Stat>
    {#if ghostNow !== null}
      <Stat id="ghostNow" label={ui('ghostNow')} ghost>
        {formatBRL(ghostNow)}
        <span class="small" class:good={nw >= ghostNow} class:bad={nw < ghostNow}>({signed(nw - ghostNow)})</span>
        {#if game.ghostSince !== null}<br /><span class="small muted">{t(ui('ghostSinceShort'), { idade: Math.floor(game.ghostSince / 12) })}</span>{/if}
      </Stat>
    {/if}
    <Stat id="cash" label={ui('cash')} valueClass={s.cash < 0 ? 'bad' : ''}>{formatBRL(s.cash)}</Stat>
    <Stat id="saved" label={ui('saved')}>
      {formatBRL(savedTotal(s))}
      {#snippet action()}
        <button type="button" aria-expanded={moveOpen} aria-controls="move-money" onclick={() => (moveOpen = !moveOpen)}>{ui('move')}</button>
      {/snippet}
    </Stat>
    <Stat id="debt" label={ui('debt')} valueClass={debtTotal(s) > 0 ? 'bad' : ''}>{formatBRL(debtTotal(s))}</Stat>
    <Stat id="income" label={ui('income')}>{formatBRL(income)}</Stat>
    <Stat id="committed" label={ui('committed')} valueClass={compClass}>{Math.round(comp * 100)}% <span class="small">({compLabel})</span></Stat>
    <!-- Not while a stop is open: it would push the choices further down. -->
    <Stat id="wellbeing" label={ui('wellbeing')} action={s.pending ? undefined : treatAction}>
      <meter min="0" max="100" low="40" high="68" optimum="80" value={s.wellbeing} aria-label={ui('wellbeing')}>{s.wellbeing}</meter> {s.wellbeing}
      {#if ghostWb !== null}<br /><span class="small muted">{t(ui('wbGhost'), { bemEstar: ghostWb })}</span>{/if}
    </Stat>
    {#if s.card.has}
      <Stat id="cardInfo" label={ui('cardInfo')} valueClass="small">
        {ui('cardLimit')} {formatBRL(s.card.limit)}
        {#if s.card.revolving > 0}<br /><span class="bad">{ui('cardRevolving')} {formatBRL(s.card.revolving)}</span><br /><span class="muted">{ui('capRoom')}: {formatBRL(capRoom(s, params))}</span>{/if}
        {#if s.card.blocked}<br /><span class="bad">bloqueado</span>{/if}
      </Stat>
    {/if}
  </div>

  {#if !s.pending}{@render wellbeingLine()}{/if}

  {#if moveOpen}
    <MoveMoney onclose={() => (moveOpen = false)} />
  {/if}

  {#if lm}
    <p class="lastmonth small muted" aria-live="polite">
      <strong>{ui('lastMonth')}:</strong>
      <span class="good">+{formatBRL(lm.income)} {ui('lmIncome')}</span>
      · <span>−{formatBRL(lm.costs)} {ui('lmCosts')}</span>
      {#if lm.committed > 0}· <span>−{formatBRL(lm.committed)} {ui('lmCommitted')}</span>{/if}
      {#if lm.saved > 0}· <span>{formatBRL(lm.saved)} {ui('lmSaved')}</span>{/if}
      {#if lm.interestEarned > 0}· <span class="good">+{formatBRL(lm.interestEarned)} {ui('lmInterest')}</span>{#if lm.interestOnInterest > 0}{' '}({t(ui('lmOnInterest'), { valor: lm.interestOnInterest })}){/if}{/if}
      {#if lm.interestPaid > 0}· <span class="bad">−{formatBRL(lm.interestPaid)} {ui('lmInterestPaid')}</span>{/if}
      {#if lm.betsLost > 0}· <span class="bad">−{formatBRL(lm.betsLost)} {ui('lmBets')}</span>{/if}
    </p>
  {/if}

  {#if game.outcomeFirst && game.lastOutcome}
    <Outcome outcome={game.lastOutcome} />
    <div class="card row controls">
      <button class="primary" onclick={continueToStop}>{ui('outContinue')}</button>
    </div>
  {:else if s.pending}
    <StopCard stop={s.pending} {answersFrom} />
    {@render wellbeingLine()}
  {:else}
    {#if game.lastOutcome}
      <Outcome outcome={game.lastOutcome} />
    {/if}
    <div class="card row controls">
      <button class="primary" onclick={nextMonth} disabled={game.busy}>{ui('next')}</button>
      <button onclick={() => game.advance(true)} disabled={game.busy}>{ui('fast')}</button>
      <button type="button" class="icon" aria-pressed={sound} aria-label={ui('sound')} title={ui('sound')} onclick={toggleSound}>
        <span aria-hidden="true">{sound ? '🔊' : '🔇'}</span>
      </button>
    </div>
  {/if}

  <Standing />

  <details class="card" open>
    <summary><strong>{ui('log')}</strong></summary>
    <ul class="log small">
      {#each recent as { e, key } (key)}
        <li class={e.kind}><span class="muted">{Math.floor(e.ageMonths / 12)}a{e.ageMonths % 12 ? `${e.ageMonths % 12}m` : ''}</span> {logText(e)}</li>
      {/each}
    </ul>
  </details>
</div>

<style>
  .top {
    margin-bottom: 12px;
  }
  .who {
    min-width: 0;
    flex: 1;
  }
  .capi-wrap {
    display: block;
    flex: none;
  }
  .hop {
    animation: hop 220ms ease-out;
  }
  .tick {
    display: inline-block;
    animation: tick 220ms ease-out;
  }
  @keyframes hop {
    0%,
    100% {
      transform: translateY(0);
    }
    40% {
      transform: translateY(-4px);
    }
  }
  @keyframes tick {
    0%,
    100% {
      transform: scale(1);
    }
    40% {
      transform: scale(1.05);
    }
  }
  .controls {
    flex-wrap: wrap;
  }
  .controls .icon {
    margin-left: auto;
    padding: 8px 12px;
    font-size: 18px;
    line-height: 1;
  }
  .controls .icon[aria-pressed='true'] {
    border-color: var(--brand);
  }
  @media (prefers-reduced-motion: reduce) {
    .hop,
    .tick {
      animation: none;
    }
  }
  .chapter {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 4px;
    color: var(--ink-2);
  }
  .chapter progress {
    flex: 1;
    max-width: 120px;
    height: 8px;
    accent-color: var(--brand);
  }
  .grid {
    margin-bottom: 12px;
  }
  .lastmonth {
    margin: 0 0 12px;
    line-height: 1.6;
  }
  .guide {
    border-left: 4px solid var(--brand);
    margin-bottom: 12px;
  }
  .guide h3 {
    margin-bottom: 6px;
  }
  .guide ul {
    margin: 0 0 10px;
    padding-left: 18px;
    display: grid;
    gap: 4px;
  }
  meter {
    width: 70px;
    vertical-align: middle;
  }
  .log {
    list-style: none;
    padding: 0;
    margin: 8px 0 0;
    display: grid;
    gap: 4px;
  }
  .log li.bad {
    color: var(--bad);
  }
  .log li.good {
    color: var(--good);
  }
  .log li.choice {
    color: var(--ink-2);
  }
</style>
