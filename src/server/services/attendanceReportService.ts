import type { DocumentData, Firestore, Timestamp } from "firebase-admin/firestore";
import { getAdminFirestore } from "../firebaseAdmin.ts";
import {
  getDailyReportSchedule,
  getReportTimezone,
  type DailyReportSchedule,
} from "../config/reportEnv.ts";
import { buildPunctualityReportHtml } from "../templates/punctualityReportHtml.ts";
import { sendAttendanceReportEmail } from "./mailService.ts";
import {
  formatDateInZone,
  formatTimeInZone,
  localTimeOnDay,
  localWeekday,
  minutesSinceLocalMidnight,
  parseTimeLimitToMinutes,
  startOfLocalDayUtc,
  todayDateKey,
} from "../utils/timezone.ts";

export type ReportEmployeeRow = {
  id: string;
  name: string;
  roleOrUsername: string;
  entryTimeLabel: string;
};

export type AttendanceReportPayload = {
  dateLabel: string;
  punctualLimitLabel: string;
  cutoffLabel: string;
  generatedAtLabel: string;
  summary: { onTime: number; late: number; absent: number };
  onTime: ReportEmployeeRow[];
  late: ReportEmployeeRow[];
  absent: ReportEmployeeRow[];
};

type UserRecord = {
  id: string;
  isActive: boolean;
  name: string;
  roleOrUsername: string;
};

type PoncheRecord = {
  userId: string;
  type: string;
  at: Date;
};

