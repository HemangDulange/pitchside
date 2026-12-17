// App shell: top bar (in game), page content and the disclaimer footer on every screen.
import { SimModal } from './SimModal';
import { leagueName } from '../engine/leagues';
import { mainLeague, seasonGames } from '../engine/season';
import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { currentWindow, windowLabel } from '../engine/transfers';
import { useGame, useStore } from '../store/gameStore';
import { money, seasonLabel } from '../ui/format';
import { Badge } from './Media';

export const DISCLAIMER = 'Unofficial fan-made game for personal use. Not affiliated with the Premier League, clubs or players.';

export function Footer() {
  return <footer className="footer">{DISCLAIMER}</footer>;
}

function TopBar() {
  const game = useGame();
  const saving = useStore((s) => s.saving);
  const save = useStore((s) => s.save);
  const quit = useStore((s) => s.quit);
  const live = useStore((s) => s.live);
  const navigate = useNavigate();
  if (!game) return null;
  const club = game.clubs[game.userClubId];
  const w = currentWindow(game);
  const inMatch = !!live && !live.sim.finished;
  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo">◆</span> Pitchside
      </div>
      <NavLink to={`/club/${club.id}`} className="club-chip name-link">
        <Badge src={club.badge} name={club.shortName} clubId={club.id} size={26} />
        <div>
          <div className="club-chip-name">{club.shortName}</div>
          <div className="muted small">
            {seasonLabel(game.season)} · {game.mode === 'single' ? `${seasonGames(game)}-0 Challenge` : `${leagueName(mainLeague(game))} · Career, season ${game.seasonNo}`}
          </div>
        </div>
      </NavLink>
      <nav className="nav">
        <NavLink to="/hub" className={({ isActive }) => (isActive ? 'active' : '')}>Hub</NavLink>
        <NavLink to="/squad" className={({ isActive }) => (isActive ? 'active' : '')}>Squad &amp; Tactics</NavLink>
        <NavLink to="/transfers" className={({ isActive }) => (isActive ? 'active' : '')}>
          Transfers {w && <span className="dot" title={windowLabel(w)} />}
        </NavLink>
        <NavLink to="/scouting" className={({ isActive }) => (isActive ? 'active' : '')}>Scouting</NavLink>
        <NavLink to="/finances" className={({ isActive }) => (isActive ? 'active' : '')}>Finances</NavLink>
        <NavLink to="/leagues" className={({ isActive }) => (isActive ? 'active' : '')}>Leagues</NavLink>
        <NavLink to="/europe" className={({ isActive }) => (isActive ? 'active' : '')}>Europe</NavLink>
        <NavLink to="/cups" className={({ isActive }) => (isActive ? 'active' : '')}>Cups</NavLink>
        <NavLink to="/records" className={({ isActive }) => (isActive ? 'active' : '')}>Records</NavLink>
        {inMatch && <NavLink to="/match" className={({ isActive }) => (isActive ? 'active' : '')}>Live match</NavLink>}
      </nav>
      <div className="topbar-right">
        <div className="budget" title="Transfer budget">{money(club.budget)}</div>
        <NavLink to="/settings" className="btn ghost small" title="Settings and backup">⚙</NavLink>
        <button className="btn ghost small" disabled={saving || inMatch} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button
          className="btn ghost small"
          disabled={inMatch}
          onClick={async () => {
            await save();
            quit();
            navigate('/');
          }}
        >
          Menu
        </button>
      </div>
    </header>
  );
}

export function Layout({ children, bare = false }: { children: ReactNode; bare?: boolean }) {
  return (
    <div className="app">
      {!bare && <TopBar />}
      <main className={bare ? 'main bare' : 'main'}>{children}</main>
      {!bare && <SimModal />}
      <Footer />
    </div>
  );
}
