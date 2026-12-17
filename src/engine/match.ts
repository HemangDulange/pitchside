// Minute-by-minute match simulation. Pure TypeScript (runs in the browser and in Node).
import {
  AI, ASSIST_PAS_POWER, ASSIST_WEIGHTS, CARD_ROLE_WEIGHTS, CENTRAL_ATTACK_ROLES, DISCIPLINE,
  FITNESS, HIGH_LINE_PHY_PIVOT, INJURIES, KNOCKOUT, MATCH, MAX_SUBS, RATINGS, SHOOTER_ATT_POWER,
  OPEN_PLAY_XG_COMP, SET_PIECES, SHOOTER_WEIGHTS, TACTIC_EFFECTS, WIDE_ROLES,
} from './config';
import type { TacticEffect } from './config';
import { commentaryLine } from './commentary';
import type { CommentaryCtx } from './commentary';
import { effectiveRating, fitnessPenalty, positionPenalty, slotRoles } from './positions';
import { hashSeed, mulberry32 } from './rng';
import type { Rng } from './rng';
import { resolveTaker, setPieceSkill, shootoutOrder } from './setpieces';
import { computeLines } from './strength';
import type {
  EnginePlayer, LineStrengths, MatchEvent, MatchEventType, MatchResult, MatchStats,
  PlayerMatchLine, Role, Tactics, TeamInput,
} from './types';

export interface MatchOptions {
  commentary?: boolean;   // generate text lines (off in calibration for speed)
  neutral?: boolean;      // no home advantage
  /** Knockout decider (second leg or final): level on aggregate after 90' -> extra time -> penalties.
   *  previous = goals already scored in the first leg by [this home side, this away side]. */
  knockout?: { previous: [number, number]; twoLegged: boolean; noExtraTime?: boolean };
  /** Scales every chance's xG: a league's scoring character (FOREIGN.goalScale). Default 1. */
  xgScale?: number;
  /** Chance rate while level late on (FOREIGN.levelLate; default MATCH.levelLateChanceMult). */
  levelLateMult?: number;
}

interface LivePlayer extends EnginePlayer {
  side: 0 | 1;
  started: boolean;
  onAt: number;           // elapsed tick when he came on
  offAt: number | null;
  yellow: boolean;
  red: boolean;
  goals: number;
  assists: number;
  shotsOn: number;
  bigMisses: number;
  saves: number;
  conceded: number;
  injured: boolean;
  startFitness: number;
  roleSum: number;        // for average effective rating
  roleTicks: number;
}

interface Side {
  idx: 0 | 1;
  input: TeamInput;
  roles: Role[];
  xi: (LivePlayer | null)[];
  bench: LivePlayer[];
  appeared: LivePlayer[];
  tactics: Tactics;
  effFor: TacticEffect;     // combined product of own tactic multipliers
  subsUsed: number;
  lines: LineStrengths;
  missing: number;          // players missing from the XI (red cards / injuries without subs)
  goals: number;
  shots: number;
  onTarget: number;
  xg: number;
  corners: number;
  yellows: number;
  reds: number;
  poss: number;
  aiSubTimes: number[];
  attPhy: number;
}

type Phase = 'pre' | 'first' | 'ht' | 'second' | 'etbreak' | 'et' | 'pens' | 'ft';

interface Shootout {
  order: [LivePlayer[], LivePlayer[]];
  taken: [number, number];
  scored: [number, number];
  turn: 0 | 1;
}

/** Soft cap on strength differences. */
function sat(d: number): number {
  const S = MATCH.diffSaturation;
  return S * Math.tanh(d / S);
}

function combine(t: Tactics): TacticEffect {
  const parts = [
    TACTIC_EFFECTS.mentality[t.mentality], TACTIC_EFFECTS.pressing[t.pressing],
    TACTIC_EFFECTS.tempo[t.tempo], TACTIC_EFFECTS.width[t.width], TACTIC_EFFECTS.line[t.line],
  ];
  const r: TacticEffect = {
    chanceFor: 1, chanceAgainst: 1, xgFor: 1, xgAgainst: 1, possession: 0, fatigue: 1, cards: 1,
    wideWeight: 1, centralWeight: 1, highLineBigChance: 0,
  };
  for (const p of parts) {
    r.chanceFor *= p.chanceFor;
    r.chanceAgainst *= p.chanceAgainst;
    r.xgFor *= p.xgFor;
    r.xgAgainst *= p.xgAgainst;
    r.possession += p.possession;
    r.fatigue *= p.fatigue;
    r.cards *= p.cards;
    r.wideWeight *= p.wideWeight;
    r.centralWeight *= p.centralWeight;
    r.highLineBigChance += p.highLineBigChance;
  }
  return r;
}

const MENTALITY_LABEL: Record<Tactics['mentality'], string> = {
  defensive: 'sitting deeper and protecting what they have',
  balanced: 'back to a balanced shape',
  attacking: 'throwing bodies forward',
};

