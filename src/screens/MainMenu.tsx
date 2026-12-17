import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { Badge } from '../components/Media';
import { useStore } from '../store/gameStore';
import { SLOTS, deleteSave, exportSlot, listSaves } from '../store/saves';
import type { SaveMeta, Slot } from '../store/saves';
import { seasonLabel } from '../ui/format';

export function MainMenu() {
  const navigate = useNavigate();
  const loadSlot = useStore((s) => s.loadSlot);
  const loadData = useStore((s) => s.loadData);
  const dataError = useStore((s) => s.dataError);
  const data = useStore((s) => s.data);
  const [saves, setSaves] = useState<Record<Slot, SaveMeta | null> | null>(null);
  const [showLoad, setShowLoad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'good' | 'bad'; text: string } | null>(null);
  const importSlot = useRef<Slot>(1);
  const fileInput = useRef<HTMLInputElement>(null);
  const importToSlot = useStore((s) => s.importToSlot);

  useEffect(() => {
    void loadData();
    void listSaves().then(setSaves);
  }, [loadData]);

  const anySave = saves && SLOTS.some((s) => saves[s]);
  const badgeFor = (clubId: number) => data?.clubs.find((c) => c.id === clubId)?.badge ?? null;

  const open = async (slot: Slot) => {
    setBusy(true);
    const ok = await loadSlot(slot);
    setBusy(false);
    if (ok) {
      const g = useStore.getState().game!;
      navigate(g.start === 'draft' && !g.draft ? '/draft' : g.phase === 'sacked' ? '/sacked' : g.phase === 'seasonEnd' || g.phase === 'gameOver' ? '/season-end' : '/hub');
    }
  };

  const startImport = (slot: Slot) => {
    if (saves?.[slot] && !confirm(`Slot ${slot} already has a save (${saves[slot]!.clubName}, ${seasonLabel(saves[slot]!.season)}). Importing will overwrite it. Continue?`)) return;
    importSlot.current = slot;
    fileInput.current?.click();
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      await importToSlot(importSlot.current, await file.text());
      setSaves(await listSaves());
      setNotice({ kind: 'good', text: `Imported ${file.name} into slot ${importSlot.current}.` });
    } catch (err) {
      setNotice({ kind: 'bad', text: `Could not import ${file.name}: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setBusy(false);
    }
  };

  const doExport = async (slot: Slot) => {
    const name = await exportSlot(slot);
    setNotice(name ? { kind: 'good', text: `Downloaded ${name}. Keep it somewhere safe: it is a full backup of slot ${slot}.` } : { kind: 'bad', text: `Slot ${slot} is empty.` });
  };

  return (
    <Layout bare>
      <input ref={fileInput} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={(e) => void onFile(e)} />
      <div className="menu">
        <div className="menu-hero">
          <div className="menu-logo">◆</div>
          <h1>Pitchside</h1>
          <p className="muted">Football management, minus the paperwork.</p>
        </div>
        {dataError && (
          <div className="alert bad">
            Could not load game data: {dataError}
          </div>
        )}
        <div className="menu-buttons">
          <button className="btn primary big" onClick={() => navigate('/new')} disabled={!!dataError}>
            New Game
          </button>
          <button className="btn big" onClick={() => setShowLoad((v) => !v)}>
            {anySave ? 'Load / Backup' : 'Import a save'}
          </button>
        </div>
        {showLoad && notice && <div className={`alert ${notice.kind}`}>{notice.text}</div>}
        {showLoad && saves && (
          <div className="slots">
            {SLOTS.map((slot) => {
              const m = saves[slot];
              return (
                <div key={slot} className={`slot ${m ? '' : 'empty'}`}>
                  <div className="slot-num">Slot {slot}</div>
                  {m ? (
                    <>
                      <div className="slot-club">
                        <Badge src={badgeFor(m.clubId)} name={m.clubName} clubId={m.clubId} size={32} />
                        <div>
                          <div className="strong">{m.clubName}</div>
                          <div className="muted small">
                            {m.mode === 'single' ? '38-0 Challenge' : 'Career'} · {seasonLabel(m.season)} ·{' '}
                            {m.phase === 'preseason' ? 'Pre-season' : m.phase === 'season' ? `Round ${m.round + 1}` : m.phase === 'sacked' ? 'Sacked: job offers waiting' : m.phase === 'gameOver' ? 'Career ended' : 'Season over'}
                          </div>
                          <div className="muted tiny">Saved {new Date(m.savedAt).toLocaleString()}</div>
                        </div>
                      </div>
                      <div className="slot-actions">
                        <button className="btn primary small" disabled={busy} onClick={() => void open(slot)}>Continue</button>
                        <button className="btn small" disabled={busy} onClick={() => void doExport(slot)} title="Download this save as a .json backup file">Export</button>
                        <button className="btn small" disabled={busy} onClick={() => startImport(slot)} title="Load a .json backup into this slot">Import</button>
                        <button
                          className="btn ghost small"
                          onClick={async () => {
                            if (!confirm(`Delete the save in slot ${slot}?`)) return;
                            await deleteSave(slot);
                            setSaves(await listSaves());
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="slot-actions">
                      <span className="muted">Empty</span>
                      <button className="btn small" disabled={busy || !data} onClick={() => startImport(slot)} title="Load a .json backup into this slot">Import</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Layout>
  );
}
