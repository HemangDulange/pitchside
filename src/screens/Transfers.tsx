import { useMemo, useState } from 'react';
import { PlayerLink } from '../components/Links';
import { Link, Navigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { Badge, PlayerPhoto } from '../components/Media';
import { StarButton } from '../components/Shortlist';
import { ContractTalks } from '../components/ContractTalks';
import { CONTRACTS, SQUAD, TRANSFERS } from '../engine/config';
import { releaseCost, releasePlayer, squadCounts } from '../engine/squads';
import { ROLE_LABEL, shiftWageBudget, talkOf, userWageBudget, wageBill, wageShiftLimit } from '../engine/contracts';
import { loanIn, loanInProblem, loanInTerms, loanOffers, loanOut, recallLoan, spellStats } from '../engine/loans';
import { leagueName } from '../engine/leagues';
import { ALL_SUBS, SUB_GROUP, SUB_SHORT } from '../engine/positions';
import { squadOf, squadsByClub } from '../engine/season';
import {
  acceptOffer, askingPrice, currentWindow, listPlayer, refusalReason, rejectOffer,
  submitBid, unlistPlayer, windowLabel,
} from '../engine/transfers';
import type { PriceBreakdown } from '../engine/transfers';
import type { GameState, LeagueId, PlayerState } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { money, ratingClass, seasonLabel, weekly } from '../ui/format';

type Tab = 'search' | 'shortlist' | 'squad' | 'offers' | 'talks' | 'history';
type SortKey = 'name' | 'club' | 'league' | 'pos' | 'age' | 'ovr' | 'pot' | 'value' | 'asking' | 'contract';

const LEAGUES: { id: LeagueId | 'ALL' | 'FREE'; label: string }[] = [
  { id: 'ALL', label: 'All leagues' }, { id: 'GB1', label: 'Premier League' }, { id: 'ES1', label: 'LaLiga' },
  { id: 'IT1', label: 'Serie A' }, { id: 'L1', label: 'Bundesliga' }, { id: 'FR1', label: 'Ligue 1' },
  { id: 'NL1', label: 'Eredivisie' }, { id: 'PO1', label: 'Liga Portugal' }, { id: 'ENG2', label: 'Championship pool' },
  { id: 'ES2', label: 'LaLiga 2 pool' }, { id: 'IT2', label: 'Serie B pool' }, { id: 'L2', label: '2. Bundesliga pool' },
  { id: 'FR2', label: 'Ligue 2 pool' }, { id: 'NL2', label: 'Eerste Divisie pool' }, { id: 'PO2', label: 'Liga Portugal 2 pool' },
  { id: 'FREE', label: 'Free agents' },
];
const PAGE = 50;

interface Row {
  p: PlayerState;
  price: PriceBreakdown;
  league: LeagueId | 'FREE';
}

export function PlayerPanel({ game, pid, onClose }: { game: GameState; pid: number; onClose: () => void }) {
  const mutate = useStore((s) => s.mutate);
  const save = useStore((s) => s.save);
  const p = game.players[pid];
  const price = askingPrice(game, p, game.userClubId);
  const neg = game.negotiations[pid];
  const [bid, setBid] = useState(() => Math.round((neg?.counter ?? price.asking) / 1e5) / 10);
  const refuse = refusalReason(game, p, game.userClubId);
  const window = currentWindow(game);
  const club = p.clubId ? game.clubs[p.clubId] : null;
  const budget = game.clubs[game.userClubId].budget;
  const open = !neg || neg.status === 'open';
  const talk = talkOf(game, pid);

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <button className="x close" onClick={onClose}>×</button>
        <div className="drawer-head">
          <PlayerPhoto src={p.img} name={p.name} size={72} />
          <div>
            <h3><StarButton game={game} pid={p.id} /> <PlayerLink game={game} pid={p.id} /></h3>
            <div className="muted">{p.sub} · {p.age} · {p.nation ?? ''}</div>
            <div className="row gap small">
              {club ? <><Badge src={club.badge} name={club.shortName} clubId={club.id} size={20} /> {club.shortName}</> : <span>Free agent</span>}
              {p.loanFrom && <span className="status warn">On loan</span>}
            </div>
          </div>
          <div className={`big-ovr ${ratingClass(p.ovr)}`}>{p.ovr}<span>POT {p.pot}</span></div>
        </div>
        <div className="subgrid">
          {(['att', 'pas', 'def', 'phy', 'gk'] as const).map((k) => (
            <div key={k}><div className="muted tiny">{k.toUpperCase()}</div><div className="strong">{p[k]}</div></div>
          ))}
        </div>
        <table className="table kv">
          <tbody>
            <tr><td>Market value</td><td>{money(p.value)}</td></tr>
            <tr><td>Contract</td><td>{p.contractYears} year{p.contractYears === 1 ? '' : 's'} left</td></tr>
            {club && <>
              <tr><td>Age modifier</td><td>×{price.ageMod}</td></tr>
              <tr><td>Contract modifier</td><td>×{price.contractMod}</td></tr>
              <tr><td>Squad rank #{price.rank}</td><td>×{price.rankMod}{price.rank <= 3 ? ' (key player)' : ''}</td></tr>
              <tr className="strong"><td>Asking price</td><td>{money(price.asking)}</td></tr>
            </>}
            {p.clubId ? <tr><td>Wage</td><td>{weekly(p.wage ?? 0)} a week</td></tr> : null}
            <tr><td>Your budget</td><td>{money(budget)}</td></tr>
          </tbody>
        </table>
        {refuse && <div className="alert bad">{refuse}</div>}
        {!window && club && <div className="alert warn">The transfer window is closed. You can scout, but not bid{p.contractYears === 1 ? ' (a pre-contract is possible from January)' : ''}.</div>}
        {neg && neg.message && <div className={`alert ${neg.status === 'accepted' ? 'good' : neg.status === 'open' ? 'info' : 'bad'}`}>{neg.message}</div>}
        {window && !refuse && open && club && p.clubId !== game.userClubId && (
          <div className="bid-box">
            {club && (
              <>
                <label className="muted small">Your bid (€m){neg ? ` · bid ${neg.round + 1} of ${TRANSFERS.maxRounds}` : ''}</label>
                <div className="row gap">
                  <input type="number" step={0.5} min={0} value={bid} onChange={(e) => setBid(Number(e.target.value))} />
                  <button className="btn ghost small" onClick={() => setBid(Math.round(price.asking * 0.8 / 5e5) / 2)}>80%</button>
                  <button className="btn ghost small" onClick={() => setBid(Math.round(price.asking / 5e5) / 2)}>Asking</button>
                  {neg?.counter && <button className="btn ghost small" onClick={() => setBid(Math.round(neg.counter! / 5e5) / 2)}>Counter</button>}
                </div>
                <button className="btn primary full" disabled={bid * 1e6 > budget || bid <= 0} onClick={() => {
                  mutate((g) => { submitBid(g, pid, bid * 1e6); });
                  void save();
                }}>
                  Submit bid of {money(bid * 1e6)}
                </button>
              </>
            )}
          </div>
        )}
        {((club && p.clubId !== game.userClubId && p.age <= 23) || (p.clubId === game.userClubId && p.loanFrom)) && <LoanInBox game={game} pid={pid} />}
        {talk?.kind === 'transfer' && <ContractTalks game={game} pid={pid} kind="transfer" />}
        {!club && <ContractTalks game={game} pid={pid} kind="free" />}
        {club && p.clubId !== game.userClubId && p.contractYears <= 1 && game.currentRound >= CONTRACTS.preContractFromRound && talk?.kind !== 'transfer'
          && <ContractTalks game={game} pid={pid} kind="precontract" />}
      </aside>
    </div>
  );
}