export class MatchSim {
  readonly sides: [Side, Side];
  phase: Phase = 'pre';
  minute = 0;
  extra = 0;
  elapsed = 0;
  events: MatchEvent[] = [];
  private rng: Rng;
  private crng: Rng;          // commentary rng (does not affect results)
  private commentary: boolean;
  private neutral: boolean;
  private st1: number;
  private st2 = 0;
  private secondHalfEvents = 0;
  private linesDirty = true;
  private lastFiller = 0;
  private injuries: { pid: number; side: 0 | 1; weeks: number; injury: string }[] = [];
  private knockout: MatchOptions['knockout'];
  private xgScale: number;
  private levelLateMult: number;
  private aet = false;
  private shootout: Shootout | null = null;
  private goalLog: { pid: number; assist: number | null; minute: number; side: 0 | 1 }[] = [];

  constructor(home: TeamInput, away: TeamInput, seed: number, options: MatchOptions = {}) {
    this.rng = mulberry32(seed);
    this.crng = mulberry32(hashSeed(seed, 'commentary'));
    this.commentary = options.commentary ?? true;
    this.neutral = options.neutral ?? false;
    this.knockout = options.knockout;
    this.xgScale = options.xgScale ?? 1;
    this.levelLateMult = options.levelLateMult ?? MATCH.levelLateChanceMult;
    this.sides = [this.makeSide(home, 0), this.makeSide(away, 1)];
    this.st1 = this.rng.int(MATCH.firstHalfStoppage[0], MATCH.firstHalfStoppage[1]);
    for (const s of this.sides) {
      if (s.input.ai) {
        const n = 3;
        const [a, b] = AI.subWindow;
        s.aiSubTimes = Array.from({ length: n }, () => this.rng.int(a, b)).sort((x, y) => x - y);
      }
    }
    this.refreshLines();
  }

  // ------------------------------------------------------------------ setup
  private live(p: EnginePlayer, side: 0 | 1, started: boolean): LivePlayer {
    return {
      ...p, side, started, onAt: 0, offAt: null, yellow: false, red: false, goals: 0, assists: 0,
      shotsOn: 0, bigMisses: 0, saves: 0, conceded: 0, injured: false, startFitness: p.fitness,
      roleSum: 0, roleTicks: 0,
    };
  }

  private makeSide(input: TeamInput, idx: 0 | 1): Side {
    const roles = slotRoles(input.formation);
    const xi = roles.map((_, i) => (input.xi[i] ? this.live(input.xi[i], idx, true) : null));
    const bench = input.bench.map((p) => this.live(p, idx, false));
    return {
      idx, input, roles, xi, bench, appeared: xi.filter((p): p is LivePlayer => p !== null),
      tactics: { ...input.tactics }, effFor: combine(input.tactics), subsUsed: 0,
      lines: { GK: 0, DEF: 0, MID: 0, ATT: 0 }, missing: xi.filter((p) => !p).length,
      goals: 0, shots: 0, onTarget: 0, xg: 0, corners: 0, yellows: 0, reds: 0, poss: 0,
      aiSubTimes: [], attPhy: 70,
    };
  }

  private refreshLines(): void {
    for (const s of this.sides) {
      s.lines = computeLines(s.xi, s.roles, s.tactics);
      let phy = 0, n = 0;
      s.xi.forEach((p, i) => {
        if (p && (s.roles[i] === 'ST' || s.roles[i] === 'LW' || s.roles[i] === 'RW')) { phy += p.phy; n++; }
      });
      s.attPhy = n ? phy / n : 70;
    }
    this.linesDirty = false;
  }

  // ------------------------------------------------------------------ public API
  get score(): [number, number] {
    return [this.sides[0].goals, this.sides[1].goals];
  }

  get finished(): boolean {
    return this.phase === 'ft';
  }

  get isHalfTime(): boolean {
    return this.phase === 'ht';
  }

  /** Half-time or the break before extra time: the UI pauses for changes. */
  get isBreak(): boolean {
    return this.phase === 'ht' || this.phase === 'etbreak';
  }

  get inExtraTime(): boolean {
    return this.phase === 'etbreak' || this.phase === 'et' || this.phase === 'pens';
  }

  /** Aggregate score for two-legged ties, [home, away]; null otherwise. */
  get aggregate(): [number, number] | null {
    if (!this.knockout?.twoLegged) return null;
    const [p0, p1] = this.knockout.previous;
    return [p0 + this.sides[0].goals, p1 + this.sides[1].goals];
  }

  get penaltyScore(): [number, number] | null {
    return this.shootout ? [...this.shootout.scored] as [number, number] : null;
  }

  private maxSubs(): number {
    return MAX_SUBS + (this.inExtraTime ? KNOCKOUT.extraTimeSubs : 0);
  }

  private needsExtraTime(): boolean {
    if (!this.knockout) return false;
    const [p0, p1] = this.knockout.previous;
    return p0 + this.sides[0].goals === p1 + this.sides[1].goals;
  }

  onPitch(side: 0 | 1): { player: LivePlayer | null; role: Role }[] {
    const s = this.sides[side];
    return s.xi.map((p, i) => ({ player: p, role: s.roles[i] }));
  }

  benchFor(side: 0 | 1): LivePlayer[] {
    return this.sides[side].bench;
  }

