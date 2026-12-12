import type { Express, Request, Response } from "express";
import { requireAdmin } from "./auth/requireAuth.ts";
import { isSmtpConfigured } from "./config/reportEnv.ts";
import { MissingCredentialsError } from "./firebaseAdmin.ts";
import { getReportSchedulerStatus, startReportScheduler } from "./reportScheduler.ts";
import { sendDailyAttendanceReport } from "./services/attendanceReportService.ts";

export function registerReportRoutes(app: Express): void {
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      smtpConfigured: isSmtpConfigured(),
      scheduler: getReportSchedulerStatus(),
    });
  });

  app.post("/api/send-attendance-report", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const payload = await sendDailyAttendanceReport();
      res.json({
        ok: true,
        message: "Reporte de puntualidad enviado correctamente.",
        summary: payload.summary,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error desconocido";
      console.error("[POST /api/send-attendance-report]", message);
      const status = error instanceof MissingCredentialsError ? error.statusCode : 500;
      res.status(status).json({ ok: false, error: message });
    }
  });
}

export function bootstrapAttendanceReports(): void {
  try {
    startReportScheduler();
  } catch (error) {
    console.error("[reportScheduler] No se pudo iniciar:", error);
  }
}
