// Your club's books: this season's income and costs so far, the board's expectation and a
// projection, the wage bill, and every finished season.
import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { chooseSponsor, stadiumInfo, startStadiumWork } from '../engine/business';
import { Layout } from '../components/Layout';
import { FINANCE } from '../engine/config';
import { userWageBudget, wageBill } from '../engine/contracts';
import { eur, seasonBooks } from '../engine/finances';
import type { GameState } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { money, seasonLabel, weekly } from '../ui/format';

export function Finances() {
  const game = useGame();
  if (!game) return <Navigate to="/" replace />;
  const b = seasonBooks(game);
  const l = b.ledger;
  const club = game.clubs[game.userClubId];
  const bill = wageBill(game, game.userClubId);
  const budget = userWageBudget(game);
  const diff = b.projectedOperating - b.expected;
  const row = (label: string, x: number, note?: string, cls?: string) => (
    <tr><td className="left">{label}{note ? <div className="muted tiny">{note}</div> : null}</td><td className={cls}>{money(x)}</td></tr>
  );
  const history = [...(game.financeHistory ?? [])].reverse();
  return (
    <Layout>
      <div className="page">
        <div className="page-head">
          <h2>Finances</h2>
          <div className="muted">{club.name} · {seasonLabel(game.season)} · {b.weeks} of {b.totalWeeks} weeks booked{(game.finance.fromRound ?? 0) > 0 ? ' (the books started mid-season)' : ''}</div>
        </div>

        <div className="europe-grid">
          <section className="panel">
            <h3>This season so far</h3>
            <table className="table fin-table">
              <tbody>
                <tr className="fin-head"><td className="left" colSpan={2}>Income</td></tr>
                {row('TV', l.tv, `Paid weekly; ${Math.round(FINANCE.tvMeritShare * 100)}% comes at the end as a merit payment for your final position`)}
                {row('Matchday', l.matchday, 'Every home game; cup and European nights earn more, a neutral final half a gate')}
                {row('Commercial', l.commercial, 'Kit, stadium and other deals, paid weekly')}
                {row('Shirt sponsor', l.sponsor ?? 0, game.sponsor?.season === game.season ? `${game.sponsor.name}, paid weekly${game.sponsor.kind === 'bonus' ? '; the bonus at the end' : ''}` : 'Choose this season\'s deal below')}
                <tr className="fin-head"><td className="left" colSpan={2}>Costs</td></tr>
                {row('Wages', -l.wages, `Paid weekly: ${weekly(bill)} now`, 'bad-text')}
                {row('Running costs', -l.running, 'Staff, facilities, travel', 'bad-text')}
                <tr className="strong"><td className="left">Operating result so far<div className="muted tiny">What the board judges</div></td><td className={b.operating >= 0 ? 'good-text' : 'bad-text'}>{money(b.operating)}</td></tr>
                <tr className="fin-head"><td className="left" colSpan={2}>Not judged by the board</td></tr>
                {row('Prize money', l.prize, 'Prize money isn\'t judged by the board. Cups and Europe as earned; the league prize at the end of the season')}
                {b.severance > 0 && row('Contracts paid off', -b.severance, undefined, 'bad-text')}
                <tr className="strong"><td className="left">Result so far, with prize money{b.severance > 0 ? ' and pay-offs' : ''}</td><td className={b.result >= 0 ? 'good-text' : 'bad-text'}>{money(b.result)}</td></tr>
                <tr className="fin-head"><td className="left" colSpan={2}>Transfers (the board's budget, not judged)</td></tr>
                {row('Sales', b.sales)}
                {row('Purchases', -b.purchases, undefined, 'bad-text')}
                {(game.finance.stadiumSpend ?? 0) > 0 && row('Stadium work', -(game.finance.stadiumSpend ?? 0), 'Paid from the transfer budget', 'bad-text')}
                {(game.finance.boardBoost ?? 0) > 0 && row('Board\'s emergency boost', game.finance.boardBoost ?? 0)}
              </tbody>
            </table>
          </section>

          <div className="hub-col">
            <section className="panel">
              <h3>What the board is looking at</h3>
              <p className="small">The <b>operating result</b>: income without prize money, minus wages and running costs.</p>
              <table className="table fin-table">
                <tbody>
                  {row('So far', b.operating)}
                  {row('Projected for the season', b.projectedOperating, 'The weeks to come at today\'s wage bill, the rest of the league home games, the merit payment at your target place')}
                  {row('The board expects', b.expected, `Your target place, and about ${Math.round(FINANCE.expectedWageUsage * 100)}% of the wage budget used`)}
                </tbody>
              </table>
              <p className={`small ${diff >= 0 ? 'good-text' : 'bad-text'}`}>
                {diff >= 0 ? `On course to beat it by ${eur(diff)}` : `On course to miss it by ${eur(-diff)}`}: about {eur(Math.abs(diff) * FINANCE.profitToBudget)} {diff >= 0 ? 'more' : 'less'} transfer budget next summer
                (half the difference, at most {Math.round(FINANCE.maxEffectShare * 100)}% of the club's revenue).
              </p>
              <p className="muted tiny">A loss bigger than {Math.round(FINANCE.bigLossShare * 100)}% of revenue, after prize money, worries the board. On Ruthless, {FINANCE.ruthlessLossSeasons} in a row gets you sacked.</p>
            </section>
            <SponsorPanel game={game} />
            <StadiumPanel game={game} />
            <section className="panel">
              <h3>Wages</h3>
              <div className="wage-bar"><div className={`wage-fill ${bill > budget ? 'over' : ''}`} style={{ width: `${Math.min(100, (bill / Math.max(1, budget)) * 100)}%` }} /></div>
              <div className="small">{weekly(bill)} of {weekly(budget)} a week{l.tv + l.matchday + l.commercial > 0 ? ` · wages are ${Math.round((l.wages / (l.tv + l.matchday + l.commercial + (l.sponsor ?? 0))) * 100)}% of income (without prize money) so far` : ''}</div>
              <p className="muted tiny">Move money between wages and the transfer budget on the Transfers page.</p>
            </section>
          </div>
        </div>

        <section className="panel">
          <h3>Past seasons</h3>
          {history.length === 0 ? <p className="muted small">The first season's books close when it ends.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th className="left">Season</th><th className="left">Club</th><th>Income</th><th>Wages</th><th>Running</th><th>Operating</th><th>Expected</th><th>Prize money</th><th>Net transfers</th><th>Budget effect</th></tr></thead>
                <tbody>
                  {history.map((f) => {
                    const inc = f.ledger.tv + f.ledger.matchday + f.ledger.commercial + (f.ledger.sponsor ?? 0);
                    return (
                      <tr key={f.season}>
                        <td className="left">{seasonLabel(f.season)}</td>
                        <td className="left">{game.clubs[f.clubId]?.shortName}</td>
                        <td>{money(inc)}</td>
                        <td className="bad-text">{money(-f.ledger.wages)}</td>
                        <td className="bad-text">{money(-f.ledger.running)}</td>
                        <td className={f.operating >= f.expected ? 'good-text' : 'bad-text'}>{money(f.operating)}</td>
                        <td>{money(f.expected)}</td>
                        <td>{money(f.ledger.prize)}</td>
                        <td>{money(f.sales - f.purchases)}</td>
                        <td className={f.budgetEffect >= 0 ? 'good-text' : 'bad-text'}>{money(f.budgetEffect)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted tiny">Pitchside's money is scaled to its wages (about 62% of income for a club using its whole wage budget), so totals are smaller than real clubs' accounts.</p>
        </section>
      </div>
    </Layout>
  );
}

/** The shirt sponsor: this summer's two offers, or the deal you signed. */
function SponsorPanel({ game }: { game: GameState }) {
  const mutate = useStore((st) => st.mutate);
  const save = useStore((st) => st.save);
  const deal = game.sponsor?.season === game.season ? game.sponsor : null;
  const offers = !deal ? game.sponsorOffers ?? [] : [];
  if (!deal && !offers.length) return null;
  const sign = (kind: 'safe' | 'bonus') => {
    mutate((g) => { chooseSponsor(g, kind); });
    void save();
  };
  return (
    <section className="panel">
      <h3>Shirt sponsor</h3>
      {deal ? (
        <p className="small">
          <b>{deal.name}</b>: {eur(deal.perSeason)} for {seasonLabel(deal.season)}, paid weekly
          {deal.kind === 'bonus' ? <>, plus {eur(deal.bonus)} if you finish {ordinalOf(deal.target)} or higher{deal.paidBonus === true ? ' (paid)' : deal.paidBonus === false ? ' (missed)' : ''}</> : ''}.
        </p>
      ) : (
        <>
          <p className="small">Two sponsors want your shirt this season. The board expects the safe deal's money; not choosing by the first week means the safe deal.</p>
          <table className="table fin-table">
            <tbody>
              {offers.map((o) => (
                <tr key={o.kind}>
                  <td className="left"><b>{o.name}</b><div className="muted tiny">{o.kind === 'safe'
                    ? `A flat ${eur(o.perSeason)} for the season`
                    : `${eur(o.perSeason)}, plus ${eur(o.bonus)} if you finish ${ordinalOf(game.expectedPos)} or higher (the board's target)`}</div></td>
                  <td><button className="btn tiny-btn" onClick={() => sign(o.kind)}>Sign</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

/** Stadium upgrades: three levels, paid from the transfer budget, one build at a time. */
function StadiumPanel({ game }: { game: GameState }) {
  const mutate = useStore((st) => st.mutate);
  const save = useStore((st) => st.save);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const info = stadiumInfo(game);
  const club = game.clubs[game.userClubId];
  const start = () => {
    let err: string | null = null;
    mutate((g) => { err = startStadiumWork(g); });
    setConfirm(false);
    setMsg(err ?? 'Work has started.');
    void save();
  };
  return (
    <section className="panel">
      <h3>Stadium</h3>
      <p className="small">
        {club.stadium ?? 'Your ground'}: level {info.level} of {FINANCE.stadium.levels.length}
        {info.seats > 0 ? `, ${info.seats.toLocaleString('en-GB')} seats` : ''}
        {info.boost > 0 ? `; home gates +${Math.round(info.boost * 100)}%` : ''}.
      </p>
      {info.build ? (
        <p className="small">Building level {info.build.to}: {info.build.weeksLeft} week{info.build.weeksLeft === 1 ? '' : 's'} to go (weeks of the season).</p>
      ) : info.next ? (
        <>
          <p className="small">
            Level {info.next.level}: {eur(info.next.cost)} from the transfer budget, {info.next.weeks} weeks of the season to build;
            then home gates +{Math.round(info.next.boost * 100)}%{info.next.seats > 0 ? ` and ${info.next.seats.toLocaleString('en-GB')} seats` : ''}.
            The board doesn't count on the extra gate money, so it all goes to beating their expectation.
          </p>
          {confirm ? (
            <div className="row gap">
              <button className="btn primary" onClick={start}>Confirm ({eur(info.next.cost)})</button>
              <button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
            </div>
          ) : (
            <button className="btn" disabled={club.budget < info.next.cost} onClick={() => { setMsg(null); setConfirm(true); }}>
              Start work{club.budget < info.next.cost ? ` (you have ${eur(club.budget)})` : ''}
            </button>
          )}
        </>
      ) : <p className="small muted">The stadium is fully developed.</p>}
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}

function ordinalOf(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
