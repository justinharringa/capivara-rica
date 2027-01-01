<script lang="ts">
  import { ui } from '$lib/content';
  import { formatBRL, type GrowthPoint } from '$engine/money';

  /**
   * A balance year by year, stacked by origin: deposits, interest on the deposits, interest on
   * interest. The top band is the lesson: almost nothing at first, then it grows faster than the other two.
   * Tap or hover a year to read it; the table below has every shown year.
   */
  let {
    points,
    startAge,
    note = '',
    depositedLabel = ui('splitDeposited'),
    interestLabel = ui('splitInterest'),
  }: { points: GrowthPoint[]; startAge?: number; note?: string; depositedLabel?: string; interestLabel?: string } = $props();

  const W = 640;
  const H = 260;
  const M = { top: 12, right: 8, bottom: 28, left: 64 };
  const bars = $derived(points.slice(1));
  const total = (d: GrowthPoint) => d.deposited + d.interest + d.onInterest;
  const max = $derived(Math.max(1, ...points.map(total)) * 1.04);
  const slot = $derived((W - M.left - M.right) / Math.max(1, bars.length));
  const barW = $derived(Math.min(36, slot * 0.72));
  const px = (v: number) => (Math.max(0, v) / max) * (H - M.top - M.bottom);
  const y = (v: number) => H - M.bottom - px(v);
  const cx = (i: number) => M.left + slot * (i + 0.5);
  const name = (d: GrowthPoint) => (startAge === undefined ? d.year : startAge + d.year);
  const every = $derived(bars.length > 12 ? 5 : bars.length > 6 ? 2 : 1);
  const short = (v: number) => (v >= 100000000 ? `${(v / 100000000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : v >= 100000 ? `${(v / 100000).toLocaleString('pt-BR', { maximumFractionDigits: v >= 1000000 ? 0 : 1 })} mil` : formatBRL(v));
  // The year being read; the last one until the player points at another.
  let picked = $state<number | null>(null);
  // A new horizon starts from its own last year.
  $effect(() => {
    void points.length;
    picked = null;
  });
  const shown = $derived(bars[Math.min(picked ?? bars.length - 1, bars.length - 1)]);
  const parts = $derived(
    shown
      ? [
          { k: 'dep', label: depositedLabel, v: shown.deposited },
          { k: 'int', label: interestLabel, v: shown.interest },
          { k: 'comp', label: ui('splitOnInterest'), v: shown.onInterest },
        ]
      : [],
  );
  function onMove(e: PointerEvent) {
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const at = ((e.clientX - rect.left) / rect.width) * W;
    picked = Math.max(0, Math.min(bars.length - 1, Math.floor((at - M.left) / slot)));
  }
</script>

{#if shown}
  <figure class="growth">
    <figcaption class="small">
      <strong>{ui(startAge === undefined ? 'splitYear' : 'splitAge')} {name(shown)}: {formatBRL(total(shown))}</strong>
      <ul>
        {#each parts as x (x.k)}
          <li><i class="sw {x.k}"></i> {x.label}: {formatBRL(x.v)}</li>
        {/each}
      </ul>
    </figcaption>
    <svg viewBox="0 0 {W} {H}" role="img" aria-label={ui('splitAria')} onpointermove={onMove} onpointerdown={onMove} onpointerleave={(e) => {
        // A finger lifting also "leaves"; the tapped year must stay on screen.
        if (e.pointerType === 'mouse') picked = null;
      }}>
      {#each [0, 0.5, 1] as f (f)}
        <line x1={M.left} x2={W - M.right} y1={y((max / 1.04) * f)} y2={y((max / 1.04) * f)} class="gridline" />
        <text x={M.left - 6} y={y((max / 1.04) * f) + 5} class="tick" text-anchor="end">{short((max / 1.04) * f)}</text>
      {/each}
      {#each bars as d, i (d.year)}
        <g class:dim={picked !== null && picked !== i}>
          <rect x={cx(i) - barW / 2} width={barW} y={y(d.deposited)} height={px(d.deposited)} class="dep" />
          <rect x={cx(i) - barW / 2} width={barW} y={y(d.deposited + d.interest)} height={px(d.interest)} class="int" />
          <rect x={cx(i) - barW / 2} width={barW} y={y(total(d))} height={px(d.onInterest)} class="comp" />
        </g>
        {#if (i + 1) % every === 0}
          <text x={cx(i)} y={H - 8} class="tick" text-anchor="middle">{name(d)}</text>
        {/if}
      {/each}
    </svg>
    {#if note}<p class="small muted">{note}</p>{/if}
    <details class="small">
      <summary>{ui('splitTable')}</summary>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="scroll" tabindex="0" role="region" aria-label={ui('splitTable')}>
      <table>
        <thead>
          <tr><th>{ui(startAge === undefined ? 'splitYear' : 'splitAge')}</th><th>{depositedLabel}</th><th>{interestLabel}</th><th>{ui('splitOnInterest')}</th></tr>
        </thead>
        <tbody>
          {#each bars.filter((_, i) => (i + 1) % every === 0) as d (d.year)}
            <tr><td>{name(d)}</td><td>{formatBRL(d.deposited)}</td><td>{formatBRL(d.interest)}</td><td>{formatBRL(d.onInterest)}</td></tr>
          {/each}
        </tbody>
      </table>
      </div>
    </details>
  </figure>
{/if}

<style>
  .growth {
    margin: 0 0 12px;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 4px 0 8px;
    display: grid;
    gap: 2px;
  }
  .sw {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 4px;
  }
  svg {
    width: 100%;
    height: auto;
    touch-action: pan-y;
  }
  /* The surface-coloured stroke leaves a gap between the stacked pieces. */
  rect {
    stroke: var(--surface);
    stroke-width: 1.5;
  }
  .dep {
    fill: var(--split-deposited);
    background: var(--split-deposited);
  }
  .int {
    fill: var(--split-interest);
    background: var(--split-interest);
  }
  .comp {
    fill: var(--split-compound);
    background: var(--split-compound);
  }
  .dim {
    opacity: 0.45;
  }
  .gridline {
    stroke: var(--line);
  }
  .tick {
    font-size: 15px;
    fill: var(--ink-2);
  }
  .scroll {
    overflow-x: auto;
  }
  td {
    white-space: nowrap;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  td,
  th {
    text-align: right;
    padding: 4px 6px;
    border-bottom: 1px solid var(--line);
  }
</style>
