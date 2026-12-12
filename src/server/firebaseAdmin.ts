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

/** Error lanzado cuando el servidor no tiene credenciales de Google/Firebase válidas. */
export class MissingCredentialsError extends Error {
  readonly statusCode = 503;
  constructor(cause?: unknown) {
    const detail = cause instanceof Error ? ` Detalle: ${cause.message}` : "";
    super(
      "El servidor no tiene credenciales de Google configuradas. Define FIREBASE_SERVICE_ACCOUNT_JSON, " +
        "FIREBASE_SERVICE_ACCOUNT_PATH o GOOGLE_APPLICATION_CREDENTIALS." +
        detail,
    );
    this.name = "MissingCredentialsError";
  }
}

let credentialsVerified = false;

/**
 * Comprueba que las credenciales funcionan obteniendo un access token.
 * Firestore crea su cliente gRPC en segundo plano: si no hay credenciales, ese fallo
 * ocurre en una promesa que nadie espera y tumba el proceso. Llamar a esta función
 * antes de usar Firestore convierte ese fallo en un error normal que se puede capturar.
 */
export async function ensureAdminCredentials(): Promise<void> {
  if (credentialsVerified) return;
  try {
    const credential = getAdminApp().options.credential;
    if (!credential) throw new Error("La app de Firebase Admin no tiene credencial.");
    await credential.getAccessToken();
    credentialsVerified = true;
  } catch (error) {
    throw new MissingCredentialsError(error);
  }
}

export function getAdminFirestore() {
  return getFirestore(getAdminApp(), DATABASE_ID);
}

export function getAdminAuth() {
  return getAuth(getAdminApp());
}
