<script lang="ts">
  import { ui } from '$lib/content';
  import { formatBRL } from '$engine/money';

  /** Two balances built from the same deposits: each bar is deposits, then everything interest added. */
  let { label, deposited, rows }: { label: string; deposited: number; rows: { name: string; total: number }[] } = $props();
  const max = $derived(Math.max(1, ...rows.map((r) => r.total)));
  const pct = (v: number) => (v / max) * 100;
</script>

<div class="bars" role="group" aria-label={label}>
  <div class="legend small" aria-hidden="true">
    <span><i class="sw dep"></i> {ui('duasDeposited')}</span>
    <span><i class="sw int"></i> {ui('duasInterest')}</span>
  </div>
  {#each rows as r (r.name)}
    <div class="name small"><span>{r.name}</span> <strong>{formatBRL(r.total)}</strong></div>
    <div class="bar" aria-hidden="true">
      <span class="dep" style="width:{pct(deposited)}%"></span>
      <span class="int" style="width:{pct(r.total - deposited)}%"></span>
    </div>
    <div class="small muted">{ui('duasDeposited')} {formatBRL(deposited)} · {ui('duasInterest')} {formatBRL(r.total - deposited)}</div>
  {/each}
</div>

<style>
  .bars {
    margin: 8px 0 12px;
  }
  .legend {
    display: flex;
    gap: 16px;
  }
  .sw {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 4px;
  }
  .name {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin-top: 10px;
  }
  .bar {
    display: flex;
    gap: 2px;
    height: 18px;
    margin: 4px 0;
  }
  .bar .int {
    border-radius: 0 4px 4px 0;
  }
  .dep {
    background: var(--split-deposited);
  }
  .int {
    background: var(--split-interest);
  }
</style>