function readString(data: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === "object" && value !== null && "toDate" in value) {
    const ts = value as Timestamp;
    if (typeof ts.toDate === "function") return ts.toDate();
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

function mapUser(id: string, data: DocumentData): UserRecord | null {
  const isActive = data.isActive === true;
  if (!isActive) return null;

  const name =
    readString(data, ["nombre", "displayName", "name", "fullName"]) || "Sin nombre";
  const roleOrUsername =
    readString(data, ["cargo", "department", "departamento", "role"]) ||
    readString(data, ["username", "userName", "email"]) ||
    "—";

  return { id, isActive, name, roleOrUsername };
}

function mapPonche(data: DocumentData): PoncheRecord | null {
  const type = readString(data, ["type", "tipo", "Type"]).toUpperCase();
  if (type !== "ENTRADA") return null;

  const userId =
    readString(data, ["userId", "userID", "uid", "empleadoId", "employeeId"]);
  if (!userId) return null;

  const at =
    toDate(data.timestamp) ??
    toDate(data.hora) ??
    toDate(data.createdAt) ??
    toDate(data.fechaHora) ??
    toDate(data.date);
  if (!at) return null;

  return { userId, type, at };
}

async function fetchActiveUsers(db: Firestore): Promise<UserRecord[]> {
  const snapshot = await db.collection("users").where("isActive", "==", true).get();
  const users: UserRecord[] = [];
  for (const doc of snapshot.docs) {
    const mapped = mapUser(doc.id, doc.data());
    if (mapped) users.push(mapped);
  }
  return users;
}

async function fetchEntradaPunchesForMorning(
  db: Firestore,
  timeZone: string,
  reference: Date,
  cutoffTime: string,
): Promise<PoncheRecord[]> {
  const dayStart = startOfLocalDayUtc(timeZone, reference);
  const nineAm = localTimeOnDay(timeZone, cutoffTime, reference);
  const dateKey = todayDateKey(timeZone, reference);

  const byRange = await db
    .collection("ponches")
    .where("type", "==", "ENTRADA")
    .where("timestamp", ">=", dayStart)
    .where("timestamp", "<", nineAm)
    .get()
    .catch(() => null);

  if (byRange && !byRange.empty) {
    const list: PoncheRecord[] = [];
    for (const doc of byRange.docs) {
      const mapped = mapPonche(doc.data());
      if (mapped && mapped.at >= dayStart && mapped.at < nineAm) list.push(mapped);
    }
    if (list.length > 0) return list;
  }

  const byDate = await db
    .collection("ponches")
    .where("fecha", "==", dateKey)
    .where("type", "==", "ENTRADA")
    .get()
    .catch(() => null);

  const fromDateQuery: PoncheRecord[] = [];
  if (byDate) {
    for (const doc of byDate.docs) {
      const mapped = mapPonche(doc.data());
      if (mapped && mapped.at >= dayStart && mapped.at < nineAm) fromDateQuery.push(mapped);
    }
  }

  if (fromDateQuery.length > 0) return fromDateQuery;

  const fallback = await db.collection("ponches").where("type", "==", "ENTRADA").limit(2500).get();
  const list: PoncheRecord[] = [];
  for (const doc of fallback.docs) {
    const mapped = mapPonche(doc.data());
    if (mapped && mapped.at >= dayStart && mapped.at < nineAm) list.push(mapped);
  }
  return list;
}

function firstEntradaByUser(punches: PoncheRecord[]): Map<string, Date> {
  const map = new Map<string, Date>();
  for (const punch of punches) {
    const existing = map.get(punch.userId);
    if (!existing || punch.at < existing) {
      map.set(punch.userId, punch.at);
    }
  }
  return map;
}

export function buildAttendanceReport(
  users: UserRecord[],
  firstEntry: Map<string, Date>,
  options: { timeZone: string; punctualLimit: string; cutoffTime?: string; reference?: Date },
): AttendanceReportPayload {
  const { timeZone, punctualLimit } = options;
  const reference = options.reference ?? new Date();
  const limitMinutes = parseTimeLimitToMinutes(punctualLimit);

  const onTime: ReportEmployeeRow[] = [];
  const late: ReportEmployeeRow[] = [];
  const absent: ReportEmployeeRow[] = [];

  for (const user of users) {
    const entry = firstEntry.get(user.id);
    const base = {
      id: user.id,
      name: user.name,
      roleOrUsername: user.roleOrUsername,
    };

    if (!entry) {
      absent.push({ ...base, entryTimeLabel: "—" });
      continue;
    }

    const entryMinutes = minutesSinceLocalMidnight(entry, timeZone);
    const label = formatTimeInZone(entry, timeZone);

    if (entryMinutes <= limitMinutes) {
      onTime.push({ ...base, entryTimeLabel: label });
    } else {
      late.push({ ...base, entryTimeLabel: label });
    }
  }

  onTime.sort((a, b) => a.name.localeCompare(b.name, "es"));
  late.sort((a, b) => a.name.localeCompare(b.name, "es"));
  absent.sort((a, b) => a.name.localeCompare(b.name, "es"));

  return {
    dateLabel: formatDateInZone(reference, timeZone),
    punctualLimitLabel: punctualLimit,
    cutoffLabel: options.cutoffTime ?? punctualLimit,
    generatedAtLabel: formatTimeInZone(reference, timeZone),
    summary: {
      onTime: onTime.length,
      late: late.length,
      absent: absent.length,
    },
    onTime,
    late,
    absent,
  };
}

/** Horario aplicable al día local de `reference` (null en domingo). */
export function getScheduleForDay(reference = new Date()): DailyReportSchedule | null {
  return getDailyReportSchedule(localWeekday(getReportTimezone(), reference));
}

export async function generateAttendanceReportPayload(
  reference = new Date(),
): Promise<AttendanceReportPayload> {
  const timeZone = getReportTimezone();
  const schedule = getScheduleForDay(reference) ?? getDailyReportSchedule(1)!;
  const db = getAdminFirestore();

  const users = await fetchActiveUsers(db);
  const punches = await fetchEntradaPunchesForMorning(db, timeZone, reference, schedule.sendTime);
  const firstEntry = firstEntradaByUser(punches);

  return buildAttendanceReport(users, firstEntry, {
    timeZone,
    punctualLimit: schedule.punctualLimit,
    cutoffTime: schedule.sendTime,
    reference,
  });
}

export async function sendDailyAttendanceReport(reference = new Date()): Promise<AttendanceReportPayload> {
  const payload = await generateAttendanceReportPayload(reference);
  const html = buildPunctualityReportHtml(payload);
  const subject = `Chronos — Reporte de puntualidad (${payload.dateLabel})`;
  await sendAttendanceReportEmail(subject, html);
  return payload;
}

export type ScheduledSendResult =
  | { status: "sent"; payload: AttendanceReportPayload }
  | { status: "skipped"; reason: string };

/**
 * Envío automático: solo una vez por día (bloqueo en Firestore `reportLogs/{fecha}`),
 * nunca en domingo y nunca antes de la hora de envío del día.
 * Permite tener varios disparadores (GitHub Actions, servidor, cron externo) sin duplicar correos.
 */
export async function sendScheduledAttendanceReportOnce(
  reference = new Date(),
): Promise<ScheduledSendResult> {
  const timeZone = getReportTimezone();
  const schedule = getScheduleForDay(reference);
  if (!schedule) return { status: "skipped", reason: "Domingo: no hay reporte." };

  const sendAt = localTimeOnDay(timeZone, schedule.sendTime, reference);
  if (reference < sendAt) {
    return { status: "skipped", reason: `Todavía no son las ${schedule.sendTime}.` };
  }

  const dateKey = todayDateKey(timeZone, reference);
  const lockRef = getAdminFirestore().collection("reportLogs").doc(dateKey);
  try {
    await lockRef.create({ status: "sending", startedAt: new Date() });
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code === 6) {
      // ALREADY_EXISTS: otro disparador ya envió (o está enviando) el reporte de hoy.
      return { status: "skipped", reason: `El reporte del ${dateKey} ya fue enviado.` };
    }
    throw error;
  }

  try {
    const payload = await sendDailyAttendanceReport(reference);
    await lockRef.set({ status: "sent", sentAt: new Date(), summary: payload.summary }, { merge: true });
    return { status: "sent", payload };
  } catch (error) {
    // Liberar el bloqueo para que un disparador posterior pueda reintentar.
    await lockRef.delete().catch(() => undefined);
    throw error;
  }
}