/** Borrow a young player who is not in his club's best XI. */
function LoanInBox({ game, pid }: { game: GameState; pid: number }) {
  const mutate = useStore((s) => s.mutate);
  const save = useStore((s) => s.save);
  const [msg, setMsg] = useState<string | null>(null);
  const p = game.players[pid];
  const why = loanInProblem(game, p);
  const terms = loanInTerms(game, pid);
  return (
    <div className="talk-box">
      <div className="muted tiny">Loan</div>
      {p.clubId === game.userClubId && p.loanFrom ? <div className="small">On loan from {game.clubs[p.loanFrom]?.shortName} until the summer.</div> : why ? <div className="muted small">{why}</div> : (
        <>
          <div className="small">{game.clubs[p.clubId].shortName} would loan him until the summer. You pay {Math.round(terms.wageShare * 100)}% of his wage ({weekly(Math.round((p.wage ?? 0) * terms.wageShare))} a week); he would be a {ROLE_LABEL[terms.role].toLowerCase()} for you.</div>
          <button className="btn full" onClick={() => { let out = ''; mutate((g) => { out = loanIn(g, pid); }); setMsg(out); void save(); }}>Take him on loan</button>
        </>
      )}
      {msg && <div className="alert info">{msg}</div>}
    </div>
  );
}