  subsLeft(side: 0 | 1): number {
    return Math.max(0, this.maxSubs() - this.sides[side].subsUsed);
  }

  tacticsFor(side: 0 | 1): Tactics {
    return { ...this.sides[side].tactics };
  }

  setAi(side: 0 | 1, ai: boolean): void {
    const s = this.sides[side];
    if (ai && !s.input.ai) {
      const from = Math.max(this.minute + 1, AI.subWindow[0]);
      const to = Math.max(from, AI.subWindow[1]);
      s.aiSubTimes = Array.from({ length: this.subsLeft(side) }, () => this.rng.int(from, to)).sort((a, b) => a - b);
    }
    s.input = { ...s.input, ai };
  }

  setTactics(side: 0 | 1, tactics: Tactics, announce = true): void {
    const s = this.sides[side];
    const changed = s.tactics.mentality !== tactics.mentality;
    s.tactics = { ...tactics };
    s.effFor = combine(tactics);
    this.linesDirty = true;
    if (announce && changed) {
      this.push('tactic', side, undefined, undefined, { p: MENTALITY_LABEL[tactics.mentality] });
    }
  }

  /** Make a substitution. Returns an error message or null on success. */
  makeSub(side: 0 | 1, outPid: number, inPid: number): string | null {
    const s = this.sides[side];
    if (this.phase === 'ft') return 'The match is over.';
    if (this.phase === 'pens') return 'No substitutions during a penalty shoot-out.';
    if (s.subsUsed >= this.maxSubs()) return `No substitutions left (max ${this.maxSubs()}).`;
    const slot = s.xi.findIndex((p) => p?.id === outPid);
    const benchIdx = s.bench.findIndex((p) => p.id === inPid);
    if (slot < 0) return 'That player is not on the pitch.';
    if (benchIdx < 0) return 'That player is not available on the bench.';
    const out = s.xi[slot]!;
    const inc = s.bench[benchIdx];
    out.offAt = this.elapsed;
    inc.onAt = this.elapsed;
    s.xi[slot] = inc;
    s.bench.splice(benchIdx, 1);
    s.appeared.push(inc);
    s.subsUsed++;
    this.linesDirty = true;
    if (this.phase === 'second') this.secondHalfEvents++;
    this.push('sub', side, out.id, inc.id, { p: out.name, a: inc.name });
    return null;
  }

  /** Put a bench player into an empty slot (after an injury with no immediate sub). */
  private fillEmptySlot(side: 0 | 1, slot: number): boolean {
    const s = this.sides[side];
    if (s.subsUsed >= this.maxSubs() || s.bench.length === 0) return false;
    const role = s.roles[slot];
    let best = -1, bestV = -999;
    s.bench.forEach((p, i) => {
      const v = effectiveRating(p, role);
      if (v > bestV) { bestV = v; best = i; }
    });
    if (best < 0) return false;
    const inc = s.bench[best];
    inc.onAt = this.elapsed;
    s.xi[slot] = inc;
    s.bench.splice(best, 1);
    s.appeared.push(inc);
    s.subsUsed++;
    s.missing = Math.max(0, s.missing - 1);
    this.linesDirty = true;
    return true;
  }

  /** Advance one step: kick-off, one minute of play, half-time or full-time. */
  step(): MatchEvent[] {
    const before = this.events.length;
    switch (this.phase) {
      case 'pre':
        this.phase = 'first';
        this.push('kickoff', -1);
        break;
      case 'first':
        if (this.minute < 45) this.minute++;
        else this.extra++;
        this.simMinute();
        if (this.minute === 45 && this.extra >= this.st1) {
          this.phase = 'ht';
          this.push('halftime', -1);
        }
        break;
      case 'ht':
        this.phase = 'second';
        this.minute = 45;
        this.extra = 0;
        this.push('secondhalf', -1);
        break;
      case 'second':
        if (this.minute < 90) this.minute++;
        else this.extra++;
        if (this.minute === 90 && this.extra === 0) {
          const [a, b] = MATCH.secondHalfStoppage;
          this.st2 = Math.min(b, this.rng.int(a, a + 2) + Math.floor(this.secondHalfEvents / 4));
        }
        this.simMinute();
        if (this.minute === 90 && this.extra >= this.st2) {
          if (this.needsExtraTime() && this.knockout?.noExtraTime) {
            // straight to penalties (League Cup)
            this.phase = 'pens';
            this.startShootout();
            this.push('penalties', -1);
          } else if (this.needsExtraTime()) {
            this.phase = 'etbreak';
            this.push('etbreak', -1);
          } else {
            this.finish();
          }
        }
        break;
      case 'etbreak':
        this.phase = 'et';
        this.minute = 90;
        this.extra = 0;
        this.aet = true;
        for (const s of this.sides) if (s.input.ai) s.aiSubTimes.push(this.rng.int(96, 108));
        this.push('extratime', -1);
        break;
      case 'et':
        this.minute++;
        this.simMinute();
        if (this.minute >= 120) {
          if (this.needsExtraTime()) {
            this.phase = 'pens';
            this.startShootout();
            this.push('penalties', -1);
          } else {
            this.finish();
          }
        }
        break;
      case 'pens':
        this.penaltyKick();
        break;
      case 'ft':
        break;
    }
    return this.events.slice(before);
  }

