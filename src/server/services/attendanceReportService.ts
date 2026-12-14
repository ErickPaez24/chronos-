import type { DocumentData, Firestore, Timestamp } from "firebase-admin/firestore";
import { ensureAdminCredentials, getAdminFirestore } from "../firebaseAdmin.ts";
import {
  getPunctualTimeLimit,
  getReportTimezone,
  getSaturdayPunctualTimeLimit,
} from "../config/reportEnv.ts";
import { buildPunctualityReportHtml } from "../templates/punctualityReportHtml.ts";
import { sendAttendanceReportEmail } from "./mailService.ts";
import {
  formatDateInZone,
  formatTimeInZone,
  getLocalDayOfWeek,
  localDayUpperBoundMinutes,
  minutesSinceLocalMidnight,
  parseTimeLimitToMinutes,
  startOfLocalDayUtc,
  todayDateKey,
} from "../utils/timezone.ts";

export type ReportPeriod = "morning" | "evening";

export type ReportEmployeeRow = {
  id: string;
  name: string;
  roleOrUsername: string;
  entryTimeLabel: string;
  exitTimeLabel?: string;
};

export type AttendanceReportPayload = {
  reportPeriod: ReportPeriod;
  cutoffLabel: string;
  dateLabel: string;
  punctualLimitLabel: string;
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

type PunchType = "ENTRADA" | "SALIDA";

type PoncheRecord = {
  userId: string;
  type: PunchType;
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

function mapPonche(data: DocumentData, allowedTypes: Set<PunchType>): PoncheRecord | null {
  const rawType = readString(data, ["type", "tipo", "Type"]).toUpperCase();
  if (rawType !== "ENTRADA" && rawType !== "SALIDA") return null;
  if (!allowedTypes.has(rawType)) return null;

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

  return { userId, type: rawType, at };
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

async function fetchPunchesInRange(
  db: Firestore,
  timeZone: string,
  dayStart: Date,
  upperBound: Date,
  reference: Date,
  allowedTypes: Set<PunchType>,
): Promise<PoncheRecord[]> {
  const dateKey = todayDateKey(timeZone, reference);

  const byRange = await db
    .collection("ponches")
    .where("timestamp", ">=", dayStart)
    .where("timestamp", "<=", upperBound)
    .get()
    .catch(() => null);

  if (byRange && !byRange.empty) {
    const list: PoncheRecord[] = [];
    for (const doc of byRange.docs) {
      const mapped = mapPonche(doc.data(), allowedTypes);
      if (mapped && mapped.at >= dayStart && mapped.at <= upperBound) list.push(mapped);
    }
    if (list.length > 0) return list;
  }

  const byDate = await db
    .collection("ponches")
    .where("fecha", "==", dateKey)
    .get()
    .catch(() => null);

  const fromDateQuery: PoncheRecord[] = [];
  if (byDate) {
    for (const doc of byDate.docs) {
      const mapped = mapPonche(doc.data(), allowedTypes);
      if (mapped && mapped.at >= dayStart && mapped.at <= upperBound) {
        fromDateQuery.push(mapped);
      }
    }
  }

  if (fromDateQuery.length > 0) return fromDateQuery;

  const fallback = await db.collection("ponches").limit(2500).get();
  const list: PoncheRecord[] = [];
  for (const doc of fallback.docs) {
    const mapped = mapPonche(doc.data(), allowedTypes);
    if (mapped && mapped.at >= dayStart && mapped.at <= upperBound) list.push(mapped);
  }
  return list;
}

function firstEntradaByUser(punches: PoncheRecord[]): Map<string, Date> {
  const map = new Map<string, Date>();
  for (const punch of punches) {
    if (punch.type !== "ENTRADA") continue;
    const existing = map.get(punch.userId);
    if (!existing || punch.at < existing) {
      map.set(punch.userId, punch.at);
    }
  }
  return map;
}

function lastSalidaByUser(punches: PoncheRecord[]): Map<string, Date> {
  const map = new Map<string, Date>();
  for (const punch of punches) {
    if (punch.type !== "SALIDA") continue;
    const existing = map.get(punch.userId);
    if (!existing || punch.at > existing) {
      map.set(punch.userId, punch.at);
    }
  }
  return map;
}

export function buildAttendanceReport(
  users: UserRecord[],
  firstEntry: Map<string, Date>,
  options: {
    timeZone: string;
    punctualLimit: string;
    reportPeriod?: ReportPeriod;
    cutoffLabel?: string;
    lastExit?: Map<string, Date>;
    reference?: Date;
  },
): AttendanceReportPayload {
  const { timeZone, punctualLimit } = options;
  const reference = options.reference ?? new Date();
  const reportPeriod = options.reportPeriod ?? "morning";
  const cutoffLabel = options.cutoffLabel ?? "8:15 AM";
  const lastExit = options.lastExit ?? new Map<string, Date>();
  const limitMinutes = parseTimeLimitToMinutes(punctualLimit);

  const onTime: ReportEmployeeRow[] = [];
  const late: ReportEmployeeRow[] = [];
  const absent: ReportEmployeeRow[] = [];

  for (const user of users) {
    const entry = firstEntry.get(user.id);
    const exit = lastExit.get(user.id);
    const exitTimeLabel =
      reportPeriod === "evening"
        ? exit
          ? formatTimeInZone(exit, timeZone)
          : "Sin registro"
        : undefined;

    const base = {
      id: user.id,
      name: user.name,
      roleOrUsername: user.roleOrUsername,
      ...(exitTimeLabel !== undefined ? { exitTimeLabel } : {}),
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
    reportPeriod,
    cutoffLabel,
    dateLabel: formatDateInZone(reference, timeZone),
    punctualLimitLabel: punctualLimit,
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

export async function generateAttendanceReportPayload(
  reference = new Date(),
  periodOverride?: ReportPeriod,
): Promise<AttendanceReportPayload> {
  const timeZone = getReportTimezone();
  const dayOfWeek = getLocalDayOfWeek(reference, timeZone);
  const isSaturday = dayOfWeek === 6;
  const localMinutes = minutesSinceLocalMidnight(reference, timeZone);
  const reportPeriod: ReportPeriod =
    periodOverride ?? (localMinutes >= 12 * 60 ? "evening" : "morning");

  const punctualLimit = isSaturday
    ? getSaturdayPunctualTimeLimit()
    : getPunctualTimeLimit();

  const cutoffLabel =
    reportPeriod === "morning"
      ? isSaturday
        ? "9:15 AM"
        : "8:15 AM"
      : isSaturday
        ? "1:15 PM"
        : "6:00 PM";

  await ensureAdminCredentials();
  const db = getAdminFirestore();

  const dayStart = startOfLocalDayUtc(timeZone, reference);
  const upperBound =
    reportPeriod === "morning"
      ? localDayUpperBoundMinutes(
          timeZone,
          isSaturday ? 9 * 60 + 15 : 8 * 60 + 15,
          reference,
        )
      : reference;

  const allowedTypes: Set<PunchType> =
    reportPeriod === "evening"
      ? new Set(["ENTRADA", "SALIDA"])
      : new Set(["ENTRADA"]);

  const users = await fetchActiveUsers(db);
  const punches = await fetchPunchesInRange(
    db,
    timeZone,
    dayStart,
    upperBound,
    reference,
    allowedTypes,
  );
  const firstEntry = firstEntradaByUser(punches);
  const lastExit = reportPeriod === "evening" ? lastSalidaByUser(punches) : undefined;

  return buildAttendanceReport(users, firstEntry, {
    timeZone,
    punctualLimit,
    reportPeriod,
    cutoffLabel,
    lastExit,
    reference,
  });
}

export async function sendDailyAttendanceReport(
  reference = new Date(),
  periodOverride?: ReportPeriod,
): Promise<AttendanceReportPayload> {
  const payload = await generateAttendanceReportPayload(reference, periodOverride);
  const html = buildPunctualityReportHtml(payload);
  const subjectPrefix =
    payload.reportPeriod === "evening"
      ? "Chronos — Reporte de jornada y salidas"
      : "Chronos — Reporte de puntualidad";
  const subject = `${subjectPrefix} (${payload.cutoffLabel} · ${payload.dateLabel})`;
  await sendAttendanceReportEmail(subject, html);
  return payload;
}
