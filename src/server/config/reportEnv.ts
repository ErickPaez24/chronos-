export function getReportTimezone(): string {
  return process.env.REPORT_TIMEZONE?.trim() || "America/Santo_Domingo";
}

export function getPunctualTimeLimit(): string {
  return process.env.PUNCTUAL_TIME_LIMIT?.trim() || "08:07";
}

export function getReportRecipients(): string[] {
  const raw = process.env.REPORT_EMAIL_TO?.trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
}

export function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.replace(/\s+/g, "").trim();
  const port = Number(process.env.SMTP_PORT ?? "465");
  const secure =
    process.env.SMTP_SECURE === undefined
      ? port === 465
      : process.env.SMTP_SECURE === "true";

  return { host, user, pass, port, secure };
}

export function isSmtpConfigured(): boolean {
  const cfg = getSmtpConfig();
  return Boolean(cfg.host && cfg.user && cfg.pass);
}

export type DailyReportSchedule = {
  /** Hora local (HH:mm) en que se envía el correo. También es el corte de ponches. */
  sendTime: string;
  /** Hora límite (HH:mm) para considerar a un empleado puntual. */
  punctualLimit: string;
  /** Etiqueta para el correo, p. ej. "Lunes a viernes". */
  label: string;
};

/**
 * Horario del reporte según el día de la semana local (0 = domingo ... 6 = sábado).
 * - Lunes a viernes: entrada 8:00, puntual hasta 08:07, correo a las 8:17.
 * - Sábado: entrada 9:00, puntual hasta 09:07, correo a las 9:15.
 * - Domingo: no hay reporte.
 */
export function getDailyReportSchedule(weekday: number): DailyReportSchedule | null {
  if (weekday === 0) return null;
  if (weekday === 6) {
    return {
      sendTime: process.env.REPORT_SEND_TIME_SATURDAY?.trim() || "09:15",
      punctualLimit: process.env.PUNCTUAL_TIME_LIMIT_SATURDAY?.trim() || "09:07",
      label: "Sábado",
    };
  }
  return {
    sendTime: process.env.REPORT_SEND_TIME?.trim() || "08:17",
    punctualLimit: getPunctualTimeLimit(),
    label: "Lunes a viernes",
  };
}

/** Expresiones cron (hora local) para el programador interno del servidor. */
export function getCronExpressions(): string[] {
  const toCron = (hhmm: string, days: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return `${m} ${h} * * ${days}`;
  };
  return [
    toCron(getDailyReportSchedule(1)!.sendTime, "1-5"),
    toCron(getDailyReportSchedule(6)!.sendTime, "6"),
  ];
}
