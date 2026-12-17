import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Kit } from '../components/Kit';
import { Layout } from '../components/Layout';
import { Badge, PlayerPhoto, Stars } from '../components/Media';
import { SUB_SHORT } from '../engine/positions';
import { ordinal } from '../engine/season';
import { LEAGUE_INFO } from '../engine/leagues';
import type { PlayerData, PosGroup } from '../engine/types';
import { useStore } from '../store/gameStore';
import { money, ratingClass, starsFor } from '../ui/format';

const GROUPS: PosGroup[] = ['Goalkeeper', 'Defender', 'Midfield', 'Attack'];
const GROUP_LABEL: Record<PosGroup, string> = { Goalkeeper: 'Goalkeepers', Defender: 'Defenders', Midfield: 'Midfielders', Attack: 'Forwards' };

export function ClubPicker() {
  const navigate = useNavigate();
  const data = useStore((s) => s.data);
  const loadData = useStore((s) => s.loadData);
  const draft = useStore((s) => s.draft);
  const startNewGame = useStore((s) => s.startNewGame);
  const [selected, setSelected] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const clubs = useMemo(
    () => (data ? data.clubs.filter((c) => c.league === draft.league).sort((a, b) => a.shortName.localeCompare(b.shortName)) : []),
    [data, draft.league],
  );
  const repRank = useMemo(() => {
    const m = new Map<number, number>();
    [...clubs].sort((a, b) => b.reputation - a.reputation).forEach((c, i) => m.set(c.id, i + 1));
    return m;
  }, [clubs]);
  const squad = useMemo(() => {
    if (!data || selected == null) return [] as PlayerData[];
    return data.players.filter((p) => p.clubId === selected).sort((a, b) => b.ovr - a.ovr);
  }, [data, selected]);
  const club = clubs.find((c) => c.id === selected);

  if (!data) return <Layout bare><div className="page"><p className="muted">Loading clubs…</p></div></Layout>;

  return (
    <Layout bare>
      <div className="page">
        <div className="page-head">
          <button className="btn ghost small" onClick={() => navigate('/new')}>← Back</button>
          <h2>Choose your club: {LEAGUE_INFO[draft.league].name}</h2>
          <span className="muted">{draft.mode === 'single' ? `Single Season, ${(clubs.length - 1) * 2}-0 Challenge` : `Career${draft.relegation ? ', relegation on' : ''}`}{draft.start === 'draft' ? ' · Draft (this squad will be replaced by Premier League players: the only history data)' : ''} · Slot {draft.slot}</span>
        </div>
        <div className={`picker ${club ? 'with-preview' : ''}`}>
          <div className="club-grid">
            {clubs.map((c) => (
              <button key={c.id} className={`club-card ${selected === c.id ? 'selected' : ''}`} onClick={() => setSelected(c.id)}>
                <div className="club-card-top">
                  <Badge src={c.badge} name={c.shortName} clubId={c.id} size={44} />
                  <Kit clubId={c.id} shortName={c.shortName} size={36} />
                </div>
                <div className="club-card-name">{c.shortName}</div>
                <Stars value={starsFor(c.reputation)} />
                <div className="club-card-meta">
                  <span className="muted small">Budget</span>
                  <span className="strong">{money(c.budget)}</span>
                </div>
              </button>
            ))}
          </div>

          {club && (
            <aside className="panel preview">
              <div className="preview-head">
                <Badge src={club.badge} name={club.shortName} clubId={club.id} size={56} />
                <div>
                  <h3>{club.name}</h3>
                  <div className="muted small">{club.stadium}{club.stadiumSeats ? ` · ${club.stadiumSeats.toLocaleString()} seats` : ''}</div>
                  <div className="preview-stats">
                    <span><Stars value={starsFor(club.reputation)} /> {club.reputation.toFixed(1)}</span>
                    <span>Budget <b>{money(club.budget)}</b></span>
                    <span>Board expects <b>{ordinal(repRank.get(club.id) ?? 10)}</b></span>
                  </div>
                </div>
                <Kit clubId={club.id} shortName={club.shortName} size={64} />
              </div>
              <div className="preview-squad">
                {GROUPS.map((g) => (
                  <div key={g}>
                    <div className="group-label">{GROUP_LABEL[g]}</div>
                    {squad.filter((p) => p.pos === g).map((p) => (
                      <div key={p.id} className="mini-player">
                        <PlayerPhoto src={p.img} name={p.name} size={30} />
                        <span className="grow">{p.name}</span>
                        <span className="muted small">{SUB_SHORT[p.sub]} · {p.age}</span>
                        <span className={`ovr ${ratingClass(p.ovr)}`}>{p.ovr}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <button
                className="btn primary big full"
                disabled={starting}
                onClick={async () => {
                  setStarting(true);
                  await startNewGame(club.id);
                  navigate(draft.start === 'draft' ? '/draft' : '/hub');
                }}
              >
                {starting ? 'Setting up…' : draft.start === 'draft' ? `Draft a new XI for ${club.shortName}` : `Manage ${club.shortName}`}
              </button>
            </aside>
          )}
        </div>
      </div>
    </Layout>
  );
}
