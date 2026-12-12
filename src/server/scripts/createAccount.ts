import 'dotenv/config';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminFirestore } from '../firebaseAdmin.ts';

/**
 * Crea (o actualiza) una cuenta de Chronos con el Admin SDK. Reemplaza el antiguo
 * "bootstrap" del navegador que tenía la contraseña del admin escrita en el código.
 *
 * Uso:
 *   npm run create-account -- --username admin --role ADMIN --name "Administrador" --pin 123456
 *   npm run create-account -- --username kiosco1 --role KIOSK --name "Kiosco recepción" --pin 654321
 *
 * Si la cuenta ya existe, se actualiza su PIN, rol y nombre.
 */

const ROLES = ['ADMIN', 'EMPLOYEE', 'KIOSK'] as const;
type Role = (typeof ROLES)[number];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const username = arg('username')?.toLowerCase().trim();
  const role = (arg('role')?.toUpperCase() ?? 'EMPLOYEE') as Role;
  const name = arg('name')?.trim() || username;
  const pin = arg('pin')?.trim();

  if (!username || !/^[a-z0-9._-]{1,64}$/.test(username)) throw new Error('--username inválido (a-z, 0-9, . _ -).');
  if (!ROLES.includes(role)) throw new Error(`--role debe ser uno de: ${ROLES.join(', ')}`);
  if (!pin || !/^\d{6}$/.test(pin)) throw new Error('--pin debe tener exactamente 6 dígitos.');
  if (/^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321' || pin === '121517') {
    throw new Error('Elige un PIN menos predecible.');
  }

  const email = `${username}@chronosabc.com`;
  const auth = getAdminAuth();
  let uid: string;
  try {
    const existing = await auth.getUserByEmail(email);
    uid = existing.uid;
    await auth.updateUser(uid, { password: pin, disabled: false });
    await auth.revokeRefreshTokens(uid);
    console.log(`Cuenta existente actualizada: ${email} (${uid})`);
  } catch (err: any) {
    if (err?.code !== 'auth/user-not-found') throw err;
    const created = await auth.createUser({ email, password: pin });
    uid = created.uid;
    console.log(`Cuenta creada: ${email} (${uid})`);
  }

  const ref = getAdminFirestore().collection('users').doc(uid);
  const snap = await ref.get();
  await ref.set(
    {
      username,
      role,
      name,
      isActive: true,
      hasBiometric: snap.data()?.hasBiometric ?? false,
      createdAt: snap.data()?.createdAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  console.log(`Perfil users/${uid} con rol ${role} listo.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('[create-account]', err instanceof Error ? err.message : err);
  process.exit(1);
});
