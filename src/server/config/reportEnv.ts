export const DEFAULT_REPORT_CRON_SCHEDULES = [
  "15 8 * * 1-5",  // Lunes a Viernes 8:15 AM
  "0 18 * * 1-5",  // Lunes a Viernes 6:00 PM
  "15 9 * * 6",    // Sábados 9:15 AM
  "15 13 * * 6",   // Sábados 1:15 PM
] as const;

export function getReportTimezone(): string {
  return process.env.REPORT_TIMEZONE?.trim() || "America/Santo_Domingo";
}

export function getPunctualTimeLimit(): string {
  return process.env.PUNCTUAL_TIME_LIMIT?.trim() || "08:07";
}

export function getSaturdayPunctualTimeLimit(): string {
  return process.env.SATURDAY_PUNCTUAL_TIME_LIMIT?.trim() || "09:07";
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

export function getReportCronSchedules(): string[] {
  const raw = process.env.REPORT_CRON_SCHEDULE?.trim();
  if (!raw) return [...DEFAULT_REPORT_CRON_SCHEDULES];
  return raw
    .split(/[;|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getCronExpression(): string {
  return getReportCronSchedules().join(" | ");
}

export function isInternalSchedulerDisabled(): boolean {
  return process.env.DISABLE_INTERNAL_SCHEDULER?.trim().toLowerCase() === "true";
}
