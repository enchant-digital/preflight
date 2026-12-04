import { useEffect, useMemo } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { startStardust } from './lib/stardust';
import { demoSession, teamSession } from './lib/api';
import Shell from './components/Shell';
import SignIn from './pages/SignIn';
import Mission from './pages/Mission';
import Canvas from './pages/Canvas';
import Guest from './pages/Guest';
import ClientFolder from './pages/ClientFolder';
import './access.css';

function RequireTeam({ children }: { children: React.ReactNode }) {
  const { session, loading, isTeam } = useAuth();
  if (loading) return null;
  if (!session || !isTeam) return <Navigate to="/signin" replace />;
  return <>{children}</>;
}
function TeamFlight() {
  const { flightId = '' } = useParams(); const { name } = useAuth();
  const s = useMemo(() => teamSession(flightId, name), [flightId, name]);
  return <Canvas session={s} />;
}

function Demo() { const s = useMemo(() => demoSession('You'), []); return <Canvas session={s} />; }

export default function App() {
  useEffect(() => startStardust(), []);
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/signin" element={<SignIn />} />
          <Route path="/f/:slug" element={<Guest />} />
          <Route path="/c/:slug" element={<ClientFolder />} />
          <Route path="/demo" element={<Demo />} />
          <Route path="/flights/:flightId" element={<RequireTeam><TeamFlight /></RequireTeam>} />
          <Route path="/" element={<RequireTeam><Shell><Mission /></Shell></RequireTeam>} />
          <Route path="/activity" element={<RequireTeam><Shell><Mission view="activity" /></Shell></RequireTeam>} />
          <Route path="/archive" element={<RequireTeam><Shell><Mission view="archive" /></Shell></RequireTeam>} />
          <Route path="/clients/:clientId" element={<RequireTeam><Shell><Mission view="client" /></Shell></RequireTeam>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