/** Wage bill against the wage budget, and the slider that moves money between it and the transfer budget. */
function WageBar({ game, onNote }: { game: GameState; onNote: (s: string) => void }) {
  const mutate = useStore((s) => s.mutate);
  const save = useStore((s) => s.save);
  const shift = game.finance.wageShift ?? 0;
  const [v, setV] = useState(shift);
  const bill = wageBill(game, game.userClubId);
  const budget = userWageBudget(game);
  const limit = wageShiftLimit(game);
  const pct = Math.min(100, (bill / Math.max(1, budget)) * 100);
  const preview = v - shift;
  return (
    <section className="panel wage-panel">
      <div className="row gap wrap">
        <div className="grow">
          <div className="muted tiny">Wage bill</div>
          <div className="wage-bar"><div className={`wage-fill ${bill > budget ? 'over' : ''}`} style={{ width: `${pct}%` }} /></div>
          <div className="small">{weekly(bill)} of {weekly(budget)} a week{bill > budget ? <span className="bad-text"> · {weekly(bill - budget)} over budget</span> : <span className="muted"> · {weekly(budget - bill)} room</span>}{game.finance.wageWarned ? <span className="bad-text"> · the board has warned you</span> : null}</div>
        </div>
        <div className="wage-slider">
          <label className="muted tiny">Move money: transfer budget ↔ wages ({weekly(1000)} a week = {money(52_000)})</label>
          <input type="range" min={-limit} max={limit} step={1000} value={v} onChange={(e) => setV(Number(e.target.value))} />
          <div className="small">{v === 0 ? 'No change' : v > 0 ? `+${weekly(v)} a week wages, ${money(-v * 52)} budget` : `${weekly(v)} a week wages, +${money(-v * 52)} budget`}
            {' '}<button className="btn tiny-btn" disabled={preview === 0} onClick={() => {
              let out: string | null = null;
              mutate((g) => { out = shiftWageBudget(g, v); });
              onNote(out ?? 'Budgets updated.');
              void save();
            }}>Apply</button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Transfers() {
  const game = useGame();
  const rev = useStore((s) => s.rev);
  const mutate = useStore((s) => s.mutate);
  const save = useStore((s) => s.save);
  const [tab, setTab] = useState<Tab>('search');
  const [open, setOpen] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<string>('ALL');
  const [league, setLeague] = useState<string>('ALL');
  const [ageMin, setAgeMin] = useState(15);
  const [ageMax, setAgeMax] = useState(40);
  const [ovrMin, setOvrMin] = useState(70);
  const [ovrMax, setOvrMax] = useState(99);
  const [maxPrice, setMaxPrice] = useState<number | ''>('');
  const [hideRefusers, setHideRefusers] = useState(true);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'ovr', dir: 1 });
  const [page, setPage] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [mineOnly, setMineOnly] = useState(true);
  const [loanPick, setLoanPick] = useState<number | null>(null);
  const [releaseConfirm, setReleaseConfirm] = useState<number | null>(null);

  const rows: Row[] = useMemo(() => {
    void rev;
    if (!game) return [];
    const squads = squadsByClub(game);
    const rank = new Map<number, number>();
    for (const [, sq] of squads) [...sq].sort((a, b) => b.ovr - a.ovr || a.id - b.id).forEach((p, i) => rank.set(p.id, i + 1));
    return Object.values(game.players)
      .filter((p) => p.clubId !== game.userClubId && !(p.loanFrom === game.userClubId))
      .map((p) => ({
        p,
        price: askingPrice(game, p, game.userClubId, rank.get(p.id)),
        league: p.clubId ? (game.clubs[p.clubId]?.league ?? 'ENG2') : 'FREE',
      }));
  }, [game, rev]);

  if (!game) return <Navigate to="/" replace />;
  if (game.start === 'draft' && !game.draft) return <Navigate to="/draft" replace />;
  const window = currentWindow(game);
  const club = game.clubs[game.userClubId];
  const userRep = club.reputation;

  const filtered = rows.filter(({ p, price, league: lg }) => {
    if (q && !p.name.toLowerCase().includes(q.toLowerCase())) return false;
    if (pos !== 'ALL') {
      if (['Goalkeeper', 'Defender', 'Midfield', 'Attack'].includes(pos)) { if (SUB_GROUP[p.sub] !== pos) return false; }
      else if (p.sub !== pos) return false;
    }
    if (league !== 'ALL' && lg !== league) return false;
    if (p.age < ageMin || p.age > ageMax || p.ovr < ovrMin || p.ovr > ovrMax) return false;
    if (maxPrice !== '' && price.asking > maxPrice * 1e6) return false;
    if (hideRefusers && p.clubId && game.clubs[p.clubId].reputation - TRANSFERS.refuseReputationGap > userRep) return false;
    return true;
  });
  const d = sort.dir;
  filtered.sort((a, b) => {
    switch (sort.key) {
      case 'name': return a.p.name.localeCompare(b.p.name) * d;
      case 'club': return (game.clubs[a.p.clubId]?.shortName ?? 'zz').localeCompare(game.clubs[b.p.clubId]?.shortName ?? 'zz') * d;
      case 'league': return String(a.league).localeCompare(String(b.league)) * d;
      case 'pos': return (ALL_SUBS.indexOf(a.p.sub) - ALL_SUBS.indexOf(b.p.sub)) * d;
      case 'age': return (a.p.age - b.p.age) * d;
      case 'ovr': return (b.p.ovr - a.p.ovr) * d || b.p.pot - a.p.pot;
      case 'pot': return (b.p.pot - a.p.pot) * d;
      case 'value': return (b.p.value - a.p.value) * d;
      case 'asking': return (a.price.asking - b.price.asking) * d;
      case 'contract': return (a.p.contractYears - b.p.contractYears) * d;
    }
    return 0;
  });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const pg = Math.min(page, pages - 1);
  const visible = filtered.slice(pg * PAGE, pg * PAGE + PAGE);
  const th = (key: SortKey, label: string, cls = '') => (
    <th className={`sortable ${cls} ${sort.key === key ? 'sorted' : ''}`} onClick={() => { setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 })); setPage(0); }}>
      {label}{sort.key === key ? (sort.dir === 1 ? ' ▾' : ' ▴') : ''}
    </th>
  );

  const mySquad = squadOf(game, game.userClubId).sort((a, b) => b.ovr - a.ovr);
  const loanedOut = Object.values(game.players).filter((p) => p.loanFrom === game.userClubId);
  const loanedIn = Object.values(game.players).filter((p) => p.clubId === game.userClubId && p.loanFrom);
  const net = game.finance.sales - game.finance.purchases;
  const talks = Object.values(game.negotiations);
  const act = (fn: (g: GameState) => string | undefined | null) => {
    let out: string | undefined | null = null;
    mutate((g) => { out = fn(g); });
    if (out) setNote(out);
    void save();
  };

  return (
    <Layout>
      <div className="page wide">
        <div className="transfer-head panel">
          <div>
            <h2>Transfers</h2>
            <div className={`window-state ${window ? 'open' : 'closed'}`}>
              {windowLabel(window)}
              {window
                ? ' · closes with your next league game'
                : game.currentRound < 20 ? ' · the January window opens in mid-January' : ' · next window: summer'}
            </div>
          </div>
          <div className="money-boxes">
            <div><div className="muted tiny">Budget</div><div className="big">{money(club.budget)}</div></div>
            <div><div className="muted tiny">Spent</div><div>{money(game.finance.purchases)}</div></div>
            <div><div className="muted tiny">Received</div><div>{money(game.finance.sales)}</div></div>
            <div><div className="muted tiny">Net</div><div className={net >= 0 ? 'good-text' : 'bad-text'}>{money(net)}</div></div>
          </div>
        </div>
        {game.mode === 'career' && <WageBar game={game} onNote={setNote} />}

        <div className="tabs">
          {([['search', 'Search'], ['shortlist', `Shortlist (${(game.shortlist ?? []).length})`], ['squad', 'Your squad'], ['offers', `Offers (${game.offers.length})`], ['talks', `Negotiations (${talks.length})`], ['history', 'History']] as [Tab, string][])
            .map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>
        {note && <div className="alert info" onClick={() => setNote(null)}>{note}</div>}

        {tab === 'search' && (
          <section className="panel">
            <div className="filters">
              <input placeholder="Search name…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
              <select value={pos} onChange={(e) => { setPos(e.target.value); setPage(0); }}>
                <option value="ALL">All positions</option>
                <option value="Goalkeeper">Goalkeepers</option>
                <option value="Defender">Defenders</option>
                <option value="Midfield">Midfielders</option>
                <option value="Attack">Forwards</option>
                {ALL_SUBS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={league} onChange={(e) => { setLeague(e.target.value); setPage(0); }}>
                {LEAGUES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
              <label>Age <input type="number" value={ageMin} onChange={(e) => setAgeMin(Number(e.target.value))} /> – <input type="number" value={ageMax} onChange={(e) => setAgeMax(Number(e.target.value))} /></label>
              <label>OVR <input type="number" value={ovrMin} onChange={(e) => setOvrMin(Number(e.target.value))} /> – <input type="number" value={ovrMax} onChange={(e) => setOvrMax(Number(e.target.value))} /></label>
              <label>Max price €m <input type="number" value={maxPrice} placeholder="any" onChange={(e) => setMaxPrice(e.target.value === '' ? '' : Number(e.target.value))} /></label>
              <label className="check"><input type="checkbox" checked={hideRefusers} onChange={(e) => setHideRefusers(e.target.checked)} /> Hide players who would refuse</label>
            </div>
            <div className="muted small">{filtered.length.toLocaleString()} players</div>
            <div className="table-wrap">
              <table className="table players">
                <thead>
                  <tr>
                    <th />{th('name', 'Name', 'left')}{th('club', 'Club', 'left')}{th('league', 'League')}{th('pos', 'Pos')}
                    {th('age', 'Age')}{th('ovr', 'OVR')}{th('pot', 'POT')}{th('value', 'Value')}{th('asking', 'Asking')}{th('contract', 'Contract')}
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ p, price, league: lg }) => {
                    const c = p.clubId ? game.clubs[p.clubId] : null;
                    const neg = game.negotiations[p.id];
                    return (
                      <tr key={p.id} className="pickable" onClick={() => setOpen(p.id)}>
                        <td><StarButton game={game} pid={p.id} /> <PlayerPhoto src={p.img} name={p.name} size={28} /></td>
                        <td className="left"><span className="strong"><PlayerLink game={game} pid={p.id} /></span>{neg && <span className="status info"> talks</span>}</td>
                        <td className="left"><span className="club-cell">{c ? <><Badge src={c.badge} name={c.shortName} clubId={c.id} size={16} /> {c.shortName}</> : <span className="muted">Free agent</span>}</span></td>
                        <td className="muted small">{lg}</td>
                        <td>{SUB_SHORT[p.sub]}</td>
                        <td>{p.age}</td>
                        <td><span className={`ovr ${ratingClass(p.ovr)}`}>{p.ovr}</span></td>
                        <td className="muted">{p.pot}</td>
                        <td>{money(p.value)}</td>
                        <td className="strong">{c ? money(price.asking) : 'Free'}</td>
                        <td>{p.contractYears}y</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <button className="btn ghost small" disabled={pg === 0} onClick={() => setPage(pg - 1)}>← Prev</button>
              <span className="muted small">Page {pg + 1} / {pages}</span>
              <button className="btn ghost small" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>Next →</button>
            </div>
          </section>
        )}

        {tab === 'shortlist' && (
          <section className="panel">
            <div className="panel-head">
              <h3>Shortlist</h3>
              <Link to="/scouting" className="small">Scouting search →</Link>
            </div>
            {(game.shortlist ?? []).filter((id) => game.players[id]).length === 0 ? (
              <p className="muted">No players starred yet. Use ☆ in Scouting or on a player's transfer card.</p>
            ) : (
              <div className="table-wrap">
                <table className="table players">
                  <thead><tr><th /><th /><th className="left">Name</th><th className="left">Club</th><th>Pos</th><th>Age</th><th>OVR</th><th>POT</th><th>Value</th><th>Asking</th><th>Contract</th></tr></thead>
                  <tbody>
                    {(game.shortlist ?? []).map((id) => game.players[id]).filter(Boolean).map((p) => {
                      const c = p.clubId ? game.clubs[p.clubId] : null;
                      const mine = p.clubId === game.userClubId;
                      return (
                        <tr key={p.id} className={mine ? 'me' : 'pickable'} onClick={() => !mine && setOpen(p.id)}>
                          <td><StarButton game={game} pid={p.id} /></td>
                          <td><PlayerPhoto src={p.img} name={p.name} size={28} /></td>
                          <td className="left"><span className="strong"><PlayerLink game={game} pid={p.id} /></span>{game.negotiations[p.id] && <span className="status info"> talks</span>}</td>
                          <td className="left"><span className="club-cell">{c ? <><Badge src={c.badge} name={c.shortName} clubId={c.id} size={16} /> {c.shortName}{mine ? ' (yours)' : ''}</> : <span className="muted">Free agent</span>}</span></td>
                          <td>{SUB_SHORT[p.sub]}</td>
                          <td>{p.age}</td>
                          <td><span className={`ovr ${ratingClass(p.ovr)}`}>{p.ovr}</span></td>
                          <td className="muted">{p.pot}</td>
                          <td>{money(p.value)}</td>
                          <td className="strong">{mine ? '-' : c ? money(askingPrice(game, p, game.userClubId).asking) : 'Free'}</td>
                          <td>{c ? `${p.contractYears}y` : '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {tab === 'squad' && (
          <section className="panel">
            {(() => {
              const c = squadCounts(game, game.userClubId);
              return (
                <p className="small">
                  Squad <b className={c.total >= SQUAD.userMaxTotal ? 'bad-text' : ''}>{c.total}</b> (at most {SQUAD.userMaxTotal}) · senior players (aged {SQUAD.seniorAge}+) <b className={c.seniors > SQUAD.maxSenior ? 'bad-text' : ''}>{c.seniors}</b> of {SQUAD.maxSenior}
                  <span className="muted"> · when a window closes your best {SQUAD.maxSenior} seniors are registered; the rest can't play until the next window. Players aged 21 or under don't count.</span>
                </p>
              );
            })()}
            <div className="table-wrap">
              <table className="table players">
                <thead><tr><th /><th className="left">Name</th><th>Pos</th><th>Age</th><th>OVR</th><th>POT</th><th>Value</th><th>Wage</th><th>Contract</th><th>Actions</th></tr></thead>
                <tbody>
                  {mySquad.map((p) => (
                    <tr key={p.id}>
                      <td><PlayerPhoto src={p.img} name={p.name} size={28} /></td>
                      <td className="left strong"><PlayerLink game={game} pid={p.id} />{p.listed && <span className="status warn"> listed</span>}{p.unregistered && <span className="status bad"> not registered</span>}</td>
                      <td>{SUB_SHORT[p.sub]}</td><td>{p.age}</td>
                      <td><span className={`ovr ${ratingClass(p.ovr)}`}>{p.ovr}</span></td>
                      <td className="muted">{p.pot}</td>
                      <td>{money(p.value)}</td>
                      <td>{weekly(p.wage ?? 0)}</td>
                      <td className={p.contractYears <= 1 ? 'warn-text' : ''}>{p.contractYears}y{p.preContract?.status === 'agreed' ? <span className="status bad"> leaving</span> : p.preContract ? <span className="status warn"> approached</span> : null}</td>
                      <td className="actions">
                        {p.listed
                          ? <button className="btn tiny-btn" disabled={!window} onClick={() => act((g) => { unlistPlayer(g, p.id); return `${p.name} taken off the list.`; })}>Unlist</button>
                          : <button className="btn tiny-btn" disabled={!window} onClick={() => act((g) => listPlayer(g, p.id))}>List for sale</button>}
                        {p.age <= TRANSFERS.loanMaxAge && !p.loanFrom && <button className="btn tiny-btn" disabled={!window} onClick={() => setLoanPick(p.id)}>Loan out…</button>}
                        {game.mode === 'career' && p.contractYears <= CONTRACTS.renewFromYearsLeft && <Link className="btn tiny-btn" to={`/player/${p.id}#contract`}>Renew…</Link>}
                        {game.mode === 'career' && !p.loanFrom && (
                          <button className="btn tiny-btn ghost" title={`Pays off half the wages left on his contract: ${money(releaseCost(p))}`}
                            onClick={() => { if (releaseConfirm === p.id) { setReleaseConfirm(null); act((g) => releasePlayer(g, p.id)); } else setReleaseConfirm(p.id); }}>
                            {releaseConfirm === p.id ? `Confirm (${money(releaseCost(p))})` : 'Release'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {loanedOut.length > 0 && (
              <>
                <h3>Out on loan</h3>
                <table className="table">
                  <thead><tr><th className="left">Player</th><th className="left">At</th><th>Role</th><th>Apps</th><th>G</th><th>A</th><th>Avg</th><th>OVR</th><th /></tr></thead>
                  <tbody>
                    {loanedOut.map((p) => {
                      const sp = p.loanSpells?.[p.loanSpells.length - 1];
                      const st = sp ? spellStats(p, sp) : null;
                      return (
                        <tr key={p.id}>
                          <td className="left"><PlayerLink game={game} pid={p.id} /></td>
                          <td className="left">{game.clubs[p.clubId]?.shortName} <span className="muted tiny">{leagueName(game.clubs[p.clubId]?.league)}</span></td>
                          <td className="small">{p.loan ? ROLE_LABEL[p.loan.role] : '-'}</td>
                          <td>{st?.apps ?? 0}</td><td>{st?.goals ?? 0}</td><td>{st?.assists ?? 0}</td>
                          <td>{st && st.apps ? (st.ratingSum / st.apps).toFixed(2) : '-'}</td>
                          <td>{sp?.ovrStart ?? p.ovr} → {p.ovr}</td>
                          <td>{p.loan?.recallable && <button className="btn tiny-btn" disabled={window !== 'january'} onClick={() => act((g) => recallLoan(g, p.id))}>Recall</button>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="muted tiny">Loans end in the summer. A recall is possible in the January window when the promised role is not being kept.</p>
              </>
            )}
            {loanedIn.length > 0 && (
              <>
                <h3>On loan at your club</h3>
                <ul className="plain">{loanedIn.map((p) => <li key={p.id}><PlayerLink game={game} pid={p.id} /> from {game.clubs[p.loanFrom!]?.shortName} · you pay {Math.round((p.loan?.wageShare ?? 1) * 100)}% of his wage · cannot face them</li>)}</ul>
              </>
            )}
          </section>
        )}

        {tab === 'offers' && (
          <section className="panel">
            {game.offers.length === 0 && <p className="muted">No offers. List players in "Your squad" to attract bids.</p>}
            {game.offers.map((o) => {
              const p = game.players[o.pid];
              const c = game.clubs[o.clubId];
              return (
                <div key={o.id} className="offer">
                  <PlayerPhoto src={p.img} name={p.name} size={36} />
                  <div className="grow"><div className="strong">{p.name}</div><div className="muted small">value {money(p.value)}</div></div>
                  <Badge src={c.badge} name={c.shortName} clubId={c.id} size={24} />
                  <div className="grow">{c.shortName} offer <b>{money(o.fee)}</b></div>
                  <button className="btn primary small" disabled={!window} onClick={() => act((g) => acceptOffer(g, o.id))}>Accept</button>
                  <button className="btn ghost small" onClick={() => act((g) => { rejectOffer(g, o.id); return 'Offer rejected.'; })}>Reject</button>
                </div>
              );
            })}
          </section>
        )}

        {tab === 'talks' && (
          <section className="panel">
            {talks.length === 0 && <p className="muted">No negotiations this window.</p>}
            {talks.map((n) => {
              const p = game.players[n.pid];
              if (!p) return null;
              return (
                <div key={n.pid} className="offer pickable" onClick={() => setOpen(n.pid)}>
                  <PlayerPhoto src={p.img} name={p.name} size={36} />
                  <div className="grow"><div className="strong">{p.name}</div><div className="muted small">asking {money(n.asking)} · {n.round} bid{n.round === 1 ? '' : 's'}</div></div>
                  <span className={`status ${n.status === 'accepted' ? 'good' : n.status === 'open' ? 'info' : 'bad'}`}>{n.status}</span>
                  <div className="grow small">{n.message}</div>
                </div>
              );
            })}
          </section>
        )}

        {tab === 'history' && (
          <section className="panel">
            <label className="check"><input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> My club only</label>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Season</th><th>Window</th><th className="left">Player</th><th className="left">From</th><th className="left">To</th><th>Fee</th><th>Type</th></tr></thead>
                <tbody>
                  {[...game.transferLog].reverse().filter((t) => !mineOnly || t.user).slice(0, 400).map((t, i) => (
                    <tr key={i} className={t.user ? 'me' : ''}>
                      <td>{seasonLabel(t.season)}</td><td>{t.window}</td><td className="left">{t.name}</td>
                      <td className="left">{t.from ? game.clubs[t.from]?.shortName : 'Free agent'}</td>
                      <td className="left">{t.to ? game.clubs[t.to]?.shortName : 'Free agent'}</td>
                      <td>{t.fee ? money(t.fee) : '–'}</td><td>{t.type}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
      {open != null && game.players[open] && <PlayerPanel game={game} pid={open} onClose={() => setOpen(null)} />}
      {loanPick != null && game.players[loanPick] && (
        <div className="drawer-backdrop" onClick={() => setLoanPick(null)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()}>
            <button className="x close" onClick={() => setLoanPick(null)}>×</button>
            <h3>Loan out {game.players[loanPick].name}</h3>
            <p className="muted small">Pick a club. The role is what they promise; if they don't keep it you can recall him in January. The rest of his wage stays on your bill.</p>
            <div className="loan-offers">
              {loanOffers(game, loanPick).map((o) => (
                <div key={o.clubId} className="offer">
                  <Badge src={game.clubs[o.clubId].badge} name={game.clubs[o.clubId].shortName} clubId={o.clubId} size={24} />
                  <div className="grow"><div className="strong">{game.clubs[o.clubId].shortName}</div><div className="muted small">{leagueName(o.league)} · rep {game.clubs[o.clubId].reputation.toFixed(1)}</div></div>
                  <div className="grow small">{ROLE_LABEL[o.role]} · they pay {Math.round(o.wageShare * 100)}%</div>
                  <button className="btn primary small" onClick={() => { const id = loanPick; setLoanPick(null); act((g) => loanOut(g, id, o.clubId)); }}>Agree</button>
                </div>
              ))}
              {loanOffers(game, loanPick).length === 0 && <p className="muted">No club wants him on loan right now.</p>}
            </div>
          </aside>
        </div>
      )}
    </Layout>
  );
}
