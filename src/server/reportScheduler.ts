import cron, { type ScheduledTask } from "node-cron";
import { getCronExpressions, getReportTimezone } from "./config/reportEnv.ts";
import { sendScheduledAttendanceReportOnce } from "./services/attendanceReportService.ts";

let scheduledTasks: ScheduledTask[] = [];
let lastRunError: string | null = null;
let lastRunAt: Date | null = null;

export function getReportSchedulerStatus() {
  return {
    running: scheduledTasks.length > 0,
    cron: getCronExpressions().join(" | "),
    lastRunAt: lastRunAt?.toISOString() ?? null,
    lastRunError,
  };
}

async function runScheduledReport(): Promise<void> {
  try {
    const result = await sendScheduledAttendanceReportOnce();
    if (result.status === "skipped") {
      console.log(`[reportScheduler] Omitido: ${result.reason}`);
    }
    lastRunError = null;
    lastRunAt = new Date();
  } catch (error) {
    lastRunError = error instanceof Error ? error.message : String(error);
    lastRunAt = new Date();
    console.error("[reportScheduler] Error enviando reporte:", lastRunError);
  }
}

export function startReportScheduler(): void {
  if (scheduledTasks.length) return;

  const expressions = getCronExpressions();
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
      { timezone: getReportTimezone() },
    ),
  );

  console.log(`[reportScheduler] Programado: ${expressions.map((e) => `"${e}"`).join(", ")}`);
}

export function stopReportScheduler(): void {
  for (const task of scheduledTasks) task.stop();
  scheduledTasks = [];
}
