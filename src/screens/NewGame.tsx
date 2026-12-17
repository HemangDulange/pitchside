import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { DIFFICULTY } from '../engine/config';
import { LEAGUE_INFO, TOP_LEAGUES } from '../engine/leagues';
import type { BoardPatience } from '../engine/types';
import { useStore } from '../store/gameStore';
import { SLOTS, listSaves } from '../store/saves';
import type { SaveMeta, Slot } from '../store/saves';

function Choice<T extends string | boolean>({
  value, current, onPick, title, desc, disabled, tag,
}: {
  value: T; current: T; onPick: (v: T) => void; title: string; desc: string; disabled?: boolean; tag?: string;
}) {
  return (
    <button
      type="button"
      className={`choice ${current === value ? 'selected' : ''} ${disabled ? 'disabled' : ''}`}
      onClick={() => !disabled && onPick(value)}
      disabled={disabled}
    >
      <div className="choice-title">
        {title} {tag && <span className="tag">{tag}</span>}
      </div>
      <div className="muted small">{desc}</div>
    </button>
  );
}

export function NewGame() {
  const navigate = useNavigate();
  const draft = useStore((s) => s.draft);
  const setDraft = useStore((s) => s.setDraft);
  const [saves, setSaves] = useState<Record<Slot, SaveMeta | null> | null>(null);
  const data = useStore((s) => s.data);
  const loadData = useStore((s) => s.loadData);
  useEffect(() => { void loadData(); }, [loadData]);
  const clubsIn = (lg: string) => data?.clubs.filter((c) => c.league === lg).length ?? (lg === 'GB1' || lg === 'ES1' || lg === 'IT1' ? 20 : 18);
  const games = (clubsIn(draft.league) - 1) * 2;
  const pool = LEAGUE_INFO[draft.league].pool;
  const poolClubs = data && pool ? data.clubs.filter((c) => c.league === pool).map((c) => c.shortName) : [];

  useEffect(() => {
    void listSaves().then(setSaves);
  }, []);

  return (
    <Layout bare>
      <div className="page narrow">
        <div className="page-head">
          <button className="btn ghost small" onClick={() => navigate('/')}>← Back</button>
          <h2>New game</h2>
        </div>

        <section className="panel">
          <h3>League</h3>
          <div className="choices three">
            {TOP_LEAGUES.map((lg) => (
              <Choice key={lg} value={lg} current={draft.league} onPick={(v) => setDraft({ league: v })}
                title={LEAGUE_INFO[lg].name} tag={lg === 'GB1' ? 'Default' : undefined}
                desc={`${LEAGUE_INFO[lg].country} · ${clubsIn(lg)} clubs, ${(clubsIn(lg) - 1) * 2} rounds${clubsIn(lg) === 18 ? ' with a winter break' : ''}`} />
            ))}
          </div>
        </section>

        <section className="panel">
          <h3>Mode</h3>
          <div className="choices">
            <Choice value="career" current={draft.mode} onPick={(v) => setDraft({ mode: v })}
              title="Career" desc="Multi-season. Players age, youth come through, contracts run down." />
            <Choice value="single" current={draft.mode} onPick={(v) => setDraft({ mode: v })}
              title="Single Season" tag={`${games}-0 Challenge`} desc={`One season. Can you win all ${games}?`} />
          </div>
        </section>

        <section className="panel">
          <h3>Start</h3>
          <div className="choices">
            <Choice value="existing" current={draft.start} onPick={(v) => setDraft({ start: v })}
              title="Existing club" desc={`Take over a real ${LEAGUE_INFO[draft.league].name} squad.`} />
            <Choice value="draft" current={draft.start} onPick={(v) => setDraft({ start: v })}
              title="Draft" desc={`Spin historic Premier League squads (2012/13 to 2025/26) and draft an XI, one pick per spin.${draft.league !== 'GB1' ? ` The draft only has Premier League history, so your ${LEAGUE_INFO[draft.league].name} club gets a drafted XI of PL players.` : ''}`} />
          </div>
        </section>

        {draft.mode === 'career' && (
          <section className="panel">
            <h3>Relegation</h3>
            <div className="choices">
              <Choice value={false} current={draft.relegation} onPick={(v) => setDraft({ relegation: v })}
                title="Off" tag="Default" desc="Closed league: the same 20 clubs every season." />
              <Choice value={true} current={draft.relegation} onPick={(v) => setDraft({ relegation: v })}
                title="On" desc={`The bottom clubs go down (relegation play-offs in Germany, France, the Netherlands and Portugal); clubs from the ${LEAGUE_INFO[draft.league].name} pool${poolClubs.length ? ` (${poolClubs.join(', ')})` : ''} come up. Finish in the relegation places and you're sacked. Every one of the seven leagues swaps clubs with its own pool of recently relegated sides.`} />
            </div>
          </section>
        )}

        <section className="panel">
          <h3>Difficulty</h3>
          <div className="group-label">Board patience</div>
          <div className="choices three">
            <Choice value="relaxed" current={draft.difficulty.patience} onPick={(v: BoardPatience) => setDraft({ difficulty: { ...draft.difficulty, patience: v } })}
              title="Relaxed" desc={`The board accepts finishing up to ${DIFFICULTY.patience.relaxed.met} places below its target. Only relegation gets you sacked, and job offers afterwards are a little better.`} />
            <Choice value="normal" current={draft.difficulty.patience} onPick={(v: BoardPatience) => setDraft({ difficulty: { ...draft.difficulty, patience: v } })}
              title="Normal" tag="Default" desc={`Up to ${DIFFICULTY.patience.normal.met} places below target is acceptable. Only relegation gets you sacked.`} />
            <Choice value="ruthless" current={draft.difficulty.patience} onPick={(v: BoardPatience) => setDraft({ difficulty: { ...draft.difficulty, patience: v } })}
              title="Ruthless" desc={`Only ${DIFFICULTY.patience.ruthless.met} place below target is acceptable. Finish ${DIFFICULTY.patience.ruthless.sackBelowTarget} or more places below it and you're sacked (career).`} />
          </div>
          <div className="group-label">Transfer budget</div>
          <div className="choices three">
            {DIFFICULTY.budgetMultipliers.map((m) => (
              <Choice key={m} value={String(m)} current={String(draft.difficulty.budgetMult)}
                onPick={(v) => setDraft({ difficulty: { ...draft.difficulty, budgetMult: Number(v) } })}
                title={`x${m}`} tag={m === 1 ? 'Default' : undefined}
                desc={m < 1 ? 'Half your club\'s normal budget, every summer too.' : m > 1 ? 'Double your club\'s budget, every summer too.' : 'Your club\'s real budget.'} />
            ))}
          </div>
          <div className="group-label">AI season form</div>
          <div className="choices">
            <Choice value={true} current={draft.difficulty.aiForm} onPick={(v) => setDraft({ difficulty: { ...draft.difficulty, aiForm: v } })}
              title="On" tag="Default" desc="Each AI club has a hidden good or bad season, so the table is less predictable. Your club never has it." />
            <Choice value={false} current={draft.difficulty.aiForm} onPick={(v) => setDraft({ difficulty: { ...draft.difficulty, aiForm: v } })}
              title="Off" desc="AI clubs play exactly to their ratings every season." />
          </div>
        </section>

        <section className="panel">
          <h3>Save slot</h3>
          <div className="choices three">
            {SLOTS.map((s) => (
              <Choice key={s} value={String(s)} current={String(draft.slot)} onPick={(v) => setDraft({ slot: Number(v) as Slot })}
                title={`Slot ${s}`}
                desc={saves?.[s] ? `Overwrites ${saves[s]!.clubName}` : 'Empty'} />
            ))}
          </div>
        </section>

        <div className="actions-right">
          <button className="btn primary big" onClick={() => navigate('/new/club')}>Choose club →</button>
        </div>
      </div>
    </Layout>
  );
}
