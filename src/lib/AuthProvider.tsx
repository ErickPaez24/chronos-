import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';

export type AppRole = 'ADMIN' | 'EMPLOYEE' | 'KIOSK';

interface AuthContextType {
  user: User | null;
  userData: any | null;
  role: AppRole | null;
  /** true mientras Firebase resuelve la sesión o se carga el perfil del usuario. */
  loading: boolean;
  /** Error al cargar el perfil (p. ej. reglas de Firestore o sin conexión). */
  profileError: string | null;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  userData: null,
  role: null,
  loading: true,
  profileError: null,
});

/**
 * Sesión de Firebase + perfil en Firestore (users/{uid}).
 *
 * Antes este componente creaba/iniciaba sesión con una cuenta admin cuya contraseña
 * estaba escrita en el código del navegador. Eso se eliminó: las cuentas ADMIN y KIOSK
 * se crean con `npm run create-account` (Admin SDK, en el servidor).
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userData, setUserData] = useState<any | null>(null);
  const [profileUid, setProfileUid] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    let current = 0;
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const run = ++current;
      setUser(currentUser);
      setUserData(null);
      setProfileError(null);
      setProfileUid(null);
      setAuthReady(true);
      if (!currentUser) return;
      try {
        const snap = await getDoc(doc(db, 'users', currentUser.uid));
        if (run !== current) return;
        const data = snap.exists() ? snap.data() : null;
        if (!data || data.isActive === false) {
          // Cuenta sin perfil o desactivada: no se le permite mantener la sesión.
          setProfileError(data ? 'Tu cuenta está inactiva.' : 'Tu cuenta no tiene perfil en Chronos.');
          await signOut(auth);
          return;
        }
        setUserData(data);
      } catch (error) {
        if (run !== current) return;
        console.error('[auth] No se pudo cargar el perfil:', error);
        setProfileError('No se pudo cargar tu perfil. Revisa la conexión e intenta de nuevo.');
      } finally {
        if (run === current) setProfileUid(currentUser.uid);
      }
    });
    return () => unsubscribe();
  }, []);

  const loading = !authReady || (!!user && profileUid !== user.uid);
  const role = (userData?.role as AppRole | undefined) ?? null;

  return (
    <AuthContext.Provider value={{ user, userData, role, loading, profileError }}>
      {authReady ? children : <FullScreenSpinner />}
    </AuthContext.Provider>
  );
}

export function FullScreenSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50">
      <div className="w-10 h-10 rounded-full border-4 border-indigo-200 border-t-indigo-600 animate-spin" />
    </div>
  );
}

export const useAuth = () => useContext(AuthContext);
