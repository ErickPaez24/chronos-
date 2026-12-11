import { auth } from './firebase';

/** fetch a la API del servidor con el ID token de Firebase del usuario actual. */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await auth.currentUser?.getIdToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}
