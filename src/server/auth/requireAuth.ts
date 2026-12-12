import type { NextFunction, Request, Response } from "express";
import { ensureAdminCredentials, getAdminAuth, getAdminFirestore, MissingCredentialsError } from "../firebaseAdmin.ts";

export type AppRole = "ADMIN" | "EMPLOYEE" | "KIOSK";

export interface AuthedRequest extends Request {
  authUser?: { uid: string; role: AppRole; username?: string };
}

/**
 * Verifica el ID token de Firebase (header `Authorization: Bearer <token>`)
 * y que el usuario exista en Firestore, esté activo y tenga uno de los roles permitidos.
 */
export function requireRole(...roles: AppRole[]) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization || "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) {
      res.status(401).json({ ok: false, error: "Sesión requerida." });
      return;
    }
    try {
      await ensureAdminCredentials();
      const decoded = await getAdminAuth().verifyIdToken(match[1]!, true);
      const snap = await getAdminFirestore().collection("users").doc(decoded.uid).get();
      const data = snap.data();
      const role = data?.role as AppRole | undefined;
      if (!snap.exists || data?.isActive === false || !role || !roles.includes(role)) {
        res.status(403).json({ ok: false, error: "No autorizado." });
        return;
      }
      req.authUser = { uid: decoded.uid, role, username: data?.username };
      next();
    } catch (err) {
      if (err instanceof MissingCredentialsError) {
        res.status(err.statusCode).json({ ok: false, error: err.message });
        return;
      }
      console.warn("[auth] token inválido:", err instanceof Error ? err.message : err);
      res.status(401).json({ ok: false, error: "Sesión inválida o expirada." });
    }
  };
}

export const requireAdmin = requireRole("ADMIN");
