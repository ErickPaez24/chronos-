import { timingSafeEqual } from "node:crypto";
import type { Express, Request, Response } from "express";
import { ensureAdminCredentials, getAdminAuth, getAdminFirestore, MissingCredentialsError } from "./firebaseAdmin.ts";
import { rateLimit } from "./auth/rateLimit.ts";

/**
 * PIN universal temporal (opcional).
 *
 * Solo se activa si TEMP_MASTER_PIN (6 dígitos) y TEMP_MASTER_PIN_DATE (AAAA-MM-DD)
 * están definidos explícitamente en el servidor. No hay valores por defecto: sin ellos
 * el endpoint queda deshabilitado. Nunca emite tokens para cuentas ADMIN ni KIOSK.
 */
const TIMEZONE = process.env.REPORT_TIMEZONE?.trim() || "America/Santo_Domingo";

function config() {
  const pin = process.env.TEMP_MASTER_PIN?.trim() || "";
  const date = process.env.TEMP_MASTER_PIN_DATE?.trim() || "";
  const valid = /^\d{6}$/.test(pin) && /^\d{4}-\d{2}-\d{2}$/.test(date);
  return { pin, date, valid };
}

function todayInZone(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function isMasterPinDay(): boolean {
  const { date, valid } = config();
  return valid && todayInZone() === date;
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function registerMasterPinRoutes(app: Express) {
  // Solo informa si está activo hoy; nunca devuelve el PIN.
  app.get("/api/auth/master-pin-status", (_req: Request, res: Response) => {
    res.json({ activeToday: isMasterPinDay(), timeZone: TIMEZONE });
  });

  app.post(
    "/api/auth/custom-token",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }),
    async (req: Request, res: Response) => {
      try {
        const username =
          typeof req.body?.username === "string" ? req.body.username.toLowerCase().trim() : "";
        const pin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";

        if (!username || !/^\d{6}$/.test(pin)) {
          res.status(400).json({ ok: false, error: "Usuario y PIN de 6 dígitos requeridos." });
          return;
        }

        const cfg = config();
        if (!isMasterPinDay() || !safeEqual(pin, cfg.pin)) {
          res.status(401).json({ ok: false, error: "PIN universal no disponible." });
          return;
        }

        await ensureAdminCredentials();
        const snap = await getAdminFirestore()
          .collection("users")
          .where("username", "==", username)
          .limit(1)
          .get();

        // Misma respuesta para "no existe", "inactivo" y "rol no permitido" (evita enumerar cuentas).
        const userDoc = snap.empty ? null : snap.docs[0]!;
        const data = userDoc?.data();
        if (!userDoc || data?.isActive === false || data?.role !== "EMPLOYEE") {
          res.status(401).json({ ok: false, error: "PIN universal no disponible para este usuario." });
          return;
        }

        const token = await getAdminAuth().createCustomToken(userDoc.id, { via: "master_pin" });
        console.warn(`[auth] PIN universal: custom token para ${username} (${userDoc.id})`);
        res.json({ ok: true, token, method: "master_pin" });
      } catch (error) {
        if (error instanceof MissingCredentialsError) {
          res.status(error.statusCode).json({ ok: false, error: error.message });
          return;
        }
        console.error("[custom-token]", error instanceof Error ? error.message : error);
        res.status(500).json({ ok: false, error: "Error interno." });
      }
    },
  );
}
