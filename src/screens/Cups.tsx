// Domestic cups (/cups): the draw and results round by round, the bracket from the quarter-finals,
// your ties and past winners. FA Cup and League Cup (config CUPS).
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { CompTag } from '../components/CompTag';
import { Layout } from '../components/Layout';
import { ClubLink } from '../components/Links';
import { Badge } from '../components/Media';
import { CLUB_WORLD_CUP, CUPS } from '../engine/config';
import { mainLeague } from '../engine/season';
import { DOM_CUPS, KNOCKOUT_CUPS, SUPER_CUPS, cupCfg, cupDescription, cupEntryNote, cupPlayerName, cupSlotDate, cupSlots, cupStageReached, cupState, cupTieScore } from '../engine/cups';
import { LEAGUE_INFO } from '../engine/leagues';
import type { CupFixture, CupTie, DomCupId, DomCupState, GameState } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { money, seasonLabel, shortDate } from '../ui/format';

type Tab = 'rounds' | 'bracket' | 'mine' | 'history';

function Club({ game, id, bold = false }: { game: GameState; id: number; bold?: boolean }) {
  const c = game.clubs[id];
  if (!c) return <span>?</span>;
  return (
    <span className={`club-cell ${bold ? 'strong' : ''}`}>
      <Badge src={c.badge} name={c.shortName} clubId={id} size={18} />
      {c.minnow ? <span>{c.shortName}</span> : <ClubLink game={game} id={id} />}
      {c.minnow && <span className="muted tiny" title="Generated lower-league club (rating)">({c.reputation.toFixed(0)})</span>}
      {!c.minnow && c.league !== 'GB1' && <span className="muted tiny">{LEAGUE_INFO[c.league]?.short ?? ''}</span>}
    </span>
  );
}

function TieRow({ game, cup, tie }: { game: GameState; cup: DomCupState; tie: CupTie }) {
  const s = cupTieScore(cup, tie);
  const legs = cup.fixtures.filter((f) => f.tieId === tie.id).sort((a, b) => a.leg - b.leg);
  const mine = tie.high === game.userClubId || tie.low === game.userClubId;
  const single = legs.length === 1;
  const first = legs[0];
  const left = single ? first.home : tie.low;
  const right = single ? first.away : tie.high;
  const gl = single ? first.hg : s.low;
  const gr = single ? first.ag : s.high;
  const pens = s.pens ? (single ? first.pens : [s.pens[1], s.pens[0]]) : null;
  const goals = legs.flatMap((f) => f.goals.map((g) => ({ ...g, f })));
  return (
    <div className={`cup-tie ${mine ? 'me' : ''}`}>
      <div className="cup-tie-line">
        <span className={`cup-side right ${tie.winner === left ? 'won' : tie.winner ? 'lost' : ''}`}><Club game={game} id={left} bold={tie.winner === left} /></span>
        <span className="rr-score">
          {s.played ? <>{gl} - {gr}</> : <span className="muted tiny">{shortDate(first.date).split(' ').slice(1, 3).join(' ')}</span>}
          {pens ? <span className="tiny"> ({pens[0]}-{pens[1]}p)</span> : null}
          {s.played && legs.some((f) => f.aet) && !pens ? <span className="tiny"> aet</span> : null}
        </span>
        <span className={`cup-side ${tie.winner === right ? 'won' : tie.winner ? 'lost' : ''}`}><Club game={game} id={right} bold={tie.winner === right} /></span>
      </div>
      {!single && <div className="muted tiny center">{legs.map((f) => (f.played ? `${game.clubs[f.home]?.shortName} ${f.hg}-${f.ag}${f.aet ? ' aet' : ''}` : `Leg ${f.leg}: ${shortDate(f.date).split(' ').slice(1, 3).join(' ')}`)).join(' · ')}</div>}
      {mine && goals.length > 0 && (
        <div className="muted tiny center">{goals.map((g) => `${cupPlayerName(game, g.pid, g.clubId).split(' ').slice(-1)[0]} ${g.minute}'`).join(', ')}</div>
      )}
    </div>
  );
}

