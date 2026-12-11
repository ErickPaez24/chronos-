// Pruebas de las reglas de Firestore (emulador). Ejecutar: npm run test:rules (requiere Java).
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, setDoc, addDoc, collection, getDocs, query, where, serverTimestamp, Timestamp } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'demo-chronos',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
});
const t = Timestamp.now();
const base = (o) => ({ username: 'x', role: 'EMPLOYEE', name: 'X', isActive: true, hasBiometric: false, createdAt: t, updatedAt: t, ...o });
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'users/admin1'), base({ username: 'admin', role: 'ADMIN' }));
  await setDoc(doc(db, 'users/kiosk1'), base({ username: 'kiosco', role: 'KIOSK' }));
  await setDoc(doc(db, 'users/emp1'), base({ username: 'emp1', usbFingerprint: 'TPL' }));
  await setDoc(doc(db, 'users/emp2'), base({ username: 'emp2' }));
  await setDoc(doc(db, 'users/oldadmin'), base({ username: 'oldadmin', role: 'ADMIN', isActive: false }));
  await setDoc(doc(db, 'ponches/p1'), { userId: 'emp1', type: 'ENTRADA', timestamp: t });
});
const anon = env.unauthenticatedContext().firestore();
const admin = env.authenticatedContext('admin1').firestore();
const kiosk = env.authenticatedContext('kiosk1').firestore();
const emp1 = env.authenticatedContext('emp1').firestore();
const fakeAdminEmail = env.authenticatedContext('evil', { email: 'admin@chronosabc.com' }).firestore();
const inactiveAdmin = env.authenticatedContext('oldadmin').firestore();
const punch = (uid) => ({ userId: uid, type: 'ENTRADA', timestamp: serverTimestamp() });

const cases = [
  ['anon cannot list users', () => assertFails(getDocs(collection(anon, 'users')))],
  ['anon cannot get user', () => assertFails(getDoc(doc(anon, 'users/emp1')))],
  ['anon cannot read ponches', () => assertFails(getDocs(collection(anon, 'ponches')))],
  ['anon cannot create ponche', () => assertFails(addDoc(collection(anon, 'ponches'), punch('emp1')))],
  ['employee cannot list users', () => assertFails(getDocs(collection(emp1, 'users')))],
  ['employee can get own profile', () => assertSucceeds(getDoc(doc(emp1, 'users/emp1')))],
  ['employee cannot get other profile', () => assertFails(getDoc(doc(emp1, 'users/emp2')))],
  ['employee cannot self-promote to ADMIN', () => assertFails(setDoc(doc(emp1, 'users/emp1'), { role: 'ADMIN' }, { merge: true }))],
  ['employee can set own hasBiometric', () => assertSucceeds(setDoc(doc(emp1, 'users/emp1'), { hasBiometric: true }, { merge: true }))],
  ['employee can punch for self', () => assertSucceeds(addDoc(collection(emp1, 'ponches'), punch('emp1')))],
  ['employee cannot punch for other', () => assertFails(addDoc(collection(emp1, 'ponches'), punch('emp2')))],
  ['employee reads own ponches', () => assertSucceeds(getDocs(query(collection(emp1, 'ponches'), where('userId', '==', 'emp1'))))],
  ['employee cannot read all ponches', () => assertFails(getDocs(collection(emp1, 'ponches')))],
  ['kiosk can list users', () => assertSucceeds(getDocs(collection(kiosk, 'users')))],
  ['kiosk can read ponches', () => assertSucceeds(getDocs(collection(kiosk, 'ponches')))],
  ['kiosk can punch for employee', () => assertSucceeds(addDoc(collection(kiosk, 'ponches'), punch('emp2')))],
  ['kiosk cannot punch for nonexistent user', () => assertFails(addDoc(collection(kiosk, 'ponches'), punch('ghost')))],
  ['kiosk cannot edit users', () => assertFails(setDoc(doc(kiosk, 'users/emp2'), { isActive: false }, { merge: true }))],
  ['kiosk cannot backdate ponche', () => assertFails(addDoc(collection(kiosk, 'ponches'), { userId: 'emp2', type: 'ENTRADA', timestamp: Timestamp.fromMillis(0) }))],
  ['admin can list users', () => assertSucceeds(getDocs(collection(admin, 'users')))],
  ['admin can create user', () => assertSucceeds(setDoc(doc(admin, 'users/emp3'), base({ username: 'emp3', createdAt: serverTimestamp(), updatedAt: serverTimestamp() })))],
  ['admin can deactivate user', () => assertSucceeds(setDoc(doc(admin, 'users/emp2'), { isActive: false, updatedAt: serverTimestamp() }, { merge: true }))],
  ['admin cannot set invalid role', () => assertFails(setDoc(doc(admin, 'users/emp1'), { role: 'ROOT' }, { merge: true }))],
  ['admin@chronosabc.com email alone is not admin', () => assertFails(getDocs(collection(fakeAdminEmail, 'users')))],
  ['inactive admin loses access', () => assertFails(getDocs(collection(inactiveAdmin, 'users')))],
  ['ponches immutable', () => assertFails(setDoc(doc(admin, 'ponches/p1'), { type: 'SALIDA' }, { merge: true }))],
];
let fail = 0;
for (const [name, fn] of cases) {
  try { await fn(); console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, e.message?.slice(0, 200)); }
}
await env.cleanup();
console.log(`${cases.length - fail}/${cases.length} passed`);
process.exit(fail ? 1 : 0);
