
import { Attendance } from "@shared/schema";
import { differenceInMinutes, differenceInSeconds } from "date-fns";

export function calculateDuration(start?: string | Date | null, end?: string | Date | null): number {
    if (!start || !end) return 0;

    const startDate = new Date(start);
    startDate.setSeconds(0, 0);
    const endDate = new Date(end);
    endDate.setSeconds(0, 0);

    const diff = differenceInMinutes(endDate, startDate);
    return diff < 0 ? diff + 1440 : diff; // 1440 minutes = 24 hours
}

export function formatDuration(minutes: number): string {
    if (minutes <= 0) return "-";
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h}j ${m}m`;
}

// Returns total seconds (for break display where sub-minute matters)
export function calculateDurationSeconds(start?: string | Date | null, end?: string | Date | null): number {
    if (!start || !end) return 0;
    const diff = differenceInSeconds(new Date(end), new Date(start));
    return diff < 0 ? diff + 86400 : diff;
}

// Formats seconds: "Xj Ym" for >= 60s, "Z detik" for < 60s
export function formatDurationFull(seconds: number): string {
    if (seconds <= 0) return "-";
    if (seconds < 60) return `${seconds} detik`;
    const mins = Math.floor(seconds / 60);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m}m`;
    return `${h}j ${m}m`;
}


function mergeIntervals(intervals: { start: number; end: number }[]): { start: number; end: number }[] {
    if (intervals.length === 0) return [];
    
    // Sort by start time
    const sorted = [...intervals].sort((a, b) => a.start - b.start);
    const merged = [sorted[0]];

    for (let i = 1; i < sorted.length; i++) {
        const last = merged[merged.length - 1];
        const current = sorted[i];

        if (current.start <= last.end) {
            // Overlapping intervals, join them
            last.end = Math.max(last.end, current.end);
        } else {
            // Non-overlapping interval, add it to the list
            merged.push(current);
        }
    }
    return merged;
}

export function calculateDailyTotal(records: Attendance[]): {
    totalWorkMins: number;
    totalBreakMins: number;
    netWorkMins: number;
    hasAllCheckOuts: boolean;
} {
    if (records.length === 0) {
        return { totalWorkMins: 0, totalBreakMins: 0, netWorkMins: 0, hasAllCheckOuts: true };
    }

    const workIntervals: { start: number; end: number }[] = [];
    const breakIntervals: { start: number; end: number }[] = [];
    const permitIntervals: { start: number; end: number }[] = [];
    let hasAllCheckOuts = true;

    // Helper to normalize any timestamp to the same base date
    // This allows mergeIntervals to work even if records were recorded on different physical days
    const normalizeTime = (timeValue: string | Date | null | undefined, baseDate: Date) => {
        if (!timeValue) return null;
        const d = new Date(timeValue);
        const base = new Date(baseDate);
        
        // Ensure we use the exact Year-Month-Day from baseDate
        // but the Hour-Minute-Second from timeValue
        const normalized = new Date(
            base.getFullYear(),
            base.getMonth(),
            base.getDate(),
            d.getHours(),
            d.getMinutes(),
            d.getSeconds(),
            d.getMilliseconds()
        );
        return normalized.getTime();
    };

    records.forEach(record => {
        if (!record.checkOut) {
            hasAllCheckOuts = false;
        }

        const baseDate = new Date(record.date);

        if (record.checkIn && record.checkOut) {
            const start = normalizeTime(record.checkIn, baseDate)!;
            let end = normalizeTime(record.checkOut, baseDate)!;
            if (end < start) end += 86400000; 

            // Cap work end time to shift end time if shift is provided so regular Jam Kerja strictly excludes overtime
            const shiftObj = (record as any).shift;
            if (shiftObj && shiftObj.checkOutTime) {
                const [sOutHour, sOutMin] = shiftObj.checkOutTime.split(":").map(Number);
                const shiftEndObj = new Date(baseDate);
                shiftEndObj.setHours(sOutHour, sOutMin, 0, 0);
                let shiftEndMs = shiftEndObj.getTime();
                const [sInHour] = (shiftObj.checkInTime || "08:00").split(":").map(Number);
                if (sInHour > sOutHour) shiftEndMs += 86400000;

                if (end > shiftEndMs) {
                    end = Math.max(start, shiftEndMs);
                }
            }

            workIntervals.push({ start, end });
        }

        if (record.breakStart && record.breakEnd) {
            const start = normalizeTime(record.breakStart, baseDate)!;
            let end = normalizeTime(record.breakEnd, baseDate)!;
            if (end < start) end += 86400000;
            breakIntervals.push({ start, end });
        }

        if (record.permitExitAt && record.permitResumeAt) {
            const start = normalizeTime(record.permitExitAt, baseDate)!;
            let end = normalizeTime(record.permitResumeAt, baseDate)!;
            if (end < start) end += 86400000;
            permitIntervals.push({ start, end });
        }
    });

    const mergedWork = mergeIntervals(workIntervals);
    const mergedBreak = mergeIntervals(breakIntervals);
    const mergedPermit = mergeIntervals(permitIntervals);

    const totalWorkMins = mergedWork.reduce((acc, inv) => acc + Math.floor((inv.end - inv.start) / 60000), 0);
    const totalBreakMins = mergedBreak.reduce((acc, inv) => acc + Math.floor((inv.end - inv.start) / 60000), 0);
    const totalPermitMins = mergedPermit.reduce((acc, inv) => acc + Math.floor((inv.end - inv.start) / 60000), 0);

    // Net work = total work time minus break time and permit time
    const netWorkMins = Math.max(0, totalWorkMins - totalBreakMins - totalPermitMins);

    return { totalWorkMins, totalBreakMins, netWorkMins, hasAllCheckOuts };
}

