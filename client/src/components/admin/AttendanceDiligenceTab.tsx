import React, { useMemo, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { User, Attendance } from "@shared/schema";
import { format, subDays, addDays } from "date-fns";
import { id } from "date-fns/locale";
import {
    Award,
    Calendar,
    CalendarRange,
    Search,
    Users,
    CheckCircle2,
    AlertTriangle,
    Clock,
    Eye,
    FileSpreadsheet,
    UserCheck,
    UserX,
    XCircle,
    Sparkles,
    ListFilter,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

interface AttendanceDiligenceTabProps {
    isActive: boolean;
    users: User[] | undefined;
    allResignations: any[] | undefined;
    config: any;
    namaPt: string;
    isAdminUser: (u: any) => boolean;
    isResignedUser: (u: any) => boolean;
}

type PeriodMode = "all" | "range";
type SortOption =
    | "diligence_desc"
    | "diligence_asc"
    | "ontime_desc"
    | "late_desc"
    | "complete_desc"
    | "name_asc";
type CategoryFilter =
    | "all"
    | "sangat_rajin"
    | "rajin"
    | "cukup"
    | "jarang"
    | "tidak_pernah";

interface DayDetailItem {
    dateKey: string;
    dayLabel: string;
    isWeekend: boolean;
    statusType:
        | "ontime"
        | "late"
        | "weekend_present"
        | "sick"
        | "permission"
        | "cuti"
        | "off"
        | "absent";
    checkInStr: string;
    checkOutStr: string;
    shiftName: string;
    isCompleteTap: boolean;
    isForgotCheckOut: boolean;
    isOngoingToday: boolean;
    notes: string;
}

interface EmployeeDiligenceRow {
    userId: number;
    nama: string;
    nik: string;
    dept: string;
    isResigned: boolean;
    weekdayPresentDays: number;
    weekendPresentDays: number;
    totalPresentDays: number;
    onTimeDays: number;
    lateDays: number;
    completeTapDays: number;
    forgotCheckOutDays: number;
    sickDays: number;
    permissionDays: number;
    cutiDays: number;
    missedWorkdays: number;
    totalWorkdaysRef: number;
    attendanceRate: number;
    onTimeRate: number;
    completeTapRate: number;
    category: Exclude<CategoryFilter, "all">;
    categoryLabel: string;
    firstAttendanceDate: string | null;
    lastAttendanceDate: string | null;
    dayMap: Map<string, DayDetailItem>;
}

const loadXlsxLib = () => {
    return new Promise<any>((resolve, reject) => {
        if ((window as any).XLSX) {
            resolve((window as any).XLSX);
            return;
        }
        const script = document.createElement("script");
        script.src =
            "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
        script.onload = () => resolve((window as any).XLSX);
        script.onerror = () => reject(new Error("Gagal memuat library Excel"));
        document.head.appendChild(script);
    });
};

const toDateKey = (dateVal: any): string => {
    if (!dateVal) return "";
    if (typeof dateVal === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
        return dateVal;
    }
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return "";
    return format(d, "yyyy-MM-dd");
};

const parseDateKeyNoon = (key: string): Date => {
    const [y, m, day] = key.split("-").map(Number);
    return new Date(y, m - 1, day, 12, 0, 0);
};

const formatDateKey = (key: string | null, pattern = "d MMM yyyy"): string => {
    if (!key) return "-";
    try {
        const d = parseDateKeyNoon(key);
        if (isNaN(d.getTime())) return "-";
        return format(d, pattern, { locale: id });
    } catch {
        return "-";
    }
};

const formatTimeOnly = (val: any): string => {
    if (!val) return "-";
    try {
        const d = new Date(val);
        if (isNaN(d.getTime())) return "-";
        return format(d, "HH:mm");
    } catch {
        return "-";
    }
};

const getWeekdaysBetween = (startKey: string, endKey: string): string[] => {
    if (!startKey || !endKey || startKey > endKey) return [];
    const result: string[] = [];
    let cursor = parseDateKeyNoon(startKey);
    const end = parseDateKeyNoon(endKey);
    let guard = 0;
    while (cursor <= end && guard < 2500) {
        const dow = cursor.getDay();
        if (dow >= 1 && dow <= 5) {
            result.push(format(cursor, "yyyy-MM-dd"));
        }
        cursor = addDays(cursor, 1);
        guard++;
    }
    return result;
};

const getAllDaysBetween = (startKey: string, endKey: string): string[] => {
    if (!startKey || !endKey || startKey > endKey) return [];
    const result: string[] = [];
    let cursor = parseDateKeyNoon(startKey);
    const end = parseDateKeyNoon(endKey);
    let guard = 0;
    while (cursor <= end && guard < 2500) {
        result.push(format(cursor, "yyyy-MM-dd"));
        cursor = addDays(cursor, 1);
        guard++;
    }
    return result;
};

export default function AttendanceDiligenceTab({
    isActive,
    users,
    allResignations,
    config,
    namaPt,
    isAdminUser,
    isResignedUser,
}: AttendanceDiligenceTabProps) {
    const { toast } = useToast();
    const todayKey = format(new Date(), "yyyy-MM-dd");

    const [periodMode, setPeriodMode] = useState<PeriodMode>("range");
    const [rangeStartDate, setRangeStartDate] = useState<string>(() => {
        const now = new Date();
        return format(new Date(now.getFullYear(), now.getMonth(), 1), "yyyy-MM-dd");
    });
    const [rangeEndDate, setRangeEndDate] = useState<string>(todayKey);
    const [searchQuery, setSearchQuery] = useState("");
    const [sortBy, setSortBy] = useState<SortOption>("diligence_desc");
    const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
    const [includeResigned, setIncludeResigned] = useState(false);
    const [detailEmployeeId, setDetailEmployeeId] = useState<number | null>(null);
    const [detailViewFilter, setDetailViewFilter] = useState<"all_workdays" | "recorded_only">("all_workdays");
    const [isExportingExcel, setIsExportingExcel] = useState(false);

    // Sync default range with monthly cutoff config when available
    useEffect(() => {
        if (config?.cutoffStartDay !== undefined && config?.cutoffEndDay !== undefined) {
            const cStart = Number(config.cutoffStartDay) || 21;
            const cEnd = Number(config.cutoffEndDay) || 20;
            const now = new Date();
            setRangeStartDate(
                format(new Date(now.getFullYear(), now.getMonth() - 1, cStart), "yyyy-MM-dd")
            );
            setRangeEndDate(
                format(new Date(now.getFullYear(), now.getMonth(), cEnd), "yyyy-MM-dd")
            );
        }
    }, [config?.cutoffStartDay, config?.cutoffEndDay]);

    const normalizedStart =
        rangeStartDate && rangeEndDate && rangeStartDate > rangeEndDate
            ? rangeEndDate
            : rangeStartDate;
    const normalizedEnd =
        rangeStartDate && rangeEndDate && rangeStartDate > rangeEndDate
            ? rangeStartDate
            : rangeEndDate;

    const queryUrl =
        periodMode === "all"
            ? "/api/attendance"
            : `/api/attendance?startDate=${normalizedStart}&endDate=${normalizedEnd}`;

    const { data: attendanceList, isLoading: isLoadingAttendance } = useQuery<Attendance[]>({
        queryKey: [queryUrl],
        enabled: isActive && (periodMode === "all" || (Boolean(normalizedStart) && Boolean(normalizedEnd))),
    });

    const applyPreset = (preset: "cutoff" | "this_month" | "last_30" | "last_7") => {
        const now = new Date();
        setPeriodMode("range");
        if (preset === "cutoff") {
            const cStart = Number(config?.cutoffStartDay) || 21;
            const cEnd = Number(config?.cutoffEndDay) || 20;
            setRangeStartDate(
                format(new Date(now.getFullYear(), now.getMonth() - 1, cStart), "yyyy-MM-dd")
            );
            setRangeEndDate(
                format(new Date(now.getFullYear(), now.getMonth(), cEnd), "yyyy-MM-dd")
            );
        } else if (preset === "this_month") {
            setRangeStartDate(
                format(new Date(now.getFullYear(), now.getMonth(), 1), "yyyy-MM-dd")
            );
            setRangeEndDate(format(now, "yyyy-MM-dd"));
        } else if (preset === "last_30") {
            setRangeStartDate(format(subDays(now, 29), "yyyy-MM-dd"));
            setRangeEndDate(format(now, "yyyy-MM-dd"));
        } else if (preset === "last_7") {
            setRangeStartDate(format(subDays(now, 6), "yyyy-MM-dd"));
            setRangeEndDate(format(now, "yyyy-MM-dd"));
        }
    };

    const {
        rows: computedRows,
        effectiveStartKey,
        effectiveEndKey,
        totalWorkdaysRef,
        totalCalendarDaysRef,
        cappedToToday,
    } = useMemo(() => {
        const records = attendanceList || [];
        const allUsers = (users || []).filter((u) => !isAdminUser(u));
        const targetUsers = includeResigned
            ? allUsers
            : allUsers.filter((u) => !isResignedUser(u));

        // Determine effective date window
        let effStart = normalizedStart;
        let effEnd = normalizedEnd;
        let wasCapped = false;

        if (periodMode === "all") {
            let minKey = "";
            let maxKey = "";
            for (const rec of records) {
                const k = toDateKey(rec.date);
                if (!k) continue;
                if (!minKey || k < minKey) minKey = k;
                if (!maxKey || k > maxKey) maxKey = k;
            }
            effStart = minKey || todayKey;
            effEnd = maxKey || todayKey;
        } else {
            // In custom range, don't penalize future days beyond today when computing absence/percentage
            if (effEnd > todayKey && effStart <= todayKey) {
                effEnd = todayKey;
                wasCapped = true;
            }
        }

        const weekdaysInPeriod =
            periodMode === "range"
                ? getWeekdaysBetween(effStart, effEnd > todayKey ? todayKey : effEnd)
                : getWeekdaysBetween(effStart, effEnd);
        const calendarDaysInPeriod = getAllDaysBetween(effStart, effEnd);
        const workdaysCount = weekdaysInPeriod.length;

        // Group attendance records by userId -> dateKey -> Attendance[]
        const recordsByUserDate = new Map<number, Map<string, Attendance[]>>();
        for (const rec of records) {
            const dKey = toDateKey(rec.date);
            if (!dKey) continue;
            if (periodMode === "range") {
                if (dKey < normalizedStart || dKey > normalizedEnd) continue;
            }
            const uid = Number(rec.userId);
            if (!recordsByUserDate.has(uid)) {
                recordsByUserDate.set(uid, new Map());
            }
            const userMap = recordsByUserDate.get(uid)!;
            if (!userMap.has(dKey)) {
                userMap.set(dKey, []);
            }
            userMap.get(dKey)!.push(rec);
        }

        const resultRows: EmployeeDiligenceRow[] = targetUsers.map((user) => {
            const uid = Number(user.id);
            const userDateMap = recordsByUserDate.get(uid) || new Map<string, Attendance[]>();
            const dayMap = new Map<string, DayDetailItem>();

            let weekdayPresentDays = 0;
            let weekendPresentDays = 0;
            let onTimeDays = 0;
            let lateDays = 0;
            let completeTapDays = 0;
            let forgotCheckOutDays = 0;
            let sickDays = 0;
            let permissionDays = 0;
            let cutiDays = 0;
            let firstAttendanceDate: string | null = null;
            let lastAttendanceDate: string | null = null;

            const sortedDateKeys = Array.from(userDateMap.keys()).sort();

            for (const dKey of sortedDateKeys) {
                const dayRecs = userDateMap.get(dKey) || [];
                const dObj = parseDateKeyNoon(dKey);
                const dow = dObj.getDay();
                const isWeekend = dow === 0 || dow === 6;

                const presentRecs = dayRecs.filter(
                    (a) =>
                        (a.checkIn || a.status === "present" || a.status === "late") &&
                        !["sick", "permission", "cuti", "off", "absent"].includes(
                            a.status || ""
                        )
                );

                const isPresent = presentRecs.length > 0;
                const firstRec = presentRecs[0] || dayRecs[0];
                const checkInRec = dayRecs.find((r) => r.checkIn);
                const checkOutRec = [...dayRecs].reverse().find((r) => r.checkOut);
                const combinedNotes = dayRecs
                    .map((r) => r.notes || r.lateReason || "")
                    .filter(Boolean)
                    .join(" • ");

                const shiftName =
                    dayRecs.find((r) => r.shift && r.shift !== "-")?.shift || "-";

                if (isPresent) {
                    const isLate = presentRecs.some((r) => r.status === "late");
                    const hasCheckIn = presentRecs.some((r) => !!r.checkIn);
                    const hasCleanCheckOut = presentRecs.some(
                        (r) =>
                            !!r.checkOut &&
                            !(r.notes && /lupa absen pulang/i.test(r.notes))
                    );
                    const isOngoingToday = dKey === todayKey && hasCheckIn && !hasCleanCheckOut;
                    const isForgotCheckOut =
                        hasCheckIn && !hasCleanCheckOut && !isOngoingToday;

                    if (isWeekend) {
                        weekendPresentDays++;
                    } else {
                        weekdayPresentDays++;
                        if (isLate) lateDays++;
                        else onTimeDays++;
                    }

                    if (hasCheckIn && hasCleanCheckOut) {
                        completeTapDays++;
                    } else if (isForgotCheckOut) {
                        forgotCheckOutDays++;
                    }

                    if (!firstAttendanceDate || dKey < firstAttendanceDate) {
                        firstAttendanceDate = dKey;
                    }
                    if (!lastAttendanceDate || dKey > lastAttendanceDate) {
                        lastAttendanceDate = dKey;
                    }

                    dayMap.set(dKey, {
                        dateKey: dKey,
                        dayLabel: format(dObj, "EEEE, d MMM yyyy", { locale: id }),
                        isWeekend,
                        statusType: isWeekend
                            ? "weekend_present"
                            : isLate
                            ? "late"
                            : "ontime",
                        checkInStr: formatTimeOnly(checkInRec?.checkIn),
                        checkOutStr: formatTimeOnly(checkOutRec?.checkOut),
                        shiftName,
                        isCompleteTap: hasCheckIn && hasCleanCheckOut,
                        isForgotCheckOut,
                        isOngoingToday,
                        notes: combinedNotes,
                    });
                } else {
                    const st = (firstRec?.status || "absent").toLowerCase();
                    let statusType: DayDetailItem["statusType"] = "absent";
                    if (!isWeekend) {
                        if (st === "sick") {
                            sickDays++;
                            statusType = "sick";
                        } else if (st === "permission") {
                            permissionDays++;
                            statusType = "permission";
                        } else if (st === "cuti") {
                            cutiDays++;
                            statusType = "cuti";
                        } else if (st === "off") {
                            statusType = "off";
                        }
                    } else if (st === "off") {
                        statusType = "off";
                    }

                    dayMap.set(dKey, {
                        dateKey: dKey,
                        dayLabel: format(dObj, "EEEE, d MMM yyyy", { locale: id }),
                        isWeekend,
                        statusType,
                        checkInStr: "-",
                        checkOutStr: "-",
                        shiftName,
                        isCompleteTap: false,
                        isForgotCheckOut: false,
                        isOngoingToday: false,
                        notes: combinedNotes,
                    });
                }
            }

            const totalPresentDays = weekdayPresentDays + weekendPresentDays;
            const missedWorkdays = Math.max(
                0,
                workdaysCount - weekdayPresentDays - sickDays - permissionDays - cutiDays
            );

            const attendanceRate =
                workdaysCount > 0
                    ? Math.min(100, Math.round((weekdayPresentDays / workdaysCount) * 100))
                    : 0;

            const onTimeRate =
                weekdayPresentDays > 0
                    ? Math.round((onTimeDays / weekdayPresentDays) * 100)
                    : 0;

            const completeTapRate =
                totalPresentDays > 0
                    ? Math.round((completeTapDays / totalPresentDays) * 100)
                    : 0;

            let category: EmployeeDiligenceRow["category"] = "tidak_pernah";
            let categoryLabel = "Belum Absen";
            if (totalPresentDays === 0) {
                category = "tidak_pernah";
                categoryLabel = "Belum Absen";
            } else if (attendanceRate >= 90) {
                category = "sangat_rajin";
                categoryLabel = "Sangat Rajin";
            } else if (attendanceRate >= 75) {
                category = "rajin";
                categoryLabel = "Rajin";
            } else if (attendanceRate >= 50) {
                category = "cukup";
                categoryLabel = "Cukup";
            } else {
                category = "jarang";
                categoryLabel = "Jarang Absen";
            }

            const dept = (
                (user as any).position ||
                (user as any).department ||
                (user as any).dept ||
                "-"
            ).toUpperCase();

            return {
                userId: uid,
                nama: (user.fullName || user.username || "-").toUpperCase(),
                nik: user.nik || user.username || "-",
                dept,
                isResigned: isResignedUser(user),
                weekdayPresentDays,
                weekendPresentDays,
                totalPresentDays,
                onTimeDays,
                lateDays,
                completeTapDays,
                forgotCheckOutDays,
                sickDays,
                permissionDays,
                cutiDays,
                missedWorkdays,
                totalWorkdaysRef: workdaysCount,
                attendanceRate,
                onTimeRate,
                completeTapRate,
                category,
                categoryLabel,
                firstAttendanceDate,
                lastAttendanceDate,
                dayMap,
            };
        });

        return {
            rows: resultRows,
            effectiveStartKey: effStart,
            effectiveEndKey: effEnd,
            totalWorkdaysRef: workdaysCount,
            totalCalendarDaysRef: calendarDaysInPeriod.length,
            cappedToToday: wasCapped,
        };
    }, [
        attendanceList,
        users,
        allResignations,
        periodMode,
        normalizedStart,
        normalizedEnd,
        includeResigned,
        todayKey,
    ]);

    const filteredAndSortedRows = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const filtered = computedRows.filter((row) => {
            if (categoryFilter !== "all") {
                if (categoryFilter === "jarang") {
                    if (row.category !== "jarang" && row.category !== "tidak_pernah") {
                        return false;
                    }
                } else if (row.category !== categoryFilter) {
                    return false;
                }
            }
            if (q) {
                return (
                    row.nama.toLowerCase().includes(q) ||
                    row.nik.toLowerCase().includes(q) ||
                    row.dept.toLowerCase().includes(q)
                );
            }
            return true;
        });

        return [...filtered].sort((a, b) => {
            if (sortBy === "diligence_desc") {
                if (b.attendanceRate !== a.attendanceRate)
                    return b.attendanceRate - a.attendanceRate;
                if (b.weekdayPresentDays !== a.weekdayPresentDays)
                    return b.weekdayPresentDays - a.weekdayPresentDays;
                if (b.onTimeDays !== a.onTimeDays) return b.onTimeDays - a.onTimeDays;
                if (b.completeTapDays !== a.completeTapDays)
                    return b.completeTapDays - a.completeTapDays;
                return a.nama.localeCompare(b.nama, "id");
            }
            if (sortBy === "diligence_asc") {
                if (a.attendanceRate !== b.attendanceRate)
                    return a.attendanceRate - b.attendanceRate;
                if (a.weekdayPresentDays !== b.weekdayPresentDays)
                    return a.weekdayPresentDays - b.weekdayPresentDays;
                return a.nama.localeCompare(b.nama, "id");
            }
            if (sortBy === "ontime_desc") {
                if (b.onTimeDays !== a.onTimeDays) return b.onTimeDays - a.onTimeDays;
                return b.attendanceRate - a.attendanceRate;
            }
            if (sortBy === "late_desc") {
                if (b.lateDays !== a.lateDays) return b.lateDays - a.lateDays;
                return a.nama.localeCompare(b.nama, "id");
            }
            if (sortBy === "complete_desc") {
                if (b.completeTapDays !== a.completeTapDays)
                    return b.completeTapDays - a.completeTapDays;
                return b.attendanceRate - a.attendanceRate;
            }
            return a.nama.localeCompare(b.nama, "id");
        });
    }, [computedRows, searchQuery, categoryFilter, sortBy]);

    // Summary stats across all computed rows (unfiltered by search)
    const kpiStats = useMemo(() => {
        const total = computedRows.length;
        const ranked = [...computedRows].sort((a, b) => {
            if (b.attendanceRate !== a.attendanceRate)
                return b.attendanceRate - a.attendanceRate;
            if (b.weekdayPresentDays !== a.weekdayPresentDays)
                return b.weekdayPresentDays - a.weekdayPresentDays;
            if (b.onTimeDays !== a.onTimeDays) return b.onTimeDays - a.onTimeDays;
            return b.completeTapDays - a.completeTapDays;
        });
        const topEmployee = ranked.length > 0 && ranked[0].totalPresentDays > 0 ? ranked[0] : null;
        const diligentCount = computedRows.filter(
            (r) => r.category === "sangat_rajin" || r.category === "rajin"
        ).length;
        const lowCount = computedRows.filter(
            (r) => r.category === "jarang" || r.category === "tidak_pernah"
        ).length;
        const avgRate =
            total > 0
                ? Math.round(
                      computedRows.reduce((acc, r) => acc + r.attendanceRate, 0) / total
                  )
                : 0;
        return { total, topEmployee, diligentCount, lowCount, avgRate };
    }, [computedRows]);

    const detailEmployee = useMemo(() => {
        if (detailEmployeeId === null) return null;
        return computedRows.find((r) => r.userId === detailEmployeeId) || null;
    }, [computedRows, detailEmployeeId]);

    const detailDaysList = useMemo((): DayDetailItem[] => {
        if (!detailEmployee) return [];

        if (detailViewFilter === "recorded_only") {
            return Array.from(detailEmployee.dayMap.values()).sort((a, b) =>
                b.dateKey.localeCompare(a.dateKey)
            );
        }

        // Build full list: all weekdays in effective range + any weekend days the employee actually attended
        const weekdayKeys = getWeekdaysBetween(effectiveStartKey, effectiveEndKey);
        const keySet = new Set<string>(weekdayKeys);
        detailEmployee.dayMap.forEach((_, k) => keySet.add(k));

        return Array.from(keySet)
            .sort((a, b) => b.localeCompare(a))
            .map((k) => {
                const existing = detailEmployee.dayMap.get(k);
                if (existing) return existing;
                const dObj = parseDateKeyNoon(k);
                const dow = dObj.getDay();
                return {
                    dateKey: k,
                    dayLabel: format(dObj, "EEEE, d MMM yyyy", { locale: id }),
                    isWeekend: dow === 0 || dow === 6,
                    statusType: "absent",
                    checkInStr: "-",
                    checkOutStr: "-",
                    shiftName: "-",
                    isCompleteTap: false,
                    isForgotCheckOut: false,
                    isOngoingToday: false,
                    notes: "",
                };
            });
    }, [detailEmployee, detailViewFilter, effectiveStartKey, effectiveEndKey]);

    const handleExportExcel = async () => {
        try {
            setIsExportingExcel(true);
            const XLSX = await loadXlsxLib();

            const periodTitle =
                periodMode === "all"
                    ? `Keseluruhan Hari (${formatDateKey(effectiveStartKey, "d MMMM yyyy")} s/d ${formatDateKey(effectiveEndKey, "d MMMM yyyy")})`
                    : `${formatDateKey(effectiveStartKey, "d MMMM yyyy")} s/d ${formatDateKey(effectiveEndKey, "d MMMM yyyy")}`;

            const wsData: any[][] = [
                [`ANALISA KERAJINAN ABSENSI KARYAWAN — ${namaPt}`],
                [`Periode: ${periodTitle} (${totalWorkdaysRef} Hari Kerja Senin–Jumat)`],
                [],
                [
                    "RANK",
                    "NAMA KARYAWAN",
                    "NIK",
                    "DEPT / JABATAN",
                    "STATUS KERAJINAN",
                    "TINGKAT KEHADIRAN (%)",
                    "HADIR HARI KERJA",
                    "TOTAL HARI KERJA",
                    "TEPAT WAKTU",
                    "TELAT",
                    "ABSEN LENGKAP (IN & OUT)",
                    "LUPA ABSEN PULANG",
                    "HADIR WEEKEND",
                    "SAKIT",
                    "IZIN",
                    "CUTI",
                    "TIDAK ABSEN",
                    "ABSEN TERAKHIR",
                ],
                ...filteredAndSortedRows.map((row, idx) => [
                    idx + 1,
                    row.nama,
                    row.nik,
                    row.dept,
                    row.categoryLabel,
                    `${row.attendanceRate}%`,
                    row.weekdayPresentDays,
                    row.totalWorkdaysRef,
                    row.onTimeDays,
                    row.lateDays,
                    row.completeTapDays,
                    row.forgotCheckOutDays,
                    row.weekendPresentDays,
                    row.sickDays,
                    row.permissionDays,
                    row.cutiDays,
                    row.missedWorkdays,
                    formatDateKey(row.lastAttendanceDate, "dd/MM/yyyy"),
                ]),
            ];

            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(wsData);
            ws["!cols"] = [
                { wch: 7 },
                { wch: 28 },
                { wch: 18 },
                { wch: 22 },
                { wch: 16 },
                { wch: 18 },
                { wch: 16 },
                { wch: 16 },
                { wch: 14 },
                { wch: 10 },
                { wch: 22 },
                { wch: 18 },
                { wch: 15 },
                { wch: 9 },
                { wch: 9 },
                { wch: 9 },
                { wch: 13 },
                { wch: 16 },
            ];
            XLSX.utils.book_append_sheet(wb, ws, "Analisa Kerajinan Absen");
            const fileName =
                periodMode === "all"
                    ? `Analisa_Kerajinan_Absen_Keseluruhan_${todayKey}.xlsx`
                    : `Analisa_Kerajinan_Absen_${effectiveStartKey}_sd_${effectiveEndKey}.xlsx`;
            XLSX.writeFile(wb, fileName);

            toast({
                title: "Export Excel Berhasil",
                description: `File ${fileName} berhasil diunduh.`,
            });
        } catch (err: any) {
            toast({
                title: "Gagal Export Excel",
                description: err?.message || "Terjadi kesalahan saat mengekspor data.",
                variant: "destructive",
            });
        } finally {
            setIsExportingExcel(false);
        }
    };

    const getCategoryBadgeClass = (cat: EmployeeDiligenceRow["category"]) => {
        switch (cat) {
            case "sangat_rajin":
                return "bg-emerald-100 text-emerald-800 border-emerald-200";
            case "rajin":
                return "bg-blue-100 text-blue-800 border-blue-200";
            case "cukup":
                return "bg-amber-100 text-amber-800 border-amber-200";
            case "jarang":
                return "bg-orange-100 text-orange-800 border-orange-200";
            case "tidak_pernah":
                return "bg-rose-100 text-rose-800 border-rose-200";
        }
    };

    const getProgressBarClass = (cat: EmployeeDiligenceRow["category"]) => {
        switch (cat) {
            case "sangat_rajin":
                return "bg-emerald-500";
            case "rajin":
                return "bg-blue-500";
            case "cukup":
                return "bg-amber-500";
            case "jarang":
                return "bg-orange-500";
            case "tidak_pernah":
                return "bg-rose-500";
        }
    };

    return (
        <div className="space-y-5">
            {/* Control Panel */}
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-lg font-black text-gray-900 tracking-tight flex items-center gap-2">
                            <Award className="h-5 w-5 text-indigo-600" />
                            Analisa Kerajinan &amp; Kedisiplinan Absen Per Karyawan
                        </h2>
                        <p className="text-xs text-gray-500 mt-1">
                            Deteksi karyawan yang paling rajin absen maupun yang jarang absen secara jelas pada rentang tanggal tertentu atau keseluruhan hari tercatat.
                        </p>
                    </div>

                    {/* Period Mode Switcher */}
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1">
                            <button
                                type="button"
                                onClick={() => setPeriodMode("range")}
                                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                                    periodMode === "range"
                                        ? "bg-indigo-600 text-white shadow-xs"
                                        : "text-gray-600 hover:text-gray-900"
                                }`}
                            >
                                <CalendarRange className="h-3.5 w-3.5" />
                                Rentang Tertentu
                            </button>
                            <button
                                type="button"
                                onClick={() => setPeriodMode("all")}
                                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                                    periodMode === "all"
                                        ? "bg-indigo-600 text-white shadow-xs"
                                        : "text-gray-600 hover:text-gray-900"
                                }`}
                            >
                                <Calendar className="h-3.5 w-3.5" />
                                Keseluruhan Hari
                            </button>
                        </div>

                        <Button
                            type="button"
                            onClick={handleExportExcel}
                            disabled={isExportingExcel || isLoadingAttendance || filteredAndSortedRows.length === 0}
                            className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-9 text-xs shadow-sm cursor-pointer"
                        >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            {isExportingExcel ? "Mengekspor..." : "Export Excel"}
                        </Button>
                    </div>
                </div>

                {/* Date Range Controls & Quick Presets */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-gray-100">
                    {periodMode === "range" ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-2 bg-indigo-50/60 p-1.5 rounded-lg border border-indigo-200/80">
                                <span className="text-xs font-bold text-indigo-900 px-1">
                                    Rentang:
                                </span>
                                <Input
                                    type="date"
                                    className="h-8 text-xs border border-indigo-200 bg-white rounded w-36 shadow-none"
                                    value={rangeStartDate}
                                    onChange={(e) => setRangeStartDate(e.target.value)}
                                />
                                <span className="text-indigo-400 font-bold">s/d</span>
                                <Input
                                    type="date"
                                    className="h-8 text-xs border border-indigo-200 bg-white rounded w-36 shadow-none"
                                    value={rangeEndDate}
                                    onChange={(e) => setRangeEndDate(e.target.value)}
                                />
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => applyPreset("cutoff")}
                                    className="h-8 text-[11px] font-bold bg-white hover:bg-indigo-50 hover:text-indigo-700 border-gray-200 cursor-pointer"
                                >
                                    Periode Cutoff
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => applyPreset("this_month")}
                                    className="h-8 text-[11px] font-bold bg-white hover:bg-indigo-50 hover:text-indigo-700 border-gray-200 cursor-pointer"
                                >
                                    Bulan Ini
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => applyPreset("last_30")}
                                    className="h-8 text-[11px] font-bold bg-white hover:bg-indigo-50 hover:text-indigo-700 border-gray-200 cursor-pointer"
                                >
                                    30 Hari Terakhir
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => applyPreset("last_7")}
                                    className="h-8 text-[11px] font-bold bg-white hover:bg-indigo-50 hover:text-indigo-700 border-gray-200 cursor-pointer"
                                >
                                    7 Hari Terakhir
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <div className="flex flex-wrap items-center gap-2 bg-indigo-50 border border-indigo-200 rounded-lg px-3.5 py-2 text-xs text-indigo-900">
                            <Sparkles className="h-4 w-4 text-indigo-600 shrink-0" />
                            <span>
                                Menampilkan <strong>Keseluruhan Hari Tercatat</strong>:{" "}
                                <strong>{formatDateKey(effectiveStartKey, "d MMMM yyyy")}</strong>{" "}
                                s/d{" "}
                                <strong>{formatDateKey(effectiveEndKey, "d MMMM yyyy")}</strong>{" "}
                                ({totalCalendarDaysRef} hari kalender •{" "}
                                <strong>{totalWorkdaysRef} hari kerja</strong> Senin–Jumat)
                            </span>
                        </div>
                    )}

                    {periodMode === "range" && (
                        <div className="text-xs text-gray-500 font-medium">
                            Acuan hitungan:{" "}
                            <strong className="text-gray-800">{totalWorkdaysRef} hari kerja</strong>{" "}
                            (Senin–Jumat)
                            {cappedToToday && (
                                <span className="ml-1 text-indigo-600 font-semibold">
                                    • dihitung s/d hari ini ({formatDateKey(effectiveEndKey)})
                                </span>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-xl p-4 border border-gray-100 shadow-xs flex items-start justify-between gap-3">
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                            Karyawan Dianalisa
                        </p>
                        <p className="text-2xl font-black text-gray-900 mt-1">
                            {kpiStats.total}{" "}
                            <span className="text-xs font-semibold text-gray-400">Orang</span>
                        </p>
                        <p className="text-[11px] text-gray-500 mt-1">
                            Rata-rata kehadiran: <strong className="text-indigo-700">{kpiStats.avgRate}%</strong>
                        </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                        <Users className="h-5 w-5" />
                    </div>
                </div>

                <div className="bg-white rounded-xl p-4 border border-emerald-100 shadow-xs flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">
                            Paling Rajin (#1)
                        </p>
                        <p className="text-base font-black text-gray-900 mt-1 truncate" title={kpiStats.topEmployee?.nama}>
                            {kpiStats.topEmployee ? kpiStats.topEmployee.nama : "-"}
                        </p>
                        <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                            {kpiStats.topEmployee
                                ? `${kpiStats.topEmployee.attendanceRate}% • ${kpiStats.topEmployee.weekdayPresentDays}/${kpiStats.topEmployee.totalWorkdaysRef} hari kerja`
                                : "Belum ada data hadir"}
                        </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <Award className="h-5 w-5" />
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() =>
                        setCategoryFilter(
                            categoryFilter === "sangat_rajin" ? "all" : "sangat_rajin"
                        )
                    }
                    className={`bg-white rounded-xl p-4 border shadow-xs flex items-start justify-between gap-3 text-left transition-all cursor-pointer ${
                        categoryFilter === "sangat_rajin"
                            ? "border-blue-400 ring-2 ring-blue-100"
                            : "border-blue-100 hover:border-blue-300"
                    }`}
                >
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                            Rajin &amp; Sangat Rajin (≥75%)
                        </p>
                        <p className="text-2xl font-black text-gray-900 mt-1">
                            {kpiStats.diligentCount}{" "}
                            <span className="text-xs font-semibold text-gray-400">Orang</span>
                        </p>
                        <p className="text-[11px] text-gray-500 mt-1">
                            {kpiStats.total > 0
                                ? `${Math.round((kpiStats.diligentCount / kpiStats.total) * 100)}% dari total karyawan`
                                : "0%"}
                        </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <UserCheck className="h-5 w-5" />
                    </div>
                </button>

                <button
                    type="button"
                    onClick={() =>
                        setCategoryFilter(categoryFilter === "jarang" ? "all" : "jarang")
                    }
                    className={`bg-white rounded-xl p-4 border shadow-xs flex items-start justify-between gap-3 text-left transition-all cursor-pointer ${
                        categoryFilter === "jarang"
                            ? "border-rose-400 ring-2 ring-rose-100"
                            : "border-rose-100 hover:border-rose-300"
                    }`}
                >
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
                            Jarang / Belum Absen (&lt;50%)
                        </p>
                        <p className="text-2xl font-black text-gray-900 mt-1">
                            {kpiStats.lowCount}{" "}
                            <span className="text-xs font-semibold text-gray-400">Orang</span>
                        </p>
                        <p className="text-[11px] text-rose-600/80 font-medium mt-1">
                            Klik kartu untuk filter daftar ini
                        </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                        <UserX className="h-5 w-5" />
                    </div>
                </button>
            </div>

            {/* Filter & Ranking Table */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                <div className="p-4 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-gray-50/60">
                    <div className="flex flex-wrap items-center gap-2.5 flex-1">
                        <div className="relative w-full sm:w-64">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                            <Input
                                placeholder="Cari nama, NIK, atau dept..."
                                className="pl-9 h-9 text-xs bg-white"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                        </div>

                        <Select
                            value={categoryFilter}
                            onValueChange={(v) => setCategoryFilter(v as CategoryFilter)}
                        >
                            <SelectTrigger className="w-[195px] h-9 text-xs bg-white font-semibold">
                                <ListFilter className="h-3.5 w-3.5 mr-1 text-gray-500 shrink-0" />
                                <SelectValue placeholder="Filter Kategori" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Semua Kategori</SelectItem>
                                <SelectItem value="sangat_rajin">Sangat Rajin (≥90%)</SelectItem>
                                <SelectItem value="rajin">Rajin (75%–89%)</SelectItem>
                                <SelectItem value="cukup">Cukup (50%–74%)</SelectItem>
                                <SelectItem value="jarang">Jarang / Belum Absen (&lt;50%)</SelectItem>
                                <SelectItem value="tidak_pernah">Belum Pernah Absen (0%)</SelectItem>
                            </SelectContent>
                        </Select>

                        <Select
                            value={sortBy}
                            onValueChange={(v) => setSortBy(v as SortOption)}
                        >
                            <SelectTrigger className="w-[215px] h-9 text-xs bg-white font-semibold">
                                <SelectValue placeholder="Urutkan" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="diligence_desc">Urut: Paling Rajin (Tertinggi)</SelectItem>
                                <SelectItem value="diligence_asc">Urut: Paling Jarang (Terendah)</SelectItem>
                                <SelectItem value="ontime_desc">Urut: Tepat Waktu Terbanyak</SelectItem>
                                <SelectItem value="late_desc">Urut: Telat Terbanyak</SelectItem>
                                <SelectItem value="complete_desc">Urut: Absen Lengkap Terbanyak</SelectItem>
                                <SelectItem value="name_asc">Urut: Nama (A–Z)</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={includeResigned}
                            onChange={(e) => setIncludeResigned(e.target.checked)}
                            className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                        />
                        Sertakan Karyawan Resign
                    </label>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left whitespace-nowrap">
                        <thead className="bg-slate-900 text-white font-bold uppercase text-[10px] tracking-wider">
                            <tr>
                                <th className="px-4 py-3.5 text-center w-14">RANK</th>
                                <th className="px-4 py-3.5">NAMA KARYAWAN</th>
                                <th className="px-4 py-3.5 min-w-[200px]">TINGKAT KERAJINAN</th>
                                <th className="px-4 py-3.5 text-center">HADIR KERJA</th>
                                <th className="px-4 py-3.5 text-center">TEPAT / TELAT</th>
                                <th className="px-4 py-3.5 text-center">ABSEN LENGKAP</th>
                                <th className="px-4 py-3.5 text-center">IZIN / SAKIT / CUTI</th>
                                <th className="px-4 py-3.5 text-center">TIDAK ABSEN</th>
                                <th className="px-4 py-3.5 text-center">ABSEN TERAKHIR</th>
                                <th className="px-4 py-3.5 text-center">DETAIL HARI</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {isLoadingAttendance ? (
                                <tr>
                                    <td colSpan={10} className="px-6 py-12 text-center text-gray-400">
                                        Memuat data absensi karyawan...
                                    </td>
                                </tr>
                            ) : filteredAndSortedRows.length === 0 ? (
                                <tr>
                                    <td colSpan={10} className="px-6 py-12 text-center text-gray-400 italic">
                                        Tidak ada karyawan yang sesuai dengan filter saat ini.
                                    </td>
                                </tr>
                            ) : (
                                filteredAndSortedRows.map((row, idx) => {
                                    const showMedal =
                                        sortBy === "diligence_desc" &&
                                        categoryFilter === "all" &&
                                        !searchQuery.trim() &&
                                        row.totalPresentDays > 0;
                                    const rankBadge =
                                        showMedal && idx === 0
                                            ? "🥇"
                                            : showMedal && idx === 1
                                            ? "🥈"
                                            : showMedal && idx === 2
                                            ? "🥉"
                                            : `#${idx + 1}`;

                                    return (
                                        <tr
                                            key={row.userId}
                                            className="hover:bg-indigo-50/30 transition-colors"
                                        >
                                            <td className="px-4 py-3 text-center font-black text-xs text-slate-700">
                                                <span className={showMedal && idx < 3 ? "text-base" : ""}>
                                                    {rankBadge}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="flex flex-col">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="font-bold text-gray-900 text-xs">
                                                            {row.nama}
                                                        </span>
                                                        {row.isResigned && (
                                                            <span className="text-[9px] font-bold bg-gray-100 text-gray-500 border border-gray-200 px-1.5 py-0.5 rounded">
                                                                RESIGN
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span className="text-[10px] text-gray-500 font-medium">
                                                        {row.dept} • NIK: {row.nik}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="space-y-1.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span
                                                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${getCategoryBadgeClass(
                                                                row.category
                                                            )}`}
                                                        >
                                                            {row.categoryLabel}
                                                        </span>
                                                        <span className="text-xs font-black text-gray-800">
                                                            {row.attendanceRate}%
                                                        </span>
                                                    </div>
                                                    <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                                                        <div
                                                            className={`h-full rounded-full transition-all ${getProgressBarClass(
                                                                row.category
                                                            )}`}
                                                            style={{
                                                                width: `${Math.max(
                                                                    row.totalPresentDays > 0 ? 4 : 0,
                                                                    row.attendanceRate
                                                                )}%`,
                                                            }}
                                                        />
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <div className="flex flex-col items-center">
                                                    <span className="font-black text-xs text-slate-900">
                                                        {row.weekdayPresentDays}{" "}
                                                        <span className="font-normal text-gray-400">
                                                            / {row.totalWorkdaysRef} hari
                                                        </span>
                                                    </span>
                                                    {row.weekendPresentDays > 0 && (
                                                        <span className="text-[10px] font-bold text-orange-700 bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded mt-0.5">
                                                            +{row.weekendPresentDays} Weekend
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <div className="flex items-center justify-center gap-1.5">
                                                    <span
                                                        className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded"
                                                        title="Jumlah hari hadir tepat waktu"
                                                    >
                                                        <CheckCircle2 className="h-3 w-3" />
                                                        {row.onTimeDays}
                                                    </span>
                                                    <span
                                                        className={`inline-flex items-center gap-0.5 text-[11px] font-bold px-2 py-0.5 rounded border ${
                                                            row.lateDays > 0
                                                                ? "text-amber-700 bg-amber-50 border-amber-200"
                                                                : "text-gray-400 bg-gray-50 border-gray-200"
                                                        }`}
                                                        title="Jumlah hari terlambat"
                                                    >
                                                        <Clock className="h-3 w-3" />
                                                        {row.lateDays}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <div className="flex flex-col items-center">
                                                    <span className="text-xs font-extrabold text-indigo-700">
                                                        {row.completeTapDays} hari
                                                    </span>
                                                    {row.forgotCheckOutDays > 0 ? (
                                                        <span className="text-[10px] font-semibold text-rose-600">
                                                            {row.forgotCheckOutDays} lupa pulang
                                                        </span>
                                                    ) : row.totalPresentDays > 0 ? (
                                                        <span className="text-[10px] font-semibold text-emerald-600">
                                                            100% tertib
                                                        </span>
                                                    ) : (
                                                        <span className="text-[10px] text-gray-400">-</span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-center text-xs">
                                                {row.sickDays + row.permissionDays + row.cutiDays > 0 ? (
                                                    <div className="flex flex-wrap items-center justify-center gap-1">
                                                        {row.sickDays > 0 && (
                                                            <span className="text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200 px-1.5 py-0.5 rounded">
                                                                S:{row.sickDays}
                                                            </span>
                                                        )}
                                                        {row.permissionDays > 0 && (
                                                            <span className="text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200 px-1.5 py-0.5 rounded">
                                                                I:{row.permissionDays}
                                                            </span>
                                                        )}
                                                        {row.cutiDays > 0 && (
                                                            <span className="text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200 px-1.5 py-0.5 rounded">
                                                                C:{row.cutiDays}
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-gray-300">-</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <span
                                                    className={`text-xs font-black px-2 py-0.5 rounded ${
                                                        row.missedWorkdays === 0
                                                            ? "text-emerald-700 bg-emerald-50"
                                                            : row.missedWorkdays <= 2
                                                            ? "text-amber-700 bg-amber-50"
                                                            : "text-rose-700 bg-rose-50"
                                                    }`}
                                                >
                                                    {row.missedWorkdays} hari
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <div className="flex flex-col items-center">
                                                    <span className="text-xs font-bold text-gray-700">
                                                        {formatDateKey(row.lastAttendanceDate)}
                                                    </span>
                                                    {periodMode === "all" && row.firstAttendanceDate && (
                                                        <span className="text-[10px] text-gray-400">
                                                            Awal: {formatDateKey(row.firstAttendanceDate)}
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() => {
                                                        setDetailEmployeeId(row.userId);
                                                        setDetailViewFilter("all_workdays");
                                                    }}
                                                    className="h-8 text-xs font-bold gap-1 border-indigo-200 text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                                                >
                                                    <Eye className="h-3.5 w-3.5" />
                                                    Lihat Hari
                                                </Button>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Legend Footer */}
                <div className="px-4 py-3 bg-gray-50 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="font-bold text-gray-700">Keterangan Kategori:</span>
                        <span>
                            <strong className="text-emerald-700">Sangat Rajin</strong> ≥90%
                        </span>
                        <span>
                            <strong className="text-blue-700">Rajin</strong> 75%–89%
                        </span>
                        <span>
                            <strong className="text-amber-700">Cukup</strong> 50%–74%
                        </span>
                        <span>
                            <strong className="text-orange-700">Jarang Absen</strong> 1%–49%
                        </span>
                        <span>
                            <strong className="text-rose-700">Belum Absen</strong> 0%
                        </span>
                    </div>
                    <span>
                        Menampilkan <strong>{filteredAndSortedRows.length}</strong> dari{" "}
                        <strong>{computedRows.length}</strong> karyawan
                    </span>
                </div>
            </div>

            {/* Modal Detail Per Hari Untuk Karyawan Terpilih */}
            <Dialog
                open={detailEmployee !== null}
                onOpenChange={(open) => {
                    if (!open) setDetailEmployeeId(null);
                }}
            >
                <DialogContent className="max-w-4xl max-h-[88vh] flex flex-col">
                    <DialogHeader>
                        <DialogTitle className="text-lg font-black text-gray-900 flex items-center gap-2">
                            <UserCheck className="h-5 w-5 text-indigo-600" />
                            Rincian Absensi Harian — {detailEmployee?.nama}
                        </DialogTitle>
                        <DialogDescription className="text-xs">
                            {detailEmployee?.dept} • NIK: {detailEmployee?.nik} • Periode:{" "}
                            <strong>{formatDateKey(effectiveStartKey, "d MMM yyyy")}</strong> s/d{" "}
                            <strong>{formatDateKey(effectiveEndKey, "d MMM yyyy")}</strong>
                        </DialogDescription>
                    </DialogHeader>

                    {detailEmployee && (
                        <>
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 py-2">
                                <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 text-center">
                                    <div className="text-[10px] font-bold text-emerald-700 uppercase">
                                        Hadir Kerja
                                    </div>
                                    <div className="text-base font-black text-emerald-900">
                                        {detailEmployee.weekdayPresentDays} / {detailEmployee.totalWorkdaysRef}
                                    </div>
                                </div>
                                <div className="bg-blue-50 border border-blue-200 rounded-lg p-2.5 text-center">
                                    <div className="text-[10px] font-bold text-blue-700 uppercase">
                                        Tepat Waktu
                                    </div>
                                    <div className="text-base font-black text-blue-900">
                                        {detailEmployee.onTimeDays} hari
                                    </div>
                                </div>
                                <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-center">
                                    <div className="text-[10px] font-bold text-amber-700 uppercase">
                                        Telat
                                    </div>
                                    <div className="text-base font-black text-amber-900">
                                        {detailEmployee.lateDays} hari
                                    </div>
                                </div>
                                <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-2.5 text-center">
                                    <div className="text-[10px] font-bold text-indigo-700 uppercase">
                                        Absen Lengkap
                                    </div>
                                    <div className="text-base font-black text-indigo-900">
                                        {detailEmployee.completeTapDays} hari
                                    </div>
                                </div>
                                <div className="bg-rose-50 border border-rose-200 rounded-lg p-2.5 text-center">
                                    <div className="text-[10px] font-bold text-rose-700 uppercase">
                                        Tidak Absen
                                    </div>
                                    <div className="text-base font-black text-rose-900">
                                        {detailEmployee.missedWorkdays} hari
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pb-2">
                                <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                                    <button
                                        type="button"
                                        onClick={() => setDetailViewFilter("all_workdays")}
                                        className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                                            detailViewFilter === "all_workdays"
                                                ? "bg-white text-indigo-700 shadow-2xs"
                                                : "text-gray-500 hover:text-gray-800"
                                        }`}
                                    >
                                        Semua Hari Kerja (Termasuk Tidak Absen)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setDetailViewFilter("recorded_only")}
                                        className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                                            detailViewFilter === "recorded_only"
                                                ? "bg-white text-indigo-700 shadow-2xs"
                                                : "text-gray-500 hover:text-gray-800"
                                        }`}
                                    >
                                        Hanya Hari Tercatat ({detailEmployee.dayMap.size})
                                    </button>
                                </div>
                                <span className="text-[11px] text-gray-500 font-medium">
                                    Total {detailDaysList.length} baris hari
                                </span>
                            </div>

                            <div className="flex-1 overflow-y-auto border border-gray-200 rounded-lg">
                                <table className="w-full text-xs text-left whitespace-nowrap">
                                    <thead className="bg-gray-50 text-gray-600 font-bold uppercase text-[10px] sticky top-0 border-b">
                                        <tr>
                                            <th className="px-3 py-2.5">HARI &amp; TANGGAL</th>
                                            <th className="px-3 py-2.5 text-center">STATUS</th>
                                            <th className="px-3 py-2.5 text-center">MASUK</th>
                                            <th className="px-3 py-2.5 text-center">PULANG</th>
                                            <th className="px-3 py-2.5 text-center">KELENGKAPAN</th>
                                            <th className="px-3 py-2.5">SHIFT / CATATAN</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {detailDaysList.map((d) => (
                                            <tr
                                                key={d.dateKey}
                                                className={
                                                    d.statusType === "absent"
                                                        ? "bg-rose-50/30"
                                                        : d.statusType === "weekend_present"
                                                        ? "bg-orange-50/30"
                                                        : "hover:bg-gray-50"
                                                }
                                            >
                                                <td className="px-3 py-2 font-bold text-gray-800">
                                                    {d.dayLabel}
                                                </td>
                                                <td className="px-3 py-2 text-center">
                                                    {d.statusType === "ontime" && (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                                            <CheckCircle2 className="h-3 w-3" />
                                                            Tepat Waktu
                                                        </span>
                                                    )}
                                                    {d.statusType === "late" && (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                                            <Clock className="h-3 w-3" />
                                                            Telat
                                                        </span>
                                                    )}
                                                    {d.statusType === "weekend_present" && (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-800">
                                                            Weekend / Lembur
                                                        </span>
                                                    )}
                                                    {d.statusType === "sick" && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800">
                                                            Sakit
                                                        </span>
                                                    )}
                                                    {d.statusType === "permission" && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800">
                                                            Izin
                                                        </span>
                                                    )}
                                                    {d.statusType === "cuti" && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800">
                                                            Cuti
                                                        </span>
                                                    )}
                                                    {d.statusType === "off" && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-600">
                                                            Off / Libur
                                                        </span>
                                                    )}
                                                    {d.statusType === "absent" && (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                                            <XCircle className="h-3 w-3" />
                                                            Tidak Absen
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-center font-mono font-bold text-emerald-700">
                                                    {d.checkInStr}
                                                </td>
                                                <td className="px-3 py-2 text-center font-mono font-bold text-rose-700">
                                                    {d.checkOutStr}
                                                </td>
                                                <td className="px-3 py-2 text-center">
                                                    {d.isCompleteTap ? (
                                                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                                                            Lengkap
                                                        </span>
                                                    ) : d.isOngoingToday ? (
                                                        <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                                                            Sedang Kerja
                                                        </span>
                                                    ) : d.isForgotCheckOut ? (
                                                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                                                            <AlertTriangle className="h-3 w-3" />
                                                            Lupa Pulang
                                                        </span>
                                                    ) : (
                                                        <span className="text-gray-300">-</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-gray-600 max-w-[240px] truncate" title={d.notes || d.shiftName}>
                                                    {d.shiftName !== "-" ? (
                                                        <span className="font-semibold text-gray-800 mr-1.5">
                                                            {d.shiftName}
                                                        </span>
                                                    ) : null}
                                                    {d.notes && (
                                                        <span className="text-gray-500 italic">
                                                            {d.notes}
                                                        </span>
                                                    )}
                                                    {d.shiftName === "-" && !d.notes && "-"}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
