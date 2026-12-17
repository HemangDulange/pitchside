// Contract talks box: his demand, your offer (wage, years, role), accept / counter / walk away.
// Used for renewals (player page), signings after an agreed fee and free agents (transfer drawer)
// and pre-contracts (other clubs' final-year players, from January).
import { useState } from 'react';
import { CONTRACTS } from '../engine/config';
import { ROLE_LABEL, openTalks, offerTerms, talkOf, talksRefusal, userWageBudget, wageBill, walkAway } from '../engine/contracts';
import type { ContractTalk, GameState, SquadRole } from '../engine/types';
import { useStore } from '../store/gameStore';
import { weekly } from '../ui/format';
import { registrationWarning } from '../engine/squads';

export function ContractTalks({ game, pid, kind }: { game: GameState; pid: number; kind: ContractTalk['kind'] }) {
  const mutate = useStore((s) => s.mutate);
  const save = useStore((s) => s.save);
  const p = game.players[pid];
  const talk = talkOf(game, pid);
  const live = talk && talk.kind === kind ? talk : undefined;
  const [wage, setWage] = useState<number>(() => Math.round((live?.ask.wage ?? p.wage ?? 10_000) / 1000));
  const [years, setYears] = useState<number>(live?.ask.years ?? 3);
  const [role, setRole] = useState<SquadRole>(live?.ask.role ?? 'regular');
  if (!p || game.mode !== 'career') return null;
  const bill = wageBill(game, game.userClubId);
  const budget = userWageBudget(game);

  if (!live) {
    const why = talksRefusal(game, p, kind);
    const label = kind === 'renewal' ? 'Open renewal talks' : kind === 'precontract' ? 'Offer a pre-contract (free move in the summer)' : 'Open talks';
    return (
      <div className="talk-box">
        {why ? <div className="muted small">{why}</div> : (
          <button className="btn primary full" onClick={() => {
            mutate((g) => {
              const t = openTalks(g, pid, kind);
              if (typeof t !== 'string') { setWage(Math.round(t.ask.wage / 1000)); setYears(t.ask.years); setRole(t.ask.role); }
            });
            void save();
          }}>{label}</button>
        )}
      </div>
    );
  }

  const open = live.status === 'open';
  return (
    <div className="talk-box">
      <div className="muted tiny">
        {live.kind === 'renewal' ? 'Renewal talks' : live.kind === 'precontract' ? 'Pre-contract talks' : live.kind === 'free' ? 'Free agent: personal terms' : `Fee agreed (${weekly(live.fee)}): personal terms`}
        {' · '}offer {Math.min(live.round + 1, CONTRACTS.maxRounds)} of {CONTRACTS.maxRounds}
      </div>
      <div className="talk-ask">
        He wants <b>{weekly(live.ask.wage)}</b> a week, <b>{live.ask.years}</b> year{live.ask.years === 1 ? '' : 's'}, as a <b>{ROLE_LABEL[live.ask.role].toLowerCase()}</b>
        {p.wage ? <span className="muted"> (now on {weekly(p.wage)})</span> : null}
      </div>
      <div className={`alert ${live.status === 'agreed' ? 'good' : live.status === 'failed' ? 'bad' : 'info'}`}>{live.message}</div>
      {open && (
        <>
          <div className="talk-grid">
            <label className="muted small">Wage (€k a week)
              <input type="number" min={1} step={1} value={wage} onChange={(e) => setWage(Number(e.target.value))} />
            </label>
            <label className="muted small">Years
              <select value={years} onChange={(e) => setYears(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="muted small">Role
              <select value={role} onChange={(e) => setRole(e.target.value as SquadRole)}>
                {CONTRACTS.roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>
            </label>
          </div>
          {(live.kind === 'transfer' || live.kind === 'free') && registrationWarning(game, p) && <div className="warn-text tiny">{registrationWarning(game, p)}</div>}
          <div className="muted tiny">Wage bill {weekly(bill)} of {weekly(budget)} a week{live.kind === 'renewal' && p.wage ? ` (his current ${weekly(p.wage)} would be replaced)` : ''}.</div>
          <div className="row gap">
            <button className="btn ghost small" onClick={() => setWage(Math.round(live.ask.wage / 1000))}>His demand</button>
            <button className="btn primary grow" disabled={wage <= 0} onClick={() => { mutate((g) => { offerTerms(g, pid, { wage: wage * 1000, years, role }); }); void save(); }}>
              Offer {weekly(wage * 1000)} × {years}y
            </button>
            <button className="btn ghost small" onClick={() => { mutate((g) => walkAway(g, pid)); void save(); }}>Walk away</button>
          </div>
        </>
      )}
    </div>
  );
}