/** A tie in the bracket: two rows, like the European bracket. */
function BracketTie({ game, cup, tie }: { game: GameState; cup: DomCupState; tie: CupTie }) {
  const s = cupTieScore(cup, tie);
  const legs = cup.fixtures.filter((f) => f.tieId === tie.id).sort((a, b) => a.leg - b.leg);
  const mine = tie.high === game.userClubId || tie.low === game.userClubId;
  const row = (id: number, goals: number, pens: number | null) => (
    <div className={`tie-row ${tie.winner === id ? 'won' : tie.winner ? 'lost' : ''}`}>
      <Club game={game} id={id} bold={tie.winner === id} />
      <span className="tie-score">{s.played ? goals : '–'}{pens !== null ? <span className="tiny"> ({pens}p)</span> : null}</span>
    </div>
  );
  return (
    <div className={`tie ${mine ? 'me' : ''}`}>
      {row(tie.high, s.high, s.pens ? s.pens[0] : null)}
      {row(tie.low, s.low, s.pens ? s.pens[1] : null)}
      <div className="muted tiny tie-legs">
        {legs.map((f) => (f.played
          ? `${game.clubs[f.home].shortName.slice(0, 12)} ${f.hg}-${f.ag}${f.aet ? ' aet' : ''}`
          : `${f.leg ? `Leg ${f.leg}` : f.neutral ? 'Neutral' : 'Home'}: ${shortDate(f.date).split(' ').slice(1, 3).join(' ')}`)).join(' · ')}
      </div>
    </div>
  );
}

