import 'dotenv/config';
import { getReportTimezone } from '../config/reportEnv.ts';
import {
  getScheduleForDay,
  sendDailyAttendanceReport,
  sendScheduledAttendanceReportOnce,
} from '../services/attendanceReportService.ts';
import { localTimeOnDay } from '../utils/timezone.ts';

/** Espera máxima si el job arranca antes de la hora de envío (GitHub dispara temprano a propósito). */
const MAX_WAIT_MS = 3 * 60 * 60 * 1000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const force = process.argv.includes('--force') || process.env.REPORT_FORCE === 'true';

  if (force) {
    console.log('[Cron Runner] Envío forzado (manual).');
    const payload = await sendDailyAttendanceReport();
    console.log(`[Cron Runner] Reporte enviado para: ${payload.dateLabel}`);
    console.log(`[Cron Runner] Resumen: Puntuales=${payload.summary.onTime}, Tardanzas=${payload.summary.late}, Ausentes=${payload.summary.absent}`);
    return;
  }

  const schedule = getScheduleForDay();
  if (!schedule) {
    console.log('[Cron Runner] Domingo: no se envía reporte.');
    return;
  }

  const sendAt = localTimeOnDay(getReportTimezone(), schedule.sendTime);
  const waitMs = sendAt.getTime() - Date.now();
  if (waitMs > MAX_WAIT_MS) {
    console.log(`[Cron Runner] Faltan más de 3 h para las ${schedule.sendTime}; se omite este disparo.`);
    return;
  }
  if (waitMs > 0) {
    console.log(`[Cron Runner] Esperando ${Math.ceil(waitMs / 60000)} min hasta las ${schedule.sendTime} (${schedule.label})...`);
    await sleep(waitMs + 5_000);
  }

  const result = await sendScheduledAttendanceReportOnce();
  if (result.status === 'skipped') {
    console.log(`[Cron Runner] Omitido: ${result.reason}`);
    return;
  }
  const { payload } = result;
  console.log(`[Cron Runner] Reporte enviado con éxito para la fecha: ${payload.dateLabel}`);
  console.log(`[Cron Runner] Resumen: Puntuales=${payload.summary.onTime}, Tardanzas=${payload.summary.late}, Ausentes=${payload.summary.absent}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[Cron Runner] Error ejecutando reporte:', err);
    process.exit(1);
  });