  private finish(): void {
    this.phase = 'ft';
    this.push('fulltime', -1);
    const ev = this.events[this.events.length - 1];
    if (this.commentary && this.shootout) {
      const [a, b] = this.shootout.scored;
      const w = a > b ? 0 : 1;
      ev.text = `It's all over! ${this.sides[w].input.shortName} win ${Math.max(a, b)}-${Math.min(a, b)} on penalties.`;
    }
  }

  private startShootout(): void {
    const order = this.sides.map((s) => {
      const outfield = s.xi.filter((p, i): p is LivePlayer => !!p && i !== 0);
      const keeper = s.xi[0];
      // chosen penalty taker, captain, then by penalty skill; the keeper goes last
      const sorted = shootoutOrder(outfield, s.input.setPieces);
      return keeper ? [...sorted, keeper] : sorted;
    }) as [LivePlayer[], LivePlayer[]];
    this.shootout = { order, taken: [0, 0], scored: [0, 0], turn: 0 };
  }

  /** One penalty. The shoot-out is decided like the real thing: best of five, then sudden death. */
  private penaltyKick(): void {
    const so = this.shootout!;
    const side = so.turn;
    const s = this.sides[side];
    const o = this.sides[1 - side];
    const takers = so.order[side];
    const taker = takers[so.taken[side] % Math.max(1, takers.length)];
    const keeper = o.xi[0];
    const gk = keeper ? keeper.gk : 30;
    const skill = taker ? setPieceSkill(taker, 'penalty') : 50;
    const p = Math.min(KNOCKOUT.penClamp[1], Math.max(KNOCKOUT.penClamp[0], KNOCKOUT.penBase + KNOCKOUT.penSkill * (skill - gk)));
    const scored = this.rng.next() < p;
    so.taken[side]++;
    if (scored) so.scored[side]++;
    this.push(scored ? 'penscore' : 'penmiss', s.idx, taker?.id, keeper?.id);
    const ev = this.events[this.events.length - 1];
    if (this.commentary) ev.text += ` (${so.scored[0]}-${so.scored[1]})`;
    so.turn = (1 - side) as 0 | 1;
    // decided?
    const [t0, t1] = so.taken;
    const [s0, s1] = so.scored;
    if (t0 <= 5 && t1 <= 5) {
      const left0 = 5 - t0;
      const left1 = 5 - t1;
      if (s0 > s1 + left1 || s1 > s0 + left0) this.finish();
      else if (t0 === 5 && t1 === 5 && s0 !== s1) this.finish();
    } else if (t0 === t1 && s0 !== s1) {
      this.finish();
    }
  }

  /** Run until half-time or full-time, whichever comes first. */
  runToBreak(): void {
    if (this.isBreak) this.step();
    while (!this.isBreak && this.phase !== 'ft') this.step();
  }

  runToEnd(): void {
    while (this.phase !== 'ft') this.step();
  }

  stats(): MatchStats {
    const [h, a] = this.sides;
    const pt = h.poss + a.poss || 1;
    const ph = Math.round((100 * h.poss) / pt);
    return {
      possession: [ph, 100 - ph],
      shots: [h.shots, a.shots],
      onTarget: [h.onTarget, a.onTarget],
      xg: [Math.round(h.xg * 100) / 100, Math.round(a.xg * 100) / 100],
      corners: [h.corners, a.corners],
      yellows: [h.yellows, a.yellows],
      reds: [h.reds, a.reds],
    };
  }