/**
 * Normalizes a shift name into its department/team base key so variations like
 * "TIM STAMPING SHIFT 1" and "TIM STAMPING ( SHIFT 2 )" match each other,
 * while "ADMIN & ENGINEER" stays distinct.
 */
export function getShiftDepartmentKey(shiftName?: string | null): string {
    if (!shiftName) return "";
    return shiftName
        .toLowerCase()
        .replace(/\(.*?\)/g, " ")
        .replace(/\b(shift|shif|long\s*shift|longshift|reguler|regular|pagi|siang|sore|malam|middle|normal)\b/g, " ")
        .replace(/\b\d+\b/g, " ")
        .replace(/[^a-z]+/g, " ")
        .trim();
}

/**
 * Resolves the effective shift name to display for an attendance day.
 * On weekends or overtime days, prevents unrelated department shifts
 * (such as ADMIN & ENGINEER selected during 08:00 Saturday overtime)
 * from replacing the employee's actual regular shift.
 */
export function resolveEffectiveDayShift(params: {
    rawShift?: string | null;
    userShift?: string | null;
    weekdayShifts?: Iterable<string>;
    primaryWeekdayShift?: string | null;
    isWeekend: boolean;
    isOvertime?: boolean;
}): string {
    const raw = params.rawShift && params.rawShift.trim() !== "-" ? params.rawShift.trim() : "";
    const userShift = params.userShift && params.userShift.trim() !== "-" ? params.userShift.trim() : "";
    const primaryWeekday = params.primaryWeekdayShift && params.primaryWeekdayShift.trim() !== "-"
        ? params.primaryWeekdayShift.trim()
        : "";
    // The shift the employee actually works on weekdays is more reliable than
    // the profile shift, which may be a general/default value.
    const fallback = primaryWeekday || userShift;

    if (!params.isWeekend && !params.isOvertime) {
        return raw || "-";
    }

    if (!raw) {
        return fallback || "-";
    }

    if (!fallback) {
        return raw;
    }

    const rawLower = raw.toLowerCase();
    if (rawLower === fallback.toLowerCase()) {
        return fallback;
    }

    const weekdayList = params.weekdayShifts ? Array.from(params.weekdayShifts) : [];
    if (weekdayList.some((w) => w.trim().toLowerCase() === rawLower)) {
        return raw;
    }

    const rawDept = getShiftDepartmentKey(raw);
    const weekdayDepts = new Set<string>();
    if (primaryWeekday) {
        const d = getShiftDepartmentKey(primaryWeekday);
        if (d) weekdayDepts.add(d);
    }
    for (const w of weekdayList) {
        const d = getShiftDepartmentKey(w);
        if (d) weekdayDepts.add(d);
    }

    // Keep the raw shift only when it belongs to the employee's own department
    // (for example SHIFT 1 vs SHIFT 2 on the same team). Otherwise use the
    // employee's regular weekday shift, not an unrelated Weekend/Overtime shift.
    if (rawDept && weekdayDepts.has(rawDept)) {
        return raw;
    }

    return fallback;
}

