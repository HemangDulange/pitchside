// Scouting search (/scouting): every player in the seven leagues, their promotion pools and the
// free agents. Filters, sortable columns, paging, a Wonderkids preset and a shortlist.
import { useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { PlayerLink } from '../components/Links';
import { Badge, PlayerPhoto } from '../components/Media';
import { StarButton } from '../components/Shortlist';
import { TRANSFERS } from '../engine/config';
import { leagueName } from '../engine/leagues';
import { ALL_SUBS, SUB_GROUP, SUB_SHORT } from '../engine/positions';
import type { PlayerState } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { money, ratingClass, weekly } from '../ui/format';
import { PlayerPanel } from './Transfers';

type SortKey = 'name' | 'club' | 'league' | 'pos' | 'age' | 'ovr' | 'pot' | 'value' | 'contract';
const PAGE = 50;
const LEAGUES: { id: string; label: string }[] = [
  { id: 'ALL', label: 'All leagues' }, { id: 'TOP', label: 'The seven top leagues' },
  { id: 'GB1', label: 'Premier League' }, { id: 'ES1', label: 'LaLiga' }, { id: 'IT1', label: 'Serie A' },
  { id: 'L1', label: 'Bundesliga' }, { id: 'FR1', label: 'Ligue 1' }, { id: 'NL1', label: 'Eredivisie' },
  { id: 'PO1', label: 'Liga Portugal' }, { id: 'POOLS', label: 'All promotion pools' },
  { id: 'ENG2', label: 'Championship pool' }, { id: 'ES2', label: 'LaLiga 2 pool' }, { id: 'IT2', label: 'Serie B pool' },
  { id: 'L2', label: '2. Bundesliga pool' }, { id: 'FR2', label: 'Ligue 2 pool' }, { id: 'NL2', label: 'Eerste Divisie pool' },
  { id: 'PO2', label: 'Liga Portugal 2 pool' }, { id: 'FREE', label: 'Free agents' },
];
const TOP = ['GB1', 'ES1', 'IT1', 'L1', 'FR1', 'NL1', 'PO1'];

interface Filters {
  q: string; pos: string; league: string;
  ageMin: number; ageMax: number; ovrMin: number; ovrMax: number; potMin: number; potMax: number;
  valMin: number | ''; valMax: number | ''; expiring: boolean; loanAge: boolean; shortlistOnly: boolean;
}
const DEFAULTS: Filters = {
  q: '', pos: 'ALL', league: 'ALL', ageMin: 15, ageMax: 45, ovrMin: 40, ovrMax: 99, potMin: 40, potMax: 99,
  valMin: '', valMax: '', expiring: false, loanAge: false, shortlistOnly: false,
};
const WONDERKIDS: Filters = { ...DEFAULTS, ageMax: 21, potMin: 85 };

export function Scouting() {
  const game = useGame();
  const rev = useStore((s) => s.rev);
  const [f, setF] = useState<Filters>(DEFAULTS);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'ovr', dir: 1 });
  const [page, setPage] = useState(0);
  const [bidFor, setBidFor] = useState<number | null>(null);
  const set = (patch: Partial<Filters>) => { setF((x) => ({ ...x, ...patch })); setPage(0); };

  const all = useMemo(() => {
    void rev;
    if (!game) return [] as { p: PlayerState; lg: string }[];
    return Object.values(game.players).map((p) => ({ p, lg: p.clubId ? (game.clubs[p.clubId]?.league ?? 'FREE') : 'FREE' }));
  }, [game, rev]);

  const filtered = useMemo(() => {
    if (!game) return [];
    const short = new Set(game.shortlist ?? []);
    const q = f.q.trim().toLowerCase();
    const out = all.filter(({ p, lg }) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (f.pos !== 'ALL') {
        if (['Goalkeeper', 'Defender', 'Midfield', 'Attack'].includes(f.pos)) { if (SUB_GROUP[p.sub] !== f.pos) return false; }
        else if (p.sub !== f.pos) return false;
      }
      if (f.league === 'TOP') { if (!TOP.includes(lg)) return false; }
      else if (f.league === 'POOLS') { if (TOP.includes(lg) || lg === 'FREE') return false; }
      else if (f.league !== 'ALL' && lg !== f.league) return false;
      if (p.age < f.ageMin || p.age > f.ageMax) return false;
      if (p.ovr < f.ovrMin || p.ovr > f.ovrMax || p.pot < f.potMin || p.pot > f.potMax) return false;
      if (f.valMin !== '' && p.value < f.valMin * 1e6) return false;
      if (f.valMax !== '' && p.value > f.valMax * 1e6) return false;
      if (f.expiring && (p.clubId === 0 || p.contractYears > 1)) return false;
      if (f.loanAge && (p.age > TRANSFERS.loanMaxAge || p.clubId === 0 || p.clubId === game.userClubId)) return false;
      if (f.shortlistOnly && !short.has(p.id)) return false;
      return true;
    });
    const d = sort.dir;
    const clubName = (p: PlayerState) => game.clubs[p.clubId]?.shortName ?? '~';
    out.sort((a, b) => {
      switch (sort.key) {
        case 'name': return a.p.name.localeCompare(b.p.name) * d;
        case 'club': return clubName(a.p).localeCompare(clubName(b.p)) * d;
        case 'league': return a.lg.localeCompare(b.lg) * d;
        case 'pos': return (ALL_SUBS.indexOf(a.p.sub) - ALL_SUBS.indexOf(b.p.sub)) * d;
        case 'age': return (a.p.age - b.p.age) * d || b.p.pot - a.p.pot;
        case 'ovr': return (b.p.ovr - a.p.ovr) * d || b.p.pot - a.p.pot;
        case 'pot': return (b.p.pot - a.p.pot) * d || b.p.ovr - a.p.ovr;
        case 'value': return (b.p.value - a.p.value) * d;
        case 'contract': return (a.p.contractYears - b.p.contractYears) * d;
      }
      return 0;
    });
    return out;
  }, [all, f, sort, game]);

  if (!game) return <Navigate to="/" replace />;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const pg = Math.min(page, pages - 1);
  const visible = filtered.slice(pg * PAGE, pg * PAGE + PAGE);
  const th = (key: SortKey, label: string, cls = '') => (
    <th className={`sortable ${cls} ${sort.key === key ? 'sorted' : ''}`} onClick={() => { setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 })); setPage(0); }}>
      {label}{sort.key === key ? (sort.dir === 1 ? ' ▾' : ' ▴') : ''}
    </th>
  );
  const num = (v: string) => Number(v) || 0;
  const optNum = (v: string): number | '' => (v === '' ? '' : Number(v));
  const isWonderkids = f.ageMax === 21 && f.potMin === 85;

  return (
    <Layout>
      <div className="page wide">
        <section className="panel">
          <div className="panel-head">
            <h3>Scouting</h3>
            <div className="row gap">
              <button className={`btn small ${isWonderkids ? 'primary' : 'ghost'}`} onClick={() => { setF(WONDERKIDS); setSort({ key: 'pot', dir: 1 }); setPage(0); }}>Wonderkids (21 or under, POT 85+)</button>
              <button className={`btn small ${f.shortlistOnly ? 'primary' : 'ghost'}`} onClick={() => set({ shortlistOnly: !f.shortlistOnly })}>★ Shortlist ({(game.shortlist ?? []).length})</button>
              <button className="btn ghost small" onClick={() => { setF(DEFAULTS); setSort({ key: 'ovr', dir: 1 }); setPage(0); }}>Reset filters</button>
            </div>
          </div>
          <div className="filters">
            <input placeholder="Search name…" value={f.q} onChange={(e) => set({ q: e.target.value })} />
            <select value={f.pos} onChange={(e) => set({ pos: e.target.value })}>
              <option value="ALL">All positions</option>
              <option value="Goalkeeper">Goalkeepers</option>
              <option value="Defender">Defenders</option>
              <option value="Midfield">Midfielders</option>
              <option value="Attack">Forwards</option>
              {ALL_SUBS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={f.league} onChange={(e) => set({ league: e.target.value })}>
              {LEAGUES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
            <label>Age <input type="number" value={f.ageMin} onChange={(e) => set({ ageMin: num(e.target.value) })} /> – <input type="number" value={f.ageMax} onChange={(e) => set({ ageMax: num(e.target.value) })} /></label>
            <label>OVR <input type="number" value={f.ovrMin} onChange={(e) => set({ ovrMin: num(e.target.value) })} /> – <input type="number" value={f.ovrMax} onChange={(e) => set({ ovrMax: num(e.target.value) })} /></label>
            <label>POT <input type="number" value={f.potMin} onChange={(e) => set({ potMin: num(e.target.value) })} /> – <input type="number" value={f.potMax} onChange={(e) => set({ potMax: num(e.target.value) })} /></label>
            <label>Value €m <input type="number" value={f.valMin} placeholder="any" onChange={(e) => set({ valMin: optNum(e.target.value) })} /> – <input type="number" value={f.valMax} placeholder="any" onChange={(e) => set({ valMax: optNum(e.target.value) })} /></label>
            <label className="check"><input type="checkbox" checked={f.expiring} onChange={(e) => set({ expiring: e.target.checked })} /> Contract expiring this season</label>
            <label className="check"><input type="checkbox" checked={f.loanAge} onChange={(e) => set({ loanAge: e.target.checked })} /> Available on loan ({TRANSFERS.loanMaxAge} or under)</label>
          </div>
          <div className="muted small">{filtered.length.toLocaleString()} of {all.length.toLocaleString()} players · click a name for the player page, Bid to make an offer, ☆ to shortlist</div>
          <div className="table-wrap">
            <table className="table players">
              <thead>
                <tr>
                  <th /><th />{th('name', 'Name', 'left')}{th('club', 'Club', 'left')}{th('league', 'League')}{th('pos', 'Pos')}
                  {th('age', 'Age')}{th('ovr', 'OVR')}{th('pot', 'POT')}{th('value', 'Value')}<th>Wage</th>{th('contract', 'Contract')}<th />
                </tr>
              </thead>
              <tbody>
                {visible.map(({ p, lg }) => {
                  const c = p.clubId ? game.clubs[p.clubId] : null;
                  const mine = p.clubId === game.userClubId || p.loanFrom === game.userClubId;
                  return (
                    <tr key={p.id} className={mine ? 'me' : ''}>
                      <td><StarButton game={game} pid={p.id} /></td>
                      <td><PlayerPhoto src={p.img} name={p.name} size={28} /></td>
                      <td className="left"><span className="strong"><PlayerLink game={game} pid={p.id} /></span>{game.negotiations[p.id] && <span className="status info"> talks</span>}</td>
                      <td className="left"><span className="club-cell">{c ? <><Badge src={c.badge} name={c.shortName} clubId={c.id} size={16} /> {c.shortName}</> : <span className="muted">Free agent</span>}</span></td>
                      <td className="muted small" title={leagueName(lg)}>{lg === 'FREE' ? '-' : lg}</td>
                      <td>{SUB_SHORT[p.sub]}</td>
                      <td>{p.age}</td>
                      <td><span className={`ovr ${ratingClass(p.ovr)}`}>{p.ovr}</span></td>
                      <td className={p.pot >= 85 ? 'strong good-text' : 'muted'}>{p.pot}</td>
                      <td>{money(p.value)}</td>
                      <td className="muted small">{c ? weekly(p.wage ?? 0) : '-'}</td>
                      <td className={p.contractYears <= 1 && c ? 'warn-text' : ''}>{c ? `${p.contractYears}y` : '-'}</td>
                      <td>{!mine && <button className="btn tiny-btn" onClick={() => setBidFor(p.id)}>{c ? 'Bid' : 'Sign'}</button>}</td>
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
        {bidFor != null && game.players[bidFor] && <PlayerPanel game={game} pid={bidFor} onClose={() => setBidFor(null)} />}
      </div>
    </Layout>
  );
}