  // ------------------------------------------------------------------ simulation
  private simMinute(): void {
    this.elapsed++;
    const t = this.elapsed;
    const [H, A] = this.sides;

    // fatigue
    for (const s of this.sides) {
      const mult = s.effFor.fatigue;
      for (let i = 0; i < s.xi.length; i++) {
        const p = s.xi[i];
        if (!p) continue;
        let d = FITNESS.drainPerMinute * mult * (1 - FITNESS.phyDrainSlope * (p.phy - 70));
        if (s.roles[i] === 'GK') d *= FITNESS.keeperDrainFactor;
        p.fitness = Math.max(FITNESS.minFitness, p.fitness - d);
        p.roleSum += effectiveRating(p, s.roles[i]);
        p.roleTicks++;
      }
    }
    if (this.linesDirty || t % 5 === 0) this.refreshLines();

    // possession
    let pHome = MATCH.possessionBase + MATCH.possessionK * sat(H.lines.MID - A.lines.MID)
      + (H.effFor.possession - A.effFor.possession)
      + MATCH.redCardPossession * (H.missing - A.missing);
    if (!this.neutral) pHome += MATCH.homePossessionBonus;
    pHome = Math.min(MATCH.possessionClamp[1], Math.max(MATCH.possessionClamp[0], pHome));
    const s = this.rng.next() < pHome ? H : A;
    const o = s === H ? A : H;
    s.poss++;

    // chance for the side in possession
    let p = MATCH.chancePerMinute * Math.exp(MATCH.chanceK * sat(s.lines.ATT - o.lines.DEF))
      * s.effFor.chanceFor * o.effFor.chanceAgainst
      * Math.pow(MATCH.redCardChanceFor, s.missing) * Math.pow(MATCH.redCardChanceAgainst, o.missing)
      * Math.exp((s.input.form ?? 0) - (o.input.form ?? 0));   // hidden season form (AI clubs)
    if (!this.neutral && s === H) p *= MATCH.homeChanceMult;
    if (s.goals > o.goals) p *= MATCH.leadingChanceFor;
    else if (s.goals < o.goals) p *= MATCH.trailingChanceFor;
    else if (this.minute >= MATCH.levelLateFromMinute && (this.phase === 'second')) p *= this.levelLateMult;
    p = Math.min(MATCH.chanceProbMax, p);
    let shotThisMinute = false;
    if (this.rng.next() < p) {
      this.shot(s, o, false);
      shotThisMinute = true;
    }

    // pressing turnover: the side without the ball wins it high
    const tp = MATCH.turnoverPerMinute[o.tactics.pressing] * Math.exp(0.03 * (o.lines.MID - s.lines.MID));
    if (this.rng.next() < tp) {
      this.shot(o, s, true);
      shotThisMinute = true;
    }

    // discipline
    for (const side of this.sides) this.discipline(side);

    // injuries
    for (const side of this.sides) {
      if (this.rng.next() < INJURIES.perTeamPerMatch / 93) this.injure(side);
    }

    // AI substitutions and tactics
    for (const side of this.sides) if (side.input.ai) this.aiManage(side);

    // filler commentary
    if (this.commentary && !shotThisMinute && t - this.lastFiller >= 4 && this.crng.next() < 0.35) {
      const mids = s.xi.filter((x, i) => x && ['CM', 'DM', 'AM', 'LM', 'RM'].includes(s.roles[i])) as LivePlayer[];
      const who = mids.length ? this.crng.pick(mids) : s.xi.find((x) => x) ?? null;
      this.push('possession', s.idx, who?.id);
      this.lastFiller = t;
    }
  }

  /** A weighted pick from the XI. capShare > 0: any player's weight above that share of the team's
   *  total is multiplied by `damping` (one star cannot take nearly every shot). */
  private pickWeighted(side: Side, weightFn: (p: LivePlayer, role: Role) => number, exclude?: number,
    capShare = 0, damping = 1): LivePlayer | null {
    const ws: number[] = [];
    const ps: LivePlayer[] = [];
    let total = 0;
    for (let i = 0; i < side.xi.length; i++) {
      const p = side.xi[i];
      if (!p || p.id === exclude) continue;
      ps.push(p);
      const w = weightFn(p, side.roles[i]);
      ws.push(w);
      total += w;
    }
    if (!ps.length) return null;
    if (capShare > 0 && damping < 1) {
      const cap = capShare * total;
      for (let i = 0; i < ws.length; i++) if (ws[i] > cap) ws[i] = cap + (ws[i] - cap) * damping;
    }
    return ps[this.rng.weighted(ws)];
  }

  private roleOf(side: Side, p: LivePlayer): Role {
    const i = side.xi.indexOf(p);
    return i >= 0 ? side.roles[i] : 'CM';
  }

  /** A penalty or a direct free kick, taken by the chosen taker (or the best one on the pitch). */
  private setPiece(s: Side, o: Side, kind: 'penalty' | 'freeKick'): void {
    const onPitch = s.xi.filter((p): p is LivePlayer => !!p);
    const taker = resolveTaker(onPitch, kind === 'penalty' ? s.input.setPieces?.penalty : s.input.setPieces?.freeKick, kind);
    if (!taker) return;
    const keeper = o.xi[0];
    const gk = keeper ? keeper.gk + positionPenalty('GK', keeper.sub) - fitnessPenalty(keeper.fitness) : 30;
    const skill = setPieceSkill(taker, kind) - fitnessPenalty(taker.fitness);
    const sp = SET_PIECES;
    const xg = kind === 'penalty'
      ? Math.min(sp.penClamp[1], Math.max(sp.penClamp[0], sp.penBase + sp.penSkill * (skill - gk)))
      : Math.min(MATCH.xgMax, sp.fkXg * Math.exp(sp.fkSkillK * (skill - gk)));
    const label = kind === 'penalty'
      ? `Penalty to ${s.input.shortName}! ${taker.name} steps up.`
      : `Free kick to ${s.input.shortName} in shooting range. ${taker.name} stands over it.`;
    s.shots++;
    s.xg += xg;
    if (this.phase === 'second') this.secondHalfEvents += 0.25;
    if (this.rng.next() < xg) {
      s.goals++;
      s.onTarget++;
      taker.goals++;
      taker.shotsOn++;
      for (const p of o.xi) if (p) p.conceded++;
      this.goalLog.push({ pid: taker.id, assist: null, minute: this.minute, side: s.idx });
      if (this.phase === 'second') this.secondHalfEvents++;
      this.push('goal', s.idx, taker.id, undefined, { xg });
    } else if (this.rng.next() < (kind === 'penalty' ? 0.7 : 0.45)) {
      s.onTarget++;
      taker.shotsOn++;
      if (keeper) keeper.saves++;
      this.push('save', s.idx, taker.id, keeper?.id, { xg });
    } else {
      if (kind === 'penalty') taker.bigMisses++;
      this.push(kind === 'penalty' ? 'bigmiss' : 'miss', s.idx, taker.id, undefined, { xg });
    }
    if (this.commentary) {
      const ev = this.events[this.events.length - 1];
      ev.text = `${label} ${ev.text}`;
    }
  }

