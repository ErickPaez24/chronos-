import cron, { type ScheduledTask } from "node-cron";
import {
  getCronExpression,
  getReportCronSchedules,
  getReportTimezone,
  isInternalSchedulerDisabled,
} from "./config/reportEnv.ts";
import { sendDailyAttendanceReport } from "./services/attendanceReportService.ts";

let scheduledTasks: ScheduledTask[] = [];
let lastRunError: string | null = null;
let lastRunAt: Date | null = null;

export function getReportSchedulerStatus() {
  return {
    running: scheduledTasks.length > 0,
    cron: getCronExpression(),
    lastRunAt: lastRunAt?.toISOString() ?? null,
    lastRunError,
  };
}

async function runScheduledReport(): Promise<void> {
  try {
    await sendDailyAttendanceReport();
    lastRunError = null;
    lastRunAt = new Date();
  } catch (error) {
    lastRunError = error instanceof Error ? error.message : String(error);
    lastRunAt = new Date();
    console.error("[reportScheduler] Error enviando reporte:", lastRunError);
  }
}

export function startReportScheduler(): void {
  if (scheduledTasks.length > 0) return;

  if (isInternalSchedulerDisabled()) {
    console.log("[reportScheduler] Deshabilitado por DISABLE_INTERNAL_SCHEDULER=true");
    return;
  }

  const expressions = getReportCronSchedules();
  const timezone = getReportTimezone();

  for (const expression of expressions) {
    if (!cron.validate(expression)) {
      throw new Error(`Expresión cron inválida: ${expression}`);
    }
  }

  scheduledTasks = expressions.map((expression) =>
    cron.schedule(
      expression,
      () => {
        void runScheduledReport();
      },
      { timezone },
    ),
  );

  console.log(`[reportScheduler] Programado (${timezone}): ${expressions.join(" | ")}`);
}

export function stopReportScheduler(): void {
  for (const task of scheduledTasks) {
    task.stop();
  }
  scheduledTasks = [];
}
