import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ClubPicker } from './screens/ClubPicker';
import { Hub } from './screens/Hub';
import { MainMenu } from './screens/MainMenu';
import { MatchScreen } from './screens/MatchScreen';
import { NewGame } from './screens/NewGame';
import { Draft } from './screens/Draft';
import { Europe } from './screens/Europe';
import { Leagues } from './screens/Leagues';
import { Settings } from './screens/Settings';
import { PlayerPage } from './screens/PlayerPage';
import { ClubPage } from './screens/ClubPage';
import { ManagerPage } from './screens/ManagerPage';
import { Finances } from './screens/Finances';
import { Records } from './screens/Records';
import { Scouting } from './screens/Scouting';
import { Cups } from './screens/Cups';
import { Rollover } from './screens/Rollover';
import { Sacked } from './screens/Sacked';
import { SeasonEnd } from './screens/SeasonEnd';
import { SquadTactics } from './screens/SquadTactics';
import { Transfers } from './screens/Transfers';

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>
      <Routes>
        <Route path="/" element={<MainMenu />} />
        <Route path="/new" element={<NewGame />} />
        <Route path="/new/club" element={<ClubPicker />} />
        <Route path="/hub" element={<Hub />} />
        <Route path="/squad" element={<SquadTactics />} />
        <Route path="/match" element={<MatchScreen />} />
        <Route path="/transfers" element={<Transfers />} />
        <Route path="/season-end" element={<SeasonEnd />} />
        <Route path="/rollover" element={<Rollover />} />
        <Route path="/sacked" element={<Sacked />} />
        <Route path="/draft" element={<Draft />} />
        <Route path="/europe" element={<Europe />} />
        <Route path="/leagues" element={<Leagues />} />
        <Route path="/leagues/:id" element={<Leagues />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/player/:id" element={<PlayerPage />} />
        <Route path="/club/:id" element={<ClubPage />} />
        <Route path="/manager/:id" element={<ManagerPage />} />
        <Route path="/finances" element={<Finances />} />
        <Route path="/scouting" element={<Scouting />} />
        <Route path="/cups" element={<Cups />} />
        <Route path="/records" element={<Records />} />
        <Route path="/manager" element={<Records />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