  private shot(s: Side, o: Side, turnover: boolean): void {
    const kindRoll = this.rng.next();
    if (kindRoll < SET_PIECES.penaltyShare) return this.setPiece(s, o, 'penalty');
    if (kindRoll < SET_PIECES.penaltyShare + SET_PIECES.freeKickShare) return this.setPiece(s, o, 'freeKick');
    const wide = s.effFor.wideWeight;
    const central = s.effFor.centralWeight;
    const shooter = this.pickWeighted(s, (p, role) => {
      let w = SHOOTER_WEIGHTS[role];
      if (WIDE_ROLES.includes(role)) w *= wide;
      else if (CENTRAL_ATTACK_ROLES.includes(role)) w *= central;
      return w * Math.pow(Math.max(20, p.att) / 70, SHOOTER_ATT_POWER);
    }, undefined, MATCH.shooterShareCap, MATCH.shooterShareDamping);
    if (!shooter) return;
    const role = this.roleOf(s, shooter);
    const keeper = o.xi[0];
    const gk = keeper ? keeper.gk + positionPenalty('GK', keeper.sub) - fitnessPenalty(keeper.fitness) : 30;
    const att = shooter.att + positionPenalty(role, shooter.sub) - fitnessPenalty(shooter.fitness);

    if (turnover && this.commentary) this.push('turnover', s.idx, shooter.id);

    let xg: number;
    const bigP = o.effFor.highLineBigChance * Math.max(0, 1 + (s.attPhy - HIGH_LINE_PHY_PIVOT) / 10);
    if (this.rng.next() < bigP) {
      xg = this.rng.range(MATCH.bigChanceXg[0], MATCH.bigChanceXg[1]);
    } else {
      const u = Math.max(1e-9, this.rng.next());
      xg = MATCH.xgMean * Math.exp(MATCH.xgSkillK * (att - gk)) * -Math.log(u)
        * s.effFor.xgFor * o.effFor.xgAgainst * (turnover ? MATCH.turnoverXgBonus : 1);
    }
    xg = Math.min(MATCH.xgMax, Math.max(MATCH.xgMin, xg * this.xgScale * OPEN_PLAY_XG_COMP));
    s.shots++;
    s.xg += xg;
    if (this.phase === 'second') this.secondHalfEvents += 0.25;
    if (this.rng.next() < MATCH.cornersPerShot) s.corners++;

    if (this.rng.next() < xg) {
      // goal
      s.goals++;
      s.onTarget++;
      shooter.goals++;
      shooter.shotsOn++;
      let assister: LivePlayer | null = null;
      if (this.rng.next() < MATCH.assistedShare) {
        // a share of assisted goals come from corners: the corner taker gets the assist
        if (this.rng.next() < SET_PIECES.cornerAssistShare) {
          const onPitch = s.xi.filter((p): p is LivePlayer => !!p && p.id !== shooter.id);
          assister = resolveTaker(onPitch, s.input.setPieces?.corner, 'corner');
          if (assister) s.corners++;
        }
        if (!assister) assister = this.pickWeighted(
          s,
          (p, r) => ASSIST_WEIGHTS[r] * Math.pow(Math.max(20, p.pas) / 70, ASSIST_PAS_POWER),
          shooter.id,
        );
        if (assister) assister.assists++;
      }
      for (const p of o.xi) if (p) p.conceded++;
      this.goalLog.push({ pid: shooter.id, assist: assister?.id ?? null, minute: this.minute, side: s.idx });
      if (this.phase === 'second') this.secondHalfEvents++;
      this.push('goal', s.idx, shooter.id, assister?.id, { xg });
      return;
    }
    const r = this.rng.next();
    if (r < MATCH.woodworkGivenMiss) {
      this.push('woodwork', s.idx, shooter.id, undefined, { xg });
    } else if (r < MATCH.woodworkGivenMiss + MATCH.onTargetGivenMiss) {
      s.onTarget++;
      shooter.shotsOn++;
      if (keeper) keeper.saves++;
      this.push('save', s.idx, shooter.id, keeper?.id, { xg });
    } else if (xg >= 0.3) {
      shooter.bigMisses++;
      this.push('bigmiss', s.idx, shooter.id, undefined, { xg });
    } else {
      this.push('miss', s.idx, shooter.id, undefined, { xg });
    }
  }