export function Cups() {
  const game = useGame();
  useStore((s) => s.rev);
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>('rounds');
  const [roundPick, setRoundPick] = useState<string | null>(null);
  if (!game) return <Navigate to="/" replace />;
  const asked = params.get('cup') as DomCupId | null;
  // default: the first cup of the user's country
  const home = DOM_CUPS.find((c) => CUPS[c].league === mainLeague(game)) ?? 'fac';
  const comp: DomCupId = asked && DOM_CUPS.includes(asked) ? asked : home;
  const cfg = cupCfg(comp);
  const cup = cupState(game, comp);
  const history = [...(game.cupHistory?.[comp] ?? [])].reverse();

  const pick = (list: DomCupId[]) => list.map((c) => (
    <button key={c} className={c === comp ? 'on' : ''} onClick={() => { setParams({ cup: c }); setRoundPick(null); }}>
      <CompTag comp={c} /> {CUPS[c].name}
    </button>
  ));
  const picker = (
    <>
      <div className="segmented wrap league-picker">{pick(KNOCKOUT_CUPS)}</div>
      <div className="segmented wrap league-picker">{pick(SUPER_CUPS)}</div>
    </>
  );

  if (!cup) {
    return (
      <Layout>
        <div className="page wide">
          {picker}
          <section className="panel">
            <h2>{cfg.name}</h2>
            <p className="muted">{comp === 'cwc'
              ? `No Club World Cup this season. It is played every four years in June, the first after the ${seasonLabel(CLUB_WORLD_CUP.firstSeason)} season.`
              : cfg.kind ? `No ${cfg.name} this season: it starts next season for saves older than the super cups.`
                : `No ${cfg.name} this season: this save is older than the domestic cups. The first one starts next season.`}</p>
            <p className="muted small">{cupDescription(comp)}</p>
          </section>
        </div>
      </Layout>
    );
  }

  const drawn = cfg.rounds.filter((r) => cup.ties.some((t) => t.round === r.id));
  const current = [...drawn].reverse().find((r) => cup.ties.some((t) => t.round === r.id && t.winner === null)) ?? drawn[drawn.length - 1];
  const round = cfg.rounds.find((r) => r.id === roundPick) ?? current;
  const userStage = cupStageReached(cup, game.userClubId);
  const slots = cupSlots(comp);
  const mineFx: CupFixture[] = cup.fixtures.filter((f) => f.home === game.userClubId || f.away === game.userClubId).sort((a, b) => a.date.localeCompare(b.date));
  const brRounds = cfg.rounds.filter((r) => ['qf', 'sf', 'final'].includes(r.id));

  return (
    <Layout>
      <div className="page wide">
        {picker}
        <section className={`panel europe-head comp-${comp}`}>
          <div>
            <h2><CompTag comp={comp} /> {cfg.name} {seasonLabel(cup.season)}</h2>
            <div className="muted">
              {cup.winner ? <>Winners: <b>{game.clubs[cup.winner].name}</b> (beat {game.clubs[cup.runnerUp!]?.shortName} in the final)</> : <>Now: {current?.label}</>}
            </div>
            <div className="muted small">{cupDescription(comp)}</div>
          </div>
          <div className="money-boxes">
            <div><div className="muted tiny">Your status</div><div className="strong">{userStage ?? cupEntryNote(game, cup, game.userClubId) ?? 'Not in it'}</div></div>
            <div><div className="muted tiny">Prize money</div><div className="big">{money(cup.earnings[game.userClubId] ?? 0)}</div></div>
          </div>
        </section>

        <div className="tabs">
          {([['rounds', 'Draw & results'], ['bracket', 'Bracket'], ['mine', 'Your ties'], ['history', 'Past winners']] as [Tab, string][])
            .map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>

        {tab === 'rounds' && round && (
          <section className="panel">
            <div className="panel-head">
              <h3>{round.label} · {round.dates.map((_, i) => shortDate(cupSlotDate(comp, cup.season, slots.findIndex((s) => s.round.id === round.id) + i))).join(' / ')}</h3>
              <div className="segmented wrap">
                {cfg.rounds.map((r) => (
                  <button key={r.id} disabled={!drawn.includes(r)} className={r.id === round.id ? 'on' : ''} onClick={() => setRoundPick(r.id)}>{r.label.replace(' round', '').replace('-finals', 'F').replace('Quarter', 'Q').replace('Semi', 'S')}</button>
                ))}
              </div>
            </div>
            <div className="cup-ties">
              {cup.ties.filter((t) => t.round === round.id).sort((a, b) => Number(b.high === game.userClubId || b.low === game.userClubId) - Number(a.high === game.userClubId || a.low === game.userClubId) || a.order - b.order)
                .map((t) => <TieRow key={t.id} game={game} cup={cup} tie={t} />)}
            </div>
            <p className="muted tiny">Prize money for winning a tie in this round: {money(round.prize || cfg.winnerPrize)}{round.id === 'final' ? ` (runners-up ${money(cfg.runnerUpPrize)})` : ''}.{round.rotate ? ' Bigger clubs rest players in this round against weaker opponents.' : ''}</p>
          </section>
        )}

        {tab === 'bracket' && (
          <section className="panel">
            {!cup.ties.some((t) => brRounds.some((r) => r.id === t.round)) && <p className="muted">The bracket starts with the {brRounds[0]?.label.toLowerCase()} draw.</p>}
            <div className="bracket">
              {brRounds.map((r) => (
                <div key={r.id} className="bracket-col">
                  <div className="group-label">{r.label}</div>
                  {!cup.ties.some((t) => t.round === r.id) && <div className="muted tiny">To be drawn</div>}
                  {cup.ties.filter((t) => t.round === r.id).sort((a, b) => a.order - b.order).map((t) => <BracketTie key={t.id} game={game} cup={cup} tie={t} />)}
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'mine' && (
          <section className="panel">
            <h3>Your {cfg.name}</h3>
            {mineFx.length === 0 && <p className="muted">{userStage ? 'Your first tie has not been drawn yet.' : cupEntryNote(game, cup, game.userClubId) ?? 'Your club is not in this cup.'}</p>}
            <div className="cup-ties">
              {[...new Set(mineFx.map((f) => f.tieId))].map((id) => cup.ties.find((t) => t.id === id)).filter((t): t is CupTie => !!t)
                .map((t) => (
                  <div key={t.id}>
                    <div className="muted tiny">{cfg.rounds.find((r) => r.id === t.round)?.label}</div>
                    <TieRow game={game} cup={cup} tie={t} />
                  </div>
                ))}
            </div>
          </section>
        )}

        {tab === 'history' && (
          <section className="panel">
            <h3>Past winners in this save</h3>
            {history.length === 0 && <p className="muted">No {cfg.name} finished in this save yet.</p>}
            <div className="leaders">
              {history.map((h) => (
                <div key={h.season} className="leader">
                  <span className="muted small">{seasonLabel(h.season)}</span>
                  <Club game={game} id={h.winner} bold />
                  <span className="muted small grow">beat {game.clubs[h.runnerUp]?.shortName}</span>
                  {h.userStage && <span className="small">You: {h.userStage}</span>}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </Layout>
  );
}
