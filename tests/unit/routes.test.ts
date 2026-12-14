// The route of the hovered train (presentation): where the head actually goes
// must be on the predicted route unless the train turned back or a switch or a
// semaphore changed in between (or the train crashed).
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryFileStore, createSim } from '../../packages/sim/src/index';
import { trainRoute } from '../../packages/render/src/routes';
import { buildFiles } from '../../tools/scenario/files.mjs';

const ROOT = resolve(__dirname, '../..');

function check(name: string) {
  const sc = JSON.parse(readFileSync(join(ROOT, 'tests/golden/scenarios', name), 'utf8'));
  const sim = createSim({ seed: sc.seed, files: new MemoryFileStore(buildFiles(sc, join(ROOT, 'reference/reSL/resources'))), ubPolicy: 'recover' });
  for (const [t, kind, a, b, c, d] of sc.input as [number, string, number, number, number, number][])
    sim.pushInput(kind === 'key' ? { t, type: 'key', scancode: a, down: b !== 0 } : { t, type: 'mouse', flags: a, buttons: b, x: c, y: d });
  const w = sim.world;
  const state = () =>
    [...w.switches.slice(0, w.nSwitches).map((s) => s.entry.rail?.id ?? 0), ...w.semaphores.slice(0, w.semaphoreCount).map((s) => (s.isRed ? 1 : 0))].join(',');
  const ends = new Set<string>();
  let checked = 0;
  for (let t = 1e6; t < Math.min(sc.stopAtUs, 70e6); t += 20_000) {
    const before = state();
    const predicted = w.trains.map((tr) => {
      const r = trainRoute(w, tr);
      if (r) ends.add(r.end);
      return r ? { rails: new Set(r.segments.map((s) => s.rail.id)), head: tr.head.rail?.id, carIdx: tr.headCarriageIdx, end: r.end, dst: tr.carriages[0].dstEntranceIdx, n: tr.carriageCnt, own: new Set([tr.tail.rail?.id, ...tr.carriages.slice(0, tr.carriageCnt).map((c) => c.location.rail?.id)]) } : null;
    });
    sim.advanceTo(t);
    if (sim.halted || state() !== before) continue;
    w.trains.forEach((tr, i) => {
      const p = predicted[i];
      if (!p || tr.isFreeSlot || !tr.head.rail || tr.head.rail.id === p.head) return;
      // turned back: the head is now where the tail was
      if (tr.headCarriageIdx !== p.carIdx || p.own.has(tr.head.rail.id)) return;
      if (tr.carriages[0].dstEntranceIdx !== p.dst || tr.carriageCnt !== p.n) return; // crashed or a new train in the slot
      expect(p.rails.has(tr.head.rail.id), `${name} t=${t} train ${i}`).toBe(true);
      ++checked;
    });
  }
  return { checked, ends };
}

describe('train routes', () => {
  it('the head follows the predicted route in demos', { timeout: 120_000 }, () => {
    let total = 0;
    const ends = new Set<string>();
    for (const name of readdirSync(join(ROOT, 'tests/golden/scenarios')).filter((n) => /^demo-.-s1\.json$/.test(n))) {
      const r = check(name);
      total += r.checked;
      r.ends.forEach((e) => ends.add(e));
    }
    expect(total).toBeGreaterThan(100);
    for (const e of ['exit', 'wrongExit', 'deadEnd', 'red']) expect(ends.has(e), e).toBe(true);
  });
});