  private discipline(s: Side): void {
    const o = this.sides[1 - s.idx];
    let yp = (DISCIPLINE.yellowsPerMatch / 2 / 93) * s.effFor.cards;
    if (s.goals < o.goals) yp *= DISCIPLINE.trailingCardMult;
    if (this.rng.next() < yp) {
      const p = this.pickWeighted(s, (pl, role) => CARD_ROLE_WEIGHTS[role] * (pl.yellow ? DISCIPLINE.bookedCaution : 1));
      if (p) {
        if (p.yellow) {
          s.yellows++;
          this.sendOff(s, p, 'secondyellow');
        } else {
          p.yellow = true;
          s.yellows++;
          if (this.phase === 'second') this.secondHalfEvents += 0.5;
          this.push('yellow', s.idx, p.id);
        }
      }
    }
    if (this.rng.next() < DISCIPLINE.straightRedPerMatch / 2 / 93) {
      const p = this.pickWeighted(s, (_, role) => CARD_ROLE_WEIGHTS[role]);
      if (p) this.sendOff(s, p, 'red');
    }
  }

  private sendOff(s: Side, p: LivePlayer, type: 'red' | 'secondyellow'): void {
    p.red = true;
    s.reds++;
    const slot = s.xi.indexOf(p);
    p.offAt = this.elapsed;
    s.xi[slot] = null;
    s.missing++;
    this.linesDirty = true;
    if (this.phase === 'second') this.secondHalfEvents++;
    this.push(type, s.idx, p.id);
    // a keeper sent off: AI brings on the backup keeper for an outfielder if possible
    if (slot === 0 && s.subsUsed < this.maxSubs()) {
      const gkIdx = s.bench.findIndex((b) => b.sub === 'Goalkeeper');
      if (gkIdx >= 0) {
        // take off the weakest outfielder and put the keeper in goal
        let worst = -1, worstV = 999;
        s.xi.forEach((x, i) => {
          if (x && i !== 0) {
            const v = effectiveRating(x, s.roles[i]);
            if (v < worstV) { worstV = v; worst = i; }
          }
        });
        if (worst > 0) {
          const out = s.xi[worst]!;
          const keeper = s.bench[gkIdx];
          out.offAt = this.elapsed;
          keeper.onAt = this.elapsed;
          s.xi[0] = keeper;
          s.xi[worst] = null;
          s.bench.splice(gkIdx, 1);
          s.appeared.push(keeper);
          s.subsUsed++;
          this.push('sub', s.idx, out.id, keeper.id, { p: out.name, a: keeper.name });
        }
      }
    }
  }

  private injure(s: Side): void {
    const p = this.pickWeighted(s, (pl) =>
      pl.fitness < FITNESS.penaltyThreshold ? INJURIES.lowFitnessRisk : 1);
    if (!p) return;
    const weeks = 1 + this.rng.weighted(INJURIES.weeksWeights);
    const injury = this.rng.pick(INJURIES.types);
    p.injured = true;
    this.injuries.push({ pid: p.id, side: s.idx, weeks, injury });
    this.push('injury', s.idx, p.id, undefined, { weeks, injury });
    const slot = s.xi.indexOf(p);
    p.offAt = this.elapsed;
    s.xi[slot] = null;
    s.missing++;
    this.linesDirty = true;
    if (this.phase === 'second') this.secondHalfEvents++;
    // replace immediately with the best bench option for that slot (both AI and user)
    if (s.subsUsed < this.maxSubs() && s.bench.length > 0) {
      const role = s.roles[slot];
      let best = -1, bestV = -999;
      s.bench.forEach((b, i) => {
        const v = effectiveRating(b, role);
        if (v > bestV) { bestV = v; best = i; }
      });
      const inc = s.bench[best];
      this.push('sub', s.idx, p.id, inc.id, { p: p.name, a: inc.name });
      this.fillEmptySlot(s.idx, slot);
    }
  }

  private aiManage(s: Side): void {
    const o = this.sides[1 - s.idx];
    const diff = s.goals - o.goals;
    // tactical changes
    if (diff < 0 && this.minute >= AI.chaseFromMinute && s.tactics.mentality !== 'attacking') {
      this.setTactics(s.idx, { ...s.tactics, mentality: 'attacking', tempo: 'fast' });
    } else if (diff === 1 && this.minute >= AI.protectFromMinute && s.tactics.mentality !== 'defensive') {
      this.setTactics(s.idx, { ...s.tactics, mentality: 'defensive', line: 'deep' });
    }
    // planned substitutions
    while (s.aiSubTimes.length && s.aiSubTimes[0] <= this.minute && (this.phase === 'second' || this.phase === 'et')) {
      s.aiSubTimes.shift();
      if (s.subsUsed >= this.maxSubs() || s.bench.length === 0) continue;
      // candidate to come off: most tired outfielder (or weakest if losing)
      let outSlot = -1, outScore = 999;
      s.xi.forEach((p, i) => {
        if (!p || i === 0) return;
        const score = p.fitness + (diff < 0 && ['CB', 'DM'].includes(s.roles[i]) ? -8 : 0) + p.goals * 15;
        if (score < outScore) { outScore = score; outSlot = i; }
      });
      if (outSlot < 0) continue;
      const out = s.xi[outSlot]!;
      const role = s.roles[outSlot];
      let best = -1, bestV = -999;
      s.bench.forEach((b, i) => {
        if (b.sub === 'Goalkeeper') return;
        const v = effectiveRating(b, role);
        if (v > bestV) { bestV = v; best = i; }
      });
      if (best < 0) continue;
      const cur = effectiveRating(out, role);
      if (out.fitness < AI.tiredFitness || bestV >= cur - 3) {
        this.makeSub(s.idx, out.id, s.bench[best].id);
      }
    }
  }

