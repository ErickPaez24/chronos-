/**
 * PIN universal temporal: toda la validación ocurre en el servidor
 * (/api/auth/custom-token). El navegador ya no conoce el PIN ni la fecha.
 */
export async function fetchMasterPinActive(): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/master-pin-status');
    if (!res.ok) return false;
    const body = (await res.json()) as { activeToday?: boolean };
    return body.activeToday === true;
  } catch {
    return false;
  }
}

/** Devuelve un custom token si el servidor acepta el PIN universal para ese usuario; si no, null. */
export async function requestMasterPinToken(username: string, pin: string): Promise<string | null> {
  try {
    const res = await fetch('/api/auth/custom-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.toLowerCase().trim(), pin }),
    });
    const body = (await res.json()) as { ok?: boolean; token?: string };
    return body.ok && body.token ? body.token : null;
  } catch {
    return null;
  }
}
