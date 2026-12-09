import 'dotenv/config';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../firebaseAdmin.ts';
import { startOfLocalDayUtc } from '../utils/timezone.ts';

/**
 * Registra ENTRADAS manuales (p. ej. cuando el kiosco estuvo caído) para los
 * empleados activos que NO tienen ninguna ENTRADA ese día. Cada ponche queda
 * marcado como manual, con el supervisor que lo certifica y el motivo.
 *
 * Variables:
 *   MANUAL_DATE        YYYY-MM-DD (zona REPORT_TIMEZONE)
 *   MANUAL_TIME        HH:mm (24 h), hora de llegada certificada
 *   MANUAL_SUPERVISOR  nombre del supervisor que certifica
 *   MANUAL_REASON      motivo
 *   MANUAL_USER_IDS    (opcional) IDs separados por coma; si se omite, todos los activos sin entrada
 *   DRY_RUN            "true" para solo mostrar lo que se haría
 */

const TIMEZONE = process.env.REPORT_TIMEZONE?.trim() || 'America/Santo_Domingo';

function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Falta la variable ${name}`);
  return v;
}

async function main() {
  const date = required('MANUAL_DATE');
  const time = required('MANUAL_TIME');
  const supervisor = required('MANUAL_SUPERVISOR');
  const reason = required('MANUAL_REASON');
  const dryRun = process.env.DRY_RUN === 'true';
  const onlyIds = (process.env.MANUAL_USER_IDS || '')
    .split(',').map((s) => s.trim()).filter(Boolean);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('MANUAL_DATE debe ser YYYY-MM-DD');
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error('MANUAL_TIME debe ser HH:mm');

  const [y, mo, d] = date.split('-').map(Number);
  const dayStart = startOfLocalDayUtc(TIMEZONE, new Date(Date.UTC(y!, mo! - 1, d!, 12)));
  const at = new Date(dayStart.getTime() + (Number(m[1]) * 60 + Number(m[2])) * 60_000);
  const dayEnd = new Date(dayStart.getTime() + 24 * 3600_000);

  const db = getAdminFirestore();
  const users = await db.collection('users').where('isActive', '==', true).get();
  const existing = await db.collection('ponches')
    .where('timestamp', '>=', Timestamp.fromDate(dayStart))
    .where('timestamp', '<', Timestamp.fromDate(dayEnd))
    .get();
  const withEntry = new Set(
    existing.docs.filter((p) => String(p.data().type || '').toUpperCase() === 'ENTRADA')
      .map((p) => String(p.data().userId)),
  );

  let created = 0;
  let skipped = 0;
  for (const u of users.docs) {
    if (onlyIds.length && !onlyIds.includes(u.id)) continue;
    const name = u.data().nombre || u.data().displayName || u.data().name || u.id;
    if (withEntry.has(u.id)) {
      console.log(`= ${name}: ya tiene ENTRADA ese día, no se toca.`);
      skipped++;
      continue;
    }
    console.log(`+ ${name}: ENTRADA manual ${date} ${time}`);
    if (!dryRun) {
      await db.collection('ponches').doc(`manual_${u.id}_${date}_ENTRADA`).create({
        userId: u.id,
        type: 'ENTRADA',
        timestamp: Timestamp.fromDate(at),
        fecha: date,
        manual: true,
        registradoPor: supervisor,
        motivo: reason,
        registradoEn: Timestamp.now(),
        notes: `Registro manual — certificado por ${supervisor}: ${reason}`,
      });
    }
    created++;
  }
  console.log(`${dryRun ? '[SIMULACIÓN] ' : ''}Creados: ${created}. Ya tenían entrada: ${skipped}.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('[registerManualEntries]', err);
  process.exit(1);
});