  // ------------------------------------------------------------------ events & text
  nameOf(pid?: number): string | undefined {
    if (pid === undefined) return undefined;
    for (const s of this.sides) {
      for (const p of s.appeared) if (p.id === pid) return p.name;
      for (const p of s.bench) if (p.id === pid) return p.name;
    }
    return undefined;
  }

  private push(
    type: MatchEventType, side: 0 | 1 | -1, pid?: number, pid2?: number,
    extra: Partial<CommentaryCtx> & { xg?: number; weeks?: number; injury?: string } = {},
  ): void {
    const ev: MatchEvent = {
      minute: this.minute, extra: this.extra, type, side, pid, pid2,
      xg: extra.xg, weeks: extra.weeks, injury: extra.injury, text: '',
    };
    if (this.commentary) {
      const [H, A] = this.sides;
      const team = side === -1 ? H.input.shortName : this.sides[side].input.shortName;
      const opp = side === -1 ? A.input.shortName : this.sides[1 - side].input.shortName;
      const oppKeeper = side === -1 ? undefined : this.sides[1 - side].xi[0]?.name;
      ev.text = commentaryLine(type, {
        team, opp, home: H.input.shortName, away: A.input.shortName,
        p: extra.p ?? this.nameOf(pid), a: extra.a ?? this.nameOf(pid2), gk: oppKeeper,
        score: `${H.input.shortName} ${H.goals}-${A.goals} ${A.input.shortName}`,
        injury: extra.injury,
        agg: this.aggregate ? ` (aggregate ${this.aggregate[0]}-${this.aggregate[1]})` : '',
      }, this.crng);
    }
    this.events.push(ev);
  }

  // ------------------------------------------------------------------ result
  result(): MatchResult {
    const [H, A] = this.sides;
    const lines: PlayerMatchLine[] = [];
    const rr = mulberry32(hashSeed(this.rng.state(), 'ratings'));
    for (const s of this.sides) {
      const o = this.sides[1 - s.idx];
      const won = s.goals > o.goals;
      const lost = s.goals < o.goals;
      for (const p of s.appeared) {
        const off = p.offAt ?? this.elapsed;
        const minutes = Math.max(1, off - p.onAt);
        const avgEff = p.roleTicks ? p.roleSum / p.roleTicks : p.ovr;
        const isGk = p.sub === 'Goalkeeper';
        const isDef = ['Centre-Back', 'Left-Back', 'Right-Back'].includes(p.sub);
        const isMid = ['Defensive Midfield', 'Central Midfield'].includes(p.sub);
        let r = RATINGS.base + RATINGS.qualitySlope * (avgEff - 75)
          + RATINGS.goal * p.goals + RATINGS.assist * p.assists
          + RATINGS.shotOnTarget * p.shotsOn + RATINGS.bigChanceMissed * p.bigMisses
          + RATINGS.keeperSave * p.saves
          + (won ? RATINGS.win : lost ? RATINGS.loss : 0)
          + (p.yellow && !p.red ? RATINGS.yellow : 0) + (p.red ? RATINGS.red : 0)
          + rr.normal(0, RATINGS.noiseSd);
        if (isGk || isDef) {
          r += RATINGS.concededPerGoalDefence * p.conceded;
          if (p.conceded === 0 && minutes >= 60) r += RATINGS.cleanSheetDefence;
        } else if (isMid) {
          r += RATINGS.concededPerGoalMidfield * p.conceded;
        }
        if (minutes < RATINGS.minMinutesForFullRating) {
          r = 6 + (r - 6) * (minutes / RATINGS.minMinutesForFullRating);
        }
        r = Math.min(RATINGS.max, Math.max(RATINGS.min, r));
        lines.push({
          pid: p.id, side: s.idx, minutes, started: p.started,
          rating: Math.round(r * 10) / 10, goals: p.goals, assists: p.assists,
          yellow: p.yellow, red: p.red,
          fitnessEnd: Math.round(p.fitness * 10) / 10,
          fitnessDrain: Math.round((p.startFitness - p.fitness) * 10) / 10,
        });
      }
    }
    return {
      homeGoals: H.goals,
      awayGoals: A.goals,
      events: this.events,
      stats: this.stats(),
      players: lines,
      injuries: this.injuries,
      goals: this.goalLog,
      aet: this.aet,
      pens: this.shootout ? [...this.shootout.scored] as [number, number] : null,
    };
  }
}

/** Run a whole match in one go. */
export function simulateMatch(home: TeamInput, away: TeamInput, seed: number, options: MatchOptions = {}): MatchResult {
  const sim = new MatchSim(home, away, seed, options);
  sim.runToEnd();
  return sim.result();
}
