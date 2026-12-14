// Where a train goes: its path from the head along the current switch
// positions, up to the place where it leaves the field or turns back. Read
// only: the same rules as moveTrain / tryMoveAlongPath of the game.
import type { World } from '@parovozyky/sim';

type Train = World['trains'][number];
type Rail = NonNullable<Train['head']['rail']>;

/** rail ids: 0 null, 1 g_disabledSwitchPath (a switch branch that is off) */
const DISABLED_SWITCH_PATH_ID = 1;
const INNER_ENTRANCE_RAIL_TYPE = 6;
const SERVER_ENTRANCE_IDX = 6;
const CRASHED_TRAIN_ENTRANCE_IDX = 7;
const BLINKING_TRAIN_ENTRANCE_IDX = 8;

/**
 * how the route ends:
 * - exit: the train leaves through its own entrance
 * - wrongExit: it reaches another entrance and turns back
 * - deadEnd: an impasse or a switch that is set the other way; the train turns back
 * - red: a red semaphore; the train turns back
 * - crash: the blinking train crashes on a blocked road
 * - loop: the route closes on itself (the train runs in a circle)
 */
export type RouteEnd = 'exit' | 'wrongExit' | 'deadEnd' | 'red' | 'crash' | 'loop';

export interface RouteSegment {
  rail: Rail;
  /** path steps in the travel order (inclusive) */
  from: number;
  to: number;
}

export interface Route {
  segments: RouteSegment[];
  end: RouteEnd;
}

const MAX_RAILS = 200;

export function trainRoute(w: World, train: Train): Route | null {
  if (train.isFreeSlot || !train.carriageCnt) return null;
  const dst = train.carriages[0].dstEntranceIdx;
  if (dst === CRASHED_TRAIN_ENTRANCE_IDX) return null;
  const blinking = dst === BLINKING_TRAIN_ENTRANCE_IDX;
  const head = train.head.rail;
  if (!head || head.id <= DISABLED_SWITCH_PATH_ID) return null;
  let rail: Rail = head;
  let step = train.head.pathStep;
  let fwd = train.head.forwardDirection;
  const segments: RouteSegment[] = [];
  const seen = new Set<string>();
  for (let n = 0; n < MAX_RAILS; ++n) {
    const last = fwd ? rail.maxPathStep : rail.minPathStep;
    segments.push({ rail, from: step, to: last });
    const next: Rail['connections'][number] = rail.connections[fwd];
    if (!next.rail || next.rail.id === DISABLED_SWITCH_PATH_ID) {
      if (rail.type === INNER_ENTRANCE_RAIL_TYPE) {
        const own = dst === SERVER_ENTRANCE_IDX || blinking || w.entrances[dst]?.rail === rail;
        return { segments, end: own ? 'exit' : 'wrongExit' };
      }
      return { segments, end: blinking ? 'crash' : 'deadEnd' };
    }
    const sem = rail.semSlotIdByDirection[fwd];
    if (!blinking && sem !== -1 && w.semaphores[sem]?.isRed) return { segments, end: 'red' };
    const key = `${rail.id}:${fwd}`;
    if (seen.has(key)) return { segments, end: 'loop' };
    seen.add(key);
    rail = next.rail;
    step = next.slot ? w.pathSize(rail.type) - 1 : 0;
    fwd = next.slot ^ 1;
  }
  return { segments, end: 'loop' };
}

type Switch = World['switches'][number];
type Connection = Switch['entry'];

export interface SwitchBranches {
  /** the rail end where the branches meet (a path step of the trunk) */
  trunk: { rail: Rail; step: number };
  /** path steps of a branch from the junction outwards */
  active: { rail: Rail; steps: (k: number) => number; length: number };
  inactive: { rail: Rail; steps: (k: number) => number; length: number };
}

function usable(c: Connection): c is Connection & { rail: Rail } {
  return !!c.rail && c.rail.id > DISABLED_SWITCH_PATH_ID && c.rail.type !== INNER_ENTRANCE_RAIL_TYPE;
}

/** the geometry of a switch: the trunk end and both branches (entry is the one that is on) */
export function switchBranches(w: World, s: Switch): SwitchBranches | null {
  if (!usable(s.exit) || !usable(s.entry) || !usable(s.disabledPath)) return null;
  const branch = (c: Connection & { rail: Rail }) => {
    const n = w.pathSize(c.rail.type);
    return { rail: c.rail, length: n, steps: (k: number) => (c.slot ? n - 1 - k : k) };
  };
  return {
    trunk: { rail: s.exit.rail, step: s.exit.slot ? w.pathSize(s.exit.rail.type) - 1 : 0 },
    active: branch(s.entry),
    inactive: branch(s.disabledPath),
  };
}
