import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { Lock, LogOut, ShieldAlert, User } from 'lucide-react';
import { auth } from '../lib/firebase';
import { FullScreenSpinner, useAuth } from '../lib/AuthProvider';

/** Solo administradores. KIOSK va al kiosco; otros roles ven un aviso. */
export function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { user, role, loading } = useAuth();
  if (loading) return <FullScreenSpinner />;
  if (!user) return <Navigate to="/" replace />;
  if (role === 'ADMIN') return <>{children}</>;
  if (role === 'KIOSK') return <Navigate to="/kiosco" replace />;
  return (
    <Notice
      title="Acceso solo para administradores"
      text="Tu cuenta no tiene permisos para ver el panel. Registra tus entradas y salidas en el kiosco."
    />
  );
}

/**
 * Pantallas del kiosco. Requieren una sesión con una cuenta de rol KIOSK
 * (se crea con `npm run create-account -- --role KIOSK ...`). Sin ella, Firestore
 * ya no permite leer empleados ni registrar ponches.
 */
export function RequireKiosk({ children }: { children: React.ReactNode }) {
  const { user, role, loading } = useAuth();
  if (loading) return <FullScreenSpinner />;
  if (user && role === 'KIOSK') return <>{children}</>;
  if (user) {
    return (
      <Notice
        title="Esta sesión no es de kiosco"
        text="El kiosco debe usarse con la cuenta de kiosco. Cierra sesión e inicia con esa cuenta en este equipo."
      />
    );
  }
  return <KioskActivation />;
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 p-6">
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-sm p-8 max-w-md text-center">
        <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto mb-3" />
        <h1 className="text-xl font-semibold text-neutral-900">{title}</h1>
        <p className="text-neutral-500 mt-2">{text}</p>
        <button
          onClick={() => void signOut(auth)}
          className="mt-6 inline-flex items-center px-4 py-2 bg-neutral-900 text-white rounded-lg text-sm font-medium"
        >
          <LogOut className="w-4 h-4 mr-2" /> Cerrar sesión
        </button>
      </div>
    </div>
  );
}

function KioskActivation() {
  const { profileError } = useAuth();
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signInWithEmailAndPassword(auth, `${username.trim().toLowerCase()}@chronosabc.com`, pin);
    } catch {
      setError('Usuario o PIN del kiosco incorrectos.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-950 text-white p-6">
      <form onSubmit={submit} className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-2xl p-8 space-y-4">
        <div className="text-center">
          <h1 className="text-2xl font-semibold">Activar kiosco</h1>
          <p className="text-neutral-400 text-sm mt-1">
            Inicia sesión una vez con la cuenta de kiosco de este equipo. La sesión queda guardada.
          </p>
        </div>
        <div className="relative">
          <User className="w-5 h-5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Usuario del kiosco"
            className="w-full pl-10 pr-3 py-3 bg-neutral-950 border border-neutral-700 rounded-xl outline-none focus:border-indigo-500"
            required
          />
        </div>
        <div className="relative">
          <Lock className="w-5 h-5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="PIN"
            className="w-full pl-10 pr-3 py-3 bg-neutral-950 border border-neutral-700 rounded-xl outline-none focus:border-indigo-500 tracking-widest"
            required
          />
        </div>
        {(error || profileError) && <p className="text-rose-400 text-sm">{error || profileError}</p>}
        <button
          type="submit"
          disabled={busy || pin.length !== 6 || !username}
          className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-xl font-medium"
        >
          {busy ? 'Activando…' : 'Activar'}
        </button>
      </form>
    </div>
  );
}
