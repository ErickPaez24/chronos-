import { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './lib/AuthProvider';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Kiosco from './pages/Kiosco';
import LectorAutomatico from './pages/LectorAutomatico';
import { RequireAdmin, RequireKiosk } from './components/RouteGuards';

function App() {
  useEffect(() => {
    const theme = localStorage.getItem('theme');
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    }
  }, []);

  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/" element={<Login />} />
          <Route path="/dashboard" element={<RequireAdmin><Dashboard /></RequireAdmin>} />
          {/* Kiosco = solo huella (lector USB 2Connect), sin teclado ni pantalla. */}
          <Route path="/kiosco" element={<RequireKiosk><LectorAutomatico /></RequireKiosk>} />
          {/* Kiosco anterior (usuario + huella/PIN), para quien no tiene huella registrada. */}
          <Route path="/kiosco-usuario" element={<RequireKiosk><Kiosco /></RequireKiosk>} />
          <Route path="/lector" element={<RequireKiosk><LectorAutomatico /></RequireKiosk>} />
        </Routes>
      </Router>
    </AuthProvider>
  );
}

export default App;
