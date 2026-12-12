import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cert, getApps, initializeApp, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID?.trim() || "ai-studio-70226889-530b-4929-a655-5b3dffe66368";

function parseServiceAccount(raw: string, source: string): object {
  try {
    return JSON.parse(raw) as object;
  } catch {
    throw new Error(
      `[firebaseAdmin] ${source} no contiene un JSON válido de cuenta de servicio. ` +
        "Descarga la clave en Firebase Console > Configuración del proyecto > Cuentas de servicio.",
    );
  }
}

function loadCredential() {
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (json) return cert(parseServiceAccount(json, "FIREBASE_SERVICE_ACCOUNT_JSON"));
  const path = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
  if (path) {
    let raw: string;
    try {
      raw = readFileSync(resolve(path), "utf8");
    } catch {
      throw new Error(
        `[firebaseAdmin] No se encontró el archivo de cuenta de servicio en FIREBASE_SERVICE_ACCOUNT_PATH (${path}).`,
      );
    }
    return cert(parseServiceAccount(raw, "FIREBASE_SERVICE_ACCOUNT_PATH"));
  }
  // En Cloud Run / GCP usa la cuenta de servicio del entorno.
  return applicationDefault();
}

export function getAdminApp() {
  if (getApps().length) return getApps()[0]!;
  return initializeApp({
    credential: loadCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID || "gen-lang-client-0801522147",
  });
}

export function getAdminFirestore() {
  return getFirestore(getAdminApp(), DATABASE_ID);
}

export function getAdminAuth() {
  return getAuth(getAdminApp());
}
