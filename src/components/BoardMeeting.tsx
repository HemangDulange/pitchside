// The mid-season board meeting (business.ts): the board's view of the money and the results, and
// one choice: ask for an emergency transfer boost, or thank them and leave.
import { useState } from 'react';
import { answerBoardMeeting, boardMeetingText } from '../engine/business';
import { eur } from '../engine/finances';
import type { GameState } from '../engine/types';
import { useStore } from '../store/gameStore';

export function BoardMeetingModal({ game }: { game: GameState }) {
  const mutate = useStore((s) => s.mutate);
  const save = useStore((s) => s.save);
  const [reply, setReply] = useState<string | null>(null);
  const m = game.boardMeeting;
  if (!m || m.season !== game.season || (m.status !== 'pending' && !reply)) return null;
  const t = boardMeetingText(game);
  const answer = (ask: boolean) => {
    let out = '';
    mutate((g) => { out = answerBoardMeeting(g, ask); });
    setReply(out);
    void save();
  };
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label="Board meeting">
      <div className="modal">
        <h3>Board meeting</h3>
        <p className="small">Halfway through the season, the board has its view.</p>
        <p className={`small ${t.onCourse ? 'good-text' : 'bad-text'}`}>{t.money}</p>
        <p className="small">{t.results}</p>
        {reply ? (
          <>
            <div className="alert">{reply}</div>
            <div className="row gap"><button className="btn primary" onClick={() => setReply(null)}>Back to work</button></div>
          </>
        ) : (
          <>
            <p className="muted tiny">
              An emergency boost would be {eur(m.boost)} more for transfers. The board only agrees when the finances are on course, and
              in return they expect one place higher in the league.
            </p>
            <div className="row gap">
              <button className="btn primary" onClick={() => answer(true)}>Ask for an emergency transfer boost</button>
              <button className="btn" onClick={() => answer(false)}>Thank them and leave</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
