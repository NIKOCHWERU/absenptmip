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
    Camera,
    ChevronDown,
    ChevronUp,
    LayoutList,
    Table as TableIcon,
    MapPin,
    FileDown,
    Printer,
    Upload,
    RotateCcw,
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
import { resolveFileUrl } from "@/lib/utils";
import { resolveEffectiveDayShift } from "@/lib/attendance";
import { exportDiligenceHtmlForPrint, DiligencePdfEmployee } from "@/lib/diligencePdfExport";

interface AttendanceDiligenceTabProps {
    isActive: boolean;
    users: User[] | undefined;
    allResignations: any[] | undefined;
    config: any;
    namaPt: string;
    isAdminUser: (u: any) => boolean;
    isResignedUser: (u: any) => boolean;
    onOpenBulkImport?: () => void;
    bulkUndoStatus?: { canUndo: boolean; timestamp?: string; inserted?: number; updated?: number };
    onUndoBulkImport?: () => void;
    isUndoingBulkImport?: boolean;
}

type PeriodMode = "all" | "range";
type DisplayMode = "cards" | "table";
type SortOption =
    | "diligence_desc"
    | "diligence_asc"
    | "photo_desc"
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
    | "tidak_pernah"
    | "belum_bergabung";

interface DayDetailItem {
    dateKey: string;
    dayLabel: string;
    shortDateLabel: string;
    isWeekend: boolean;
    statusType:
        | "ontime"
        | "late"
        | "weekend_present"
        | "sick"
        | "permission"
        | "cuti"
        | "off"
        | "absent"
        | "not_joined";
    checkInStr: string;
    checkOutStr: string;
    checkInPhoto: string | null;
    checkOutPhoto: string | null;
    lateReasonPhoto: string | null;
    locationStr: string;
    shiftName: string;
    hasPhotoProof: boolean;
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
    joinDateKey: string | null;
    isNotYetJoined: boolean;
    weekdayPresentDays: number;
    weekendPresentDays: number;
    totalPresentDays: number;
    photoProofDays: number;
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

interface PhotoLightboxData {
    employeeName: string;
    dept: string;
    dayLabel: string;
    photoLabel: string;
    photoUrl: string;
    timeStr: string;
    locationStr: string;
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
    if (typeof dateVal === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateVal.trim())) {
        return dateVal.trim();
    }
    if (typeof dateVal === "string") {
        const trimmed = dateVal.trim();
        // Support DD/MM/YYYY or DD-MM-YYYY
        const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
        if (dmy) {
            return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
        }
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
    onOpenBulkImport,
    bulkUndoStatus,
    onUndoBulkImport,
    isUndoingBulkImport,
}: AttendanceDiligenceTabProps) {
    const { toast } = useToast();
    const todayKey = format(new Date(), "yyyy-MM-dd");

    const [periodMode, setPeriodMode] = useState<PeriodMode>("range");
    const [displayMode, setDisplayMode] = useState<DisplayMode>("cards");
    const [rangeStartDate, setRangeStartDate] = useState<string>(() => {
        const now = new Date();
        return format(new Date(now.getFullYear(), now.getMonth(), 1), "yyyy-MM-dd");
    });
    const [rangeEndDate, setRangeEndDate] = useState<string>(todayKey);
    const [searchQuery, setSearchQuery] = useState("");
    const [sortBy, setSortBy] = useState<SortOption>("diligence_desc");
    const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");

    // Inline expanded cards state (per employee)
    const [expandedUserIds, setExpandedUserIds] = useState<Record<number, boolean>>({});
    const [cardDayFilter, setCardDayFilter] = useState<"all_workdays" | "recorded_only">("all_workdays");

    // Modal detail & lightbox
    const [detailEmployeeId, setDetailEmployeeId] = useState<number | null>(null);
    const [detailViewFilter, setDetailViewFilter] = useState<"all_workdays" | "recorded_only">("all_workdays");
    const [lightboxPhoto, setLightboxPhoto] = useState<PhotoLightboxData | null>(null);
    const [isExportingExcel, setIsExportingExcel] = useState(false);
    const [isExportingPdf, setIsExportingPdf] = useState(false);
    const [pdfProgress, setPdfProgress] = useState("");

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
        weekdaysInPeriod,
        totalWorkdaysRef,
        totalCalendarDaysRef,
        cappedToToday,
    } = useMemo(() => {
        const records = attendanceList || [];
        // Selalu kecualikan admin & karyawan resign
        const targetUsers = (users || []).filter(
            (u) => !isAdminUser(u) && !isResignedUser(u)
        );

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
            if (effEnd > todayKey && effStart <= todayKey) {
                effEnd = todayKey;
                wasCapped = true;
            }
        }

        const weekdaysList =
            periodMode === "range"
                ? getWeekdaysBetween(effStart, effEnd > todayKey ? todayKey : effEnd)
                : getWeekdaysBetween(effStart, effEnd);
        const calendarDaysInPeriod = getAllDaysBetween(effStart, effEnd);
        const workdaysCount = weekdaysList.length;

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
            let photoProofDays = 0;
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

            const weekdayShiftSet = new Set<string>();
            const weekdayShiftCounts = new Map<string, number>();
            let latestWeekdayShift = "";
            for (const dKey of sortedDateKeys) {
                const dObj = parseDateKeyNoon(dKey);
                const dow = dObj.getDay();
                if (dow === 0 || dow === 6) continue;
                const dayRecs = userDateMap.get(dKey) || [];
                for (const rec of dayRecs) {
                    const s = rec.shift?.trim();
                    if (s && s !== "-") {
                        weekdayShiftSet.add(s);
                        weekdayShiftCounts.set(s, (weekdayShiftCounts.get(s) || 0) + 1);
                        latestWeekdayShift = s;
                    }
                }
            }
            let primaryWeekdayShift = latestWeekdayShift;
            let bestShiftCount = 0;
            weekdayShiftCounts.forEach((cnt, sName) => {
                if (cnt > bestShiftCount) {
                    bestShiftCount = cnt;
                    primaryWeekdayShift = sName;
                }
            });

            for (const dKey of sortedDateKeys) {
                const dayRecs = userDateMap.get(dKey) || [];
                const dObj = parseDateKeyNoon(dKey);
                const dow = dObj.getDay();
                const isWeekend = dow === 0 || dow === 6;

                const presentRecs = dayRecs.filter(
                    (a) =>
                        (a.checkIn || a.status === "present" || a.status === "late") &&
                        (
                            !["sick", "permission", "cuti", "off", "absent"].includes(a.status || "") ||
                            // Kehadiran di akhir pekan yang berakhir via tombol Pulang Cepat (permission)
                            // tetap merupakan kerja lembur akhir pekan yang sah
                            (isWeekend &&
                                a.status === "permission" &&
                                Boolean(a.checkIn) &&
                                !/sebelum kerja/i.test(a.notes || ""))
                        )
                );

                const isPresent = presentRecs.length > 0;
                const firstRec = presentRecs[0] || dayRecs[0];
                const checkInRec = dayRecs.find((r) => r.checkIn);
                const checkOutRec = [...dayRecs].reverse().find((r) => r.checkOut);

                const checkInPhoto = dayRecs.find((r) => r.checkInPhoto)?.checkInPhoto || null;
                const checkOutPhoto = [...dayRecs].reverse().find((r) => r.checkOutPhoto)?.checkOutPhoto || null;
                const lateReasonPhoto = dayRecs.find((r) => r.lateReasonPhoto)?.lateReasonPhoto || null;
                const hasPhotoProof = Boolean(checkInPhoto || checkOutPhoto || lateReasonPhoto);

                const locationStr =
                    dayRecs.find((r) => r.checkInLocation)?.checkInLocation ||
                    dayRecs.find((r) => r.checkOutLocation)?.checkOutLocation ||
                    "";

                const combinedNotes = dayRecs
                    .map((r) => r.notes || r.lateReason || "")
                    .filter(Boolean)
                    .join(" • ");

                const rawShiftName =
                    dayRecs.find((r) => r.shift && r.shift !== "-")?.shift || "-";
                const isOvertimeDay =
                    isWeekend || dayRecs.some((r) => /lembur|\bspl\b/i.test(r.notes || ""));
                const shiftName = resolveEffectiveDayShift({
                    rawShift: rawShiftName,
                    userShift: (user as any).shift,
                    weekdayShifts: weekdayShiftSet,
                    primaryWeekdayShift,
                    isWeekend,
                    isOvertime: isOvertimeDay,
                });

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

                    if (hasPhotoProof) {
                        photoProofDays++;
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
                        shortDateLabel: format(dObj, "d MMM", { locale: id }),
                        isWeekend,
                        statusType: isWeekend
                            ? "weekend_present"
                            : isLate
                            ? "late"
                            : "ontime",
                        checkInStr: formatTimeOnly(checkInRec?.checkIn),
                        checkOutStr: formatTimeOnly(checkOutRec?.checkOut),
                        checkInPhoto,
                        checkOutPhoto,
                        lateReasonPhoto,
                        locationStr,
                        shiftName,
                        hasPhotoProof,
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
                        shortDateLabel: format(dObj, "d MMM", { locale: id }),
                        isWeekend,
                        statusType,
                        checkInStr: formatTimeOnly(checkInRec?.checkIn),
                        checkOutStr: formatTimeOnly(checkOutRec?.checkOut),
                        checkInPhoto,
                        checkOutPhoto,
                        lateReasonPhoto,
                        locationStr,
                        shiftName,
                        hasPhotoProof,
                        isCompleteTap: false,
                        isForgotCheckOut: false,
                        isOngoingToday: false,
                        notes: combinedNotes,
                    });
                }
            }

            const totalPresentDays = weekdayPresentDays + weekendPresentDays;

            const rawJoinDate = (user as any).joinDate;
            const parsedJoinKey = rawJoinDate ? toDateKey(rawJoinDate) : "";
            const joinDateKey = parsedJoinKey || null;
            const isUnregisteredOnly =
                (user as any).registrationStatus &&
                (user as any).registrationStatus !== "approved" &&
                totalPresentDays === 0;
            const isNotYetJoined =
                isUnregisteredOnly ||
                Boolean(joinDateKey && effEnd && joinDateKey > effEnd && totalPresentDays === 0);

            // Hitung hari kerja khusus karyawan ini (mulai sejak tanggal bergabung jika bergabung di tengah rentang)
            let empWorkdaysCount = workdaysCount;
            if (isNotYetJoined) {
                empWorkdaysCount = 0;
            } else if (joinDateKey && joinDateKey > effStart) {
                empWorkdaysCount = weekdaysList.filter(
                    (wk) => wk >= joinDateKey || userDateMap.has(wk)
                ).length;
            }

            const missedWorkdays = isNotYetJoined
                ? 0
                : Math.max(
                      0,
                      empWorkdaysCount - weekdayPresentDays - sickDays - permissionDays - cutiDays
                  );

            const attendanceRate =
                !isNotYetJoined && empWorkdaysCount > 0
                    ? Math.min(100, Math.round((weekdayPresentDays / empWorkdaysCount) * 100))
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
            if (isNotYetJoined) {
                category = "belum_bergabung";
                categoryLabel = "Belum Bergabung";
            } else if (totalPresentDays === 0) {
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
                isResigned: false,
                joinDateKey,
                isNotYetJoined,
                weekdayPresentDays,
                weekendPresentDays,
                totalPresentDays,
                photoProofDays,
                onTimeDays,
                lateDays,
                completeTapDays,
                forgotCheckOutDays,
                sickDays,
                permissionDays,
                cutiDays,
                missedWorkdays,
                totalWorkdaysRef: empWorkdaysCount,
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
            weekdaysInPeriod: weekdaysList,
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
            // Selalu taruh karyawan yang belum bergabung di paling bawah agar tidak mengganggu ranking
            if (a.isNotYetJoined !== b.isNotYetJoined) {
                return a.isNotYetJoined ? 1 : -1;
            }
            if (sortBy === "diligence_desc") {
                if (b.attendanceRate !== a.attendanceRate)
                    return b.attendanceRate - a.attendanceRate;
                if (b.weekdayPresentDays !== a.weekdayPresentDays)
                    return b.weekdayPresentDays - a.weekdayPresentDays;
                if (b.photoProofDays !== a.photoProofDays)
                    return b.photoProofDays - a.photoProofDays;
                if (b.onTimeDays !== a.onTimeDays) return b.onTimeDays - a.onTimeDays;
                return a.nama.localeCompare(b.nama, "id");
            }
            if (sortBy === "diligence_asc") {
                if (a.attendanceRate !== b.attendanceRate)
                    return a.attendanceRate - b.attendanceRate;
                if (a.weekdayPresentDays !== b.weekdayPresentDays)
                    return a.weekdayPresentDays - b.weekdayPresentDays;
                return a.nama.localeCompare(b.nama, "id");
            }
            if (sortBy === "photo_desc") {
                if (b.photoProofDays !== a.photoProofDays)
                    return b.photoProofDays - a.photoProofDays;
                return b.attendanceRate - a.attendanceRate;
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

    const kpiStats = useMemo(() => {
        const joinedRows = computedRows.filter((r) => !r.isNotYetJoined);
        const total = joinedRows.length;
        const ranked = [...joinedRows].sort((a, b) => {
            if (b.attendanceRate !== a.attendanceRate)
                return b.attendanceRate - a.attendanceRate;
            if (b.weekdayPresentDays !== a.weekdayPresentDays)
                return b.weekdayPresentDays - a.weekdayPresentDays;
            if (b.photoProofDays !== a.photoProofDays)
                return b.photoProofDays - a.photoProofDays;
            return b.onTimeDays - a.onTimeDays;
        });
        const topEmployee = ranked.length > 0 && ranked[0].totalPresentDays > 0 ? ranked[0] : null;
        const diligentCount = joinedRows.filter(
            (r) => r.category === "sangat_rajin" || r.category === "rajin"
        ).length;
        const lowCount = joinedRows.filter(
            (r) => r.category === "jarang" || r.category === "tidak_pernah"
        ).length;
        const avgRate =
            total > 0
                ? Math.round(
                      joinedRows.reduce((acc, r) => acc + r.attendanceRate, 0) / total
                  )
                : 0;
        return { total, topEmployee, diligentCount, lowCount, avgRate };
    }, [computedRows]);

    const buildDaysListForEmployee = (
        emp: EmployeeDiligenceRow,
        filterMode: "all_workdays" | "recorded_only"
    ): DayDetailItem[] => {
        if (filterMode === "recorded_only") {
            return Array.from(emp.dayMap.values()).sort((a, b) =>
                b.dateKey.localeCompare(a.dateKey)
            );
        }

        const keySet = new Set<string>(weekdaysInPeriod);
        emp.dayMap.forEach((_, k) => keySet.add(k));

        return Array.from(keySet)
            .sort((a, b) => b.localeCompare(a))
            .map((k) => {
                const existing = emp.dayMap.get(k);
                if (existing) return existing;
                const dObj = parseDateKeyNoon(k);
                const dow = dObj.getDay();
                const isBeforeJoin =
                    emp.isNotYetJoined || Boolean(emp.joinDateKey && k < emp.joinDateKey);
                return {
                    dateKey: k,
                    dayLabel: format(dObj, "EEEE, d MMM yyyy", { locale: id }),
                    shortDateLabel: format(dObj, "d MMM", { locale: id }),
                    isWeekend: dow === 0 || dow === 6,
                    statusType: isBeforeJoin ? "not_joined" : "absent",
                    checkInStr: "-",
                    checkOutStr: "-",
                    checkInPhoto: null,
                    checkOutPhoto: null,
                    lateReasonPhoto: null,
                    locationStr: "",
                    shiftName: "-",
                    hasPhotoProof: false,
                    isCompleteTap: false,
                    isForgotCheckOut: false,
                    isOngoingToday: false,
                    notes: isBeforeJoin && emp.joinDateKey
                        ? `Bergabung ${formatDateKey(emp.joinDateKey)}`
                        : "",
                };
            });
    };

    const detailEmployee = useMemo(() => {
        if (detailEmployeeId === null) return null;
        return computedRows.find((r) => r.userId === detailEmployeeId) || null;
    }, [computedRows, detailEmployeeId]);

    const detailDaysList = useMemo((): DayDetailItem[] => {
        if (!detailEmployee) return [];
        return buildDaysListForEmployee(detailEmployee, detailViewFilter);
    }, [detailEmployee, detailViewFilter, weekdaysInPeriod]);

    const toggleExpandEmployee = (userId: number) => {
        setExpandedUserIds((prev) => ({
            ...prev,
            [userId]: !prev[userId],
        }));
    };

    const allExpanded =
        filteredAndSortedRows.length > 0 &&
        filteredAndSortedRows.every((r) => Boolean(expandedUserIds[r.userId]));

    const handleToggleAllExpanded = () => {
        if (allExpanded) {
            setExpandedUserIds({});
        } else {
            const next: Record<number, boolean> = {};
            filteredAndSortedRows.forEach((r) => {
                next[r.userId] = true;
            });
            setExpandedUserIds(next);
        }
    };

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
                    "JABATAN / DEPT",
                    "NIK",
                    "KEHADIRAN",
                    "LEMBUR",
                    "PERSENTASE",
                    "STATUS KERAJINAN",
                    "BUKTI FOTO (HARI)",
                    "TEPAT WAKTU",
                    "TELAT",
                    "ABSEN LENGKAP (IN & OUT)",
                    "LUPA PULANG",
                    "SAKIT",
                    "IZIN",
                    "CUTI",
                    "TIDAK ABSEN",
                    "ABSEN TERAKHIR",
                ],
                ...filteredAndSortedRows.map((row, idx) => [
                    row.isNotYetJoined ? "-" : idx + 1,
                    row.nama,
                    row.dept,
                    row.nik,
                    row.isNotYetJoined
                        ? "Belum Bergabung"
                        : `${row.weekdayPresentDays} / ${row.totalWorkdaysRef} Hari`,
                    row.weekendPresentDays > 0
                        ? `${row.weekendPresentDays} Kali Lembur`
                        : "-",
                    row.isNotYetJoined ? "-" : `${row.attendanceRate}%`,
                    row.categoryLabel,
                    row.photoProofDays > 0 ? `${row.photoProofDays} Hari` : "-",
                    row.isNotYetJoined ? "-" : row.onTimeDays,
                    row.isNotYetJoined ? "-" : row.lateDays,
                    row.isNotYetJoined ? "-" : row.completeTapDays,
                    row.isNotYetJoined ? "-" : row.forgotCheckOutDays,
                    row.isNotYetJoined ? "-" : row.sickDays,
                    row.isNotYetJoined ? "-" : row.permissionDays,
                    row.isNotYetJoined ? "-" : row.cutiDays,
                    row.isNotYetJoined ? "-" : row.missedWorkdays,
                    formatDateKey(row.lastAttendanceDate, "dd/MM/yyyy"),
                ]),
            ];

            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(wsData);
            ws["!cols"] = [
                { wch: 7 },
                { wch: 28 },
                { wch: 22 },
                { wch: 18 },
                { wch: 18 },
                { wch: 13 },
                { wch: 16 },
                { wch: 18 },
                { wch: 14 },
                { wch: 10 },
                { wch: 22 },
                { wch: 14 },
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

    const handleExportHtmlPrint = async (
        action: "preview" | "download" = "preview",
        singleRow?: EmployeeDiligenceRow,
        singleRank?: number,
        explicitFilter?: "all_workdays" | "recorded_only"
    ) => {
        try {
            const targetRows = singleRow
                ? [{ row: singleRow, rank: singleRank || 1 }]
                : filteredAndSortedRows.map((row, idx) => ({ row, rank: idx + 1 }));

            if (targetRows.length === 0) {
                toast({
                    title: "Tidak Ada Data",
                    description: "Tidak ada karyawan untuk diekspor.",
                    variant: "destructive",
                });
                return;
            }

            setIsExportingPdf(true);
            setPdfProgress("Menyiapkan dokumen HTML...");

            const periodTitle =
                periodMode === "all"
                    ? `Keseluruhan Hari (${formatDateKey(effectiveStartKey, "d MMMM yyyy")} s/d ${formatDateKey(effectiveEndKey, "d MMMM yyyy")})`
                    : `${formatDateKey(effectiveStartKey, "d MMMM yyyy")} s/d ${formatDateKey(effectiveEndKey, "d MMMM yyyy")}`;

            const effectiveDayMode: "all_workdays" | "recorded_only" = explicitFilter
                ? explicitFilter
                : !singleRow && totalWorkdaysRef > 45
                ? "recorded_only"
                : "all_workdays";

            const pdfEmployees: DiligencePdfEmployee[] = targetRows.map(({ row, rank }) => ({
                rank,
                userId: row.userId,
                nama: row.nama,
                nik: row.nik,
                dept: row.dept,
                isResigned: row.isResigned,
                weekdayPresentDays: row.weekdayPresentDays,
                weekendPresentDays: row.weekendPresentDays,
                totalPresentDays: row.totalPresentDays,
                photoProofDays: row.photoProofDays,
                onTimeDays: row.onTimeDays,
                lateDays: row.lateDays,
                completeTapDays: row.completeTapDays,
                forgotCheckOutDays: row.forgotCheckOutDays,
                sickDays: row.sickDays,
                permissionDays: row.permissionDays,
                cutiDays: row.cutiDays,
                missedWorkdays: row.missedWorkdays,
                totalWorkdaysRef: row.totalWorkdaysRef,
                attendanceRate: row.attendanceRate,
                category: row.category,
                categoryLabel: row.categoryLabel,
                isNotYetJoined: row.isNotYetJoined,
                joinDateLabel: row.joinDateKey ? formatDateKey(row.joinDateKey) : undefined,
                lastAttendanceLabel: formatDateKey(row.lastAttendanceDate),
                days: buildDaysListForEmployee(row, effectiveDayMode),
            }));

            const singkatanPt =
                config?.singkatanPt ||
                import.meta.env.VITE_SINGKATAN_PT ||
                "PT MIP";
            const alamatPt = config?.alamatPt || "";
            const logoUrl =
                config?.logoUrl && config.logoUrl !== "/logo_elok_buah.jpg"
                    ? config.logoUrl
                    : null;
            const themeColor = config?.themeColor || "#1e3a8a";

            const safeEmpName = singleRow
                ? `_${singleRow.nama.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "")}`
                : "";
            const periodSlug =
                periodMode === "all"
                    ? `Keseluruhan_${todayKey}`
                    : `${effectiveStartKey}_sd_${effectiveEndKey}`;
            const fileName = `Bukti_Kehadiran_Kerajinan_${singkatanPt.replace(/\s+/g, "_")}${safeEmpName}_${periodSlug}.html`;

            const result = await exportDiligenceHtmlForPrint({
                employees: pdfEmployees,
                company: {
                    namaPt,
                    singkatanPt,
                    alamatPt,
                    logoUrl,
                    themeColor,
                },
                periodTitle,
                totalWorkdaysRef,
                kpi: {
                    total: kpiStats.total,
                    avgRate: kpiStats.avgRate,
                    diligentCount: kpiStats.diligentCount,
                    lowCount: kpiStats.lowCount,
                    topName: kpiStats.topEmployee ? kpiStats.topEmployee.nama : "-",
                    topRatio: kpiStats.topEmployee
                        ? `Hadir ${kpiStats.topEmployee.weekdayPresentDays} / ${kpiStats.topEmployee.totalWorkdaysRef} Hari (${kpiStats.topEmployee.attendanceRate}%)`
                        : "Belum ada data hadir",
                },
                fileName,
                action,
                onProgress: (msg) => setPdfProgress(msg),
            });

            if (result.openedInTab) {
                toast({
                    title: "Preview HTML Siap Cetak PDF",
                    description: "Tab HTML telah dibuka. Klik tombol 'Print / Simpan PDF (Ctrl+P)' untuk menyimpan ke PDF.",
                });
            } else {
                toast({
                    title: "File HTML Berhasil Diunduh",
                    description: `Buka ${result.fileName} di browser lalu tekan Ctrl+P (Save as PDF).`,
                });
            }
        } catch (err: any) {
            console.error("Gagal export HTML kerajinan:", err);
            toast({
                title: "Gagal Export HTML",
                description: err?.message || "Terjadi kesalahan saat menyusun dokumen HTML.",
                variant: "destructive",
            });
        } finally {
            setIsExportingPdf(false);
            setPdfProgress("");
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
            case "belum_bergabung":
                return "bg-slate-100 text-slate-600 border-slate-200";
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
            case "belum_bergabung":
                return "bg-slate-300";
        }
    };

    const renderProofTable = (
        emp: EmployeeDiligenceRow,
        daysList: DayDetailItem[],
        maxHeightClass = "max-h-[420px]"
    ) => (
        <div className={`${maxHeightClass} overflow-y-auto border border-gray-200 rounded-lg bg-white`}>
            <table className="w-full text-xs text-left whitespace-nowrap">
                <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] sticky top-0 border-b z-10">
                    <tr>
                        <th className="px-3 py-2.5">HARI &amp; TANGGAL</th>
                        <th className="px-3 py-2.5 text-center">STATUS</th>
                        <th className="px-3 py-2.5 text-center">MASUK</th>
                        <th className="px-3 py-2.5 text-center">PULANG</th>
                        <th className="px-3 py-2.5 text-center">BUKTI FOTO ABSEN</th>
                        <th className="px-3 py-2.5 text-center">KELENGKAPAN</th>
                        <th className="px-3 py-2.5">SHIFT / LOKASI / CATATAN</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                    {daysList.length === 0 ? (
                        <tr>
                            <td colSpan={7} className="px-4 py-6 text-center text-gray-400 italic">
                                Belum ada catatan absensi pada periode ini.
                            </td>
                        </tr>
                    ) : (
                        daysList.map((d) => (
                            <tr
                                key={d.dateKey}
                                className={
                                    d.statusType === "not_joined"
                                        ? "bg-slate-100/70 text-slate-500"
                                        : d.statusType === "absent"
                                        ? "bg-rose-50/35"
                                        : d.statusType === "weekend_present"
                                        ? "bg-orange-50/35"
                                        : "hover:bg-slate-50/70"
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
                                            Lembur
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
                                    {d.statusType === "not_joined" && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
                                            Belum Bergabung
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
                                    {d.checkInPhoto || d.checkOutPhoto || d.lateReasonPhoto ? (
                                        <div className="flex items-center justify-center gap-1.5">
                                            {d.checkInPhoto && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setLightboxPhoto({
                                                            employeeName: emp.nama,
                                                            dept: emp.dept,
                                                            dayLabel: d.dayLabel,
                                                            photoLabel: "Bukti Foto Masuk",
                                                            photoUrl: resolveFileUrl(d.checkInPhoto),
                                                            timeStr: `Masuk: ${d.checkInStr} WIB`,
                                                            locationStr: d.locationStr,
                                                        })
                                                    }
                                                    className="group relative inline-flex items-center gap-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md p-0.5 pr-1.5 cursor-pointer transition-all"
                                                    title="Klik untuk memperbesar Foto Masuk"
                                                >
                                                    <img
                                                        src={resolveFileUrl(d.checkInPhoto)}
                                                        alt="Masuk"
                                                        loading="lazy"
                                                        className="w-7 h-7 rounded object-cover border border-emerald-200"
                                                    />
                                                    <span className="text-[9px] font-bold text-emerald-800">
                                                        Masuk
                                                    </span>
                                                </button>
                                            )}
                                            {d.checkOutPhoto && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setLightboxPhoto({
                                                            employeeName: emp.nama,
                                                            dept: emp.dept,
                                                            dayLabel: d.dayLabel,
                                                            photoLabel: "Bukti Foto Pulang",
                                                            photoUrl: resolveFileUrl(d.checkOutPhoto),
                                                            timeStr: `Pulang: ${d.checkOutStr} WIB`,
                                                            locationStr: d.locationStr,
                                                        })
                                                    }
                                                    className="group relative inline-flex items-center gap-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md p-0.5 pr-1.5 cursor-pointer transition-all"
                                                    title="Klik untuk memperbesar Foto Pulang"
                                                >
                                                    <img
                                                        src={resolveFileUrl(d.checkOutPhoto)}
                                                        alt="Pulang"
                                                        loading="lazy"
                                                        className="w-7 h-7 rounded object-cover border border-rose-200"
                                                    />
                                                    <span className="text-[9px] font-bold text-rose-800">
                                                        Pulang
                                                    </span>
                                                </button>
                                            )}
                                            {d.lateReasonPhoto && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setLightboxPhoto({
                                                            employeeName: emp.nama,
                                                            dept: emp.dept,
                                                            dayLabel: d.dayLabel,
                                                            photoLabel: "Bukti Foto Keterlambatan",
                                                            photoUrl: resolveFileUrl(d.lateReasonPhoto),
                                                            timeStr: `Masuk: ${d.checkInStr} WIB`,
                                                            locationStr: d.locationStr,
                                                        })
                                                    }
                                                    className="group relative inline-flex items-center gap-1 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md p-0.5 pr-1.5 cursor-pointer transition-all"
                                                    title="Klik untuk memperbesar Foto Bukti Telat"
                                                >
                                                    <img
                                                        src={resolveFileUrl(d.lateReasonPhoto)}
                                                        alt="Telat"
                                                        loading="lazy"
                                                        className="w-7 h-7 rounded object-cover border border-amber-200"
                                                    />
                                                    <span className="text-[9px] font-bold text-amber-800">
                                                        Telat
                                                    </span>
                                                </button>
                                            )}
                                        </div>
                                    ) : d.statusType === "ontime" ||
                                      d.statusType === "late" ||
                                      d.statusType === "weekend_present" ? (
                                        <span className="text-[10px] font-semibold text-gray-400 bg-gray-50 border border-gray-200 px-2 py-0.5 rounded">
                                            Tanpa Foto (Sync/Manual)
                                        </span>
                                    ) : (
                                        <span className="text-gray-300">-</span>
                                    )}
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
                                <td
                                    className="px-3 py-2 text-gray-600 max-w-[260px] truncate"
                                    title={[d.shiftName !== "-" ? d.shiftName : "", d.locationStr, d.notes]
                                        .filter(Boolean)
                                        .join(" • ")}
                                >
                                    {d.shiftName !== "-" && (
                                        <span className="font-semibold text-gray-800 mr-1.5">
                                            {d.shiftName}
                                        </span>
                                    )}
                                    {d.notes && (
                                        <span className="text-gray-500 italic">{d.notes}</span>
                                    )}
                                    {!d.notes && d.locationStr && (
                                        <span className="inline-flex items-center gap-0.5 text-gray-400 text-[11px]">
                                            <MapPin className="h-3 w-3 inline shrink-0" />
                                            {d.locationStr}
                                        </span>
                                    )}
                                    {d.shiftName === "-" && !d.notes && !d.locationStr && "-"}
                                </td>
                            </tr>
                        ))
                    )}
                </tbody>
            </table>
        </div>
    );

    return (
        <div className="space-y-5">
            {/* Control Panel */}
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-lg font-black text-gray-900 tracking-tight flex items-center gap-2">
                            <Award className="h-5 w-5 text-indigo-600" />
                            Analisa Kerajinan &amp; Bukti Kehadiran Per Karyawan
                        </h2>
                        <p className="text-xs text-gray-500 mt-1">
                            Tampilkan jumlah kehadiran per karyawan (misal <strong>Hadir 20 / 21 Hari</strong>) lengkap dengan bukti foto masuk/pulang &amp; rincian harian pada rentang tertentu atau keseluruhan hari.
                        </p>
                    </div>

                    {/* Period Mode & View Switcher */}
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1">
                            <button
                                type="button"
                                onClick={() => setPeriodMode("range")}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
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
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                                    periodMode === "all"
                                        ? "bg-indigo-600 text-white shadow-xs"
                                        : "text-gray-600 hover:text-gray-900"
                                }`}
                            >
                                <Calendar className="h-3.5 w-3.5" />
                                Keseluruhan Hari
                            </button>
                        </div>

                        <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1">
                            <button
                                type="button"
                                onClick={() => setDisplayMode("cards")}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                                    displayMode === "cards"
                                        ? "bg-slate-900 text-white shadow-xs"
                                        : "text-gray-600 hover:text-gray-900"
                                }`}
                                title="Tampilan per karyawan dengan bukti langsung"
                            >
                                <LayoutList className="h-3.5 w-3.5" />
                                Per Karyawan &amp; Bukti
                            </button>
                            <button
                                type="button"
                                onClick={() => setDisplayMode("table")}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                                    displayMode === "table"
                                        ? "bg-slate-900 text-white shadow-xs"
                                        : "text-gray-600 hover:text-gray-900"
                                }`}
                                title="Tampilan tabel ringkas"
                            >
                                <TableIcon className="h-3.5 w-3.5" />
                                Tabel Ringkas
                            </button>
                        </div>

                        {onOpenBulkImport && (
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onOpenBulkImport}
                                className="gap-1.5 bg-cyan-50 hover:bg-cyan-100 border-cyan-300 text-cyan-800 font-bold h-9 text-xs shadow-sm cursor-pointer"
                                title="Import / Sync Fingerprint (hanya menambahkan tanggal absensi yang belum ada, tidak menimpa data yang sudah ada)"
                            >
                                <Upload className="h-3.5 w-3.5 text-cyan-700" />
                                Import / Sync Fingerprint
                            </Button>
                        )}
                        {bulkUndoStatus?.canUndo && onUndoBulkImport && (
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onUndoBulkImport}
                                disabled={isUndoingBulkImport}
                                className="gap-1.5 bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-700 font-bold h-9 text-xs shadow-sm cursor-pointer"
                                title="Kembalikan data absensi ke kondisi sebelum Import Fingerprint terakhir"
                            >
                                <RotateCcw className="h-3.5 w-3.5 text-rose-600" />
                                {isUndoingBulkImport ? "Mengembalikan..." : "Undo Import"}
                            </Button>
                        )}

                        <Button
                            type="button"
                            onClick={() => handleExportHtmlPrint("preview")}
                            disabled={isExportingPdf || isLoadingAttendance || filteredAndSortedRows.length === 0}
                            className="gap-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold h-9 text-xs shadow-sm cursor-pointer"
                            title="Buka preview HTML rapi berisi bukti & foto, lalu klik Print / Simpan PDF (Ctrl+P)"
                        >
                            <Printer className="h-3.5 w-3.5" />
                            {isExportingPdf ? (pdfProgress || "Menyusun HTML...") : "Export HTML & Print PDF"}
                        </Button>

                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleExportHtmlPrint("download")}
                            disabled={isExportingPdf || isLoadingAttendance || filteredAndSortedRows.length === 0}
                            className="gap-1.5 bg-white hover:bg-indigo-50 border-indigo-300 text-indigo-700 font-bold h-9 text-xs shadow-sm cursor-pointer"
                            title="Unduh file .html mandiri (bisa dibuka offline & di-print ke PDF kapan saja)"
                        >
                            <FileDown className="h-3.5 w-3.5 text-indigo-600" />
                            Unduh HTML
                        </Button>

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
                                ? `Hadir ${kpiStats.topEmployee.weekdayPresentDays} / ${kpiStats.topEmployee.totalWorkdaysRef} Hari (${kpiStats.topEmployee.attendanceRate}%)`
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

            {/* Filter Toolbar */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                <div className="p-4 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-gray-50/60">
                    <div className="flex flex-wrap items-center gap-2.5 flex-1">
                        <div className="relative w-full sm:w-64">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                            <Input
                                placeholder="Cari nama, NIK, atau jabatan..."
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
                                <SelectItem value="belum_bergabung">Belum Bergabung</SelectItem>
                            </SelectContent>
                        </Select>

                        <Select
                            value={sortBy}
                            onValueChange={(v) => setSortBy(v as SortOption)}
                        >
                            <SelectTrigger className="w-[225px] h-9 text-xs bg-white font-semibold">
                                <SelectValue placeholder="Urutkan" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="diligence_desc">Urut: Paling Rajin (Tertinggi)</SelectItem>
                                <SelectItem value="diligence_asc">Urut: Paling Jarang (Terendah)</SelectItem>
                                <SelectItem value="photo_desc">Urut: Bukti Foto Terbanyak</SelectItem>
                                <SelectItem value="ontime_desc">Urut: Tepat Waktu Terbanyak</SelectItem>
                                <SelectItem value="late_desc">Urut: Telat Terbanyak</SelectItem>
                                <SelectItem value="complete_desc">Urut: Absen Lengkap Terbanyak</SelectItem>
                                <SelectItem value="name_asc">Urut: Nama (A–Z)</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        {displayMode === "cards" && filteredAndSortedRows.length > 0 && (
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={handleToggleAllExpanded}
                                className="h-8 text-xs font-bold gap-1.5 bg-white border-indigo-200 text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                            >
                                {allExpanded ? (
                                    <>
                                        <ChevronUp className="h-3.5 w-3.5" />
                                        Tutup Semua Bukti
                                    </>
                                ) : (
                                    <>
                                        <ChevronDown className="h-3.5 w-3.5" />
                                        Buka Semua Bukti ({filteredAndSortedRows.length})
                                    </>
                                )}
                            </Button>
                        )}
                    </div>
                </div>

                {/* DISPLAY MODE 1: PER-EMPLOYEE CARDS WITH CLEAR ATTENDANCE RATIO & PROOF */}
                {displayMode === "cards" ? (
                    <div className="p-4 space-y-3 bg-slate-50/50">
                        {isLoadingAttendance ? (
                            <div className="py-12 text-center text-sm text-gray-400">
                                Memuat data kehadiran dan bukti absensi karyawan...
                            </div>
                        ) : filteredAndSortedRows.length === 0 ? (
                            <div className="py-12 text-center text-sm text-gray-400 italic">
                                Tidak ada karyawan yang sesuai dengan filter saat ini.
                            </div>
                        ) : (
                            filteredAndSortedRows.map((row, idx) => {
                                const isExpanded = Boolean(expandedUserIds[row.userId]);
                                const showMedal =
                                    sortBy === "diligence_desc" &&
                                    categoryFilter === "all" &&
                                    !searchQuery.trim() &&
                                    !row.isNotYetJoined &&
                                    row.totalPresentDays > 0;
                                const rankBadge = row.isNotYetJoined
                                    ? "-"
                                    : showMedal && idx === 0
                                    ? "🥇"
                                    : showMedal && idx === 1
                                    ? "🥈"
                                    : showMedal && idx === 2
                                    ? "🥉"
                                    : `#${idx + 1}`;

                                const recordedPhotos = Array.from(row.dayMap.values())
                                    .filter((d) => d.checkInPhoto || d.checkOutPhoto)
                                    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

                                const inlineDaysList = isExpanded
                                    ? buildDaysListForEmployee(row, cardDayFilter)
                                    : [];

                                return (
                                    <div
                                        key={row.userId}
                                        className="bg-white rounded-xl border border-gray-200 shadow-2xs overflow-hidden transition-all hover:border-indigo-300"
                                    >
                                        {/* Top Summary Row: Karyawan A | Jabatan    Kehadiran 15 / 20 Hari */}
                                        <div className="p-4 flex flex-col gap-3">
                                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                                {/* Left: Rank + Nama | Jabatan */}
                                                <div className="flex items-start sm:items-center gap-3 min-w-0">
                                                    <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center font-black text-sm text-slate-700 shrink-0">
                                                        <span className={showMedal && idx < 3 ? "text-lg" : ""}>
                                                            {rankBadge}
                                                        </span>
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <h3 className="text-sm sm:text-base font-black text-gray-900 tracking-tight">
                                                                {row.nama}
                                                            </h3>
                                                            <span className="text-gray-300 font-bold hidden sm:inline">|</span>
                                                            <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                                                {row.dept}
                                                            </span>
                                                            {row.isResigned && (
                                                                <span className="text-[10px] font-bold bg-gray-100 text-gray-500 border border-gray-200 px-1.5 py-0.5 rounded">
                                                                    RESIGN
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[11px] text-gray-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                                            <span>NIK: <strong className="text-gray-700">{row.nik}</strong></span>
                                                            {row.joinDateKey && (
                                                                <>
                                                                    <span>•</span>
                                                                    <span>Bergabung: <strong className="text-gray-700">{formatDateKey(row.joinDateKey)}</strong></span>
                                                                </>
                                                            )}
                                                            <span>•</span>
                                                            <span>Absen terakhir: <strong className="text-gray-700">{formatDateKey(row.lastAttendanceDate)}</strong></span>
                                                            {periodMode === "all" && row.firstAttendanceDate && (
                                                                <>
                                                                    <span>•</span>
                                                                    <span>Pertama: <strong className="text-gray-700">{formatDateKey(row.firstAttendanceDate)}</strong></span>
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Right: Kehadiran + Lembur (Terpisah) + Aksi */}
                                                <div className="flex flex-wrap items-center gap-2.5 sm:justify-end">
                                                    {row.isNotYetJoined ? (
                                                        <div className="bg-slate-100 text-slate-700 border border-slate-300 rounded-xl px-4 py-2 flex items-center gap-2.5">
                                                            <div>
                                                                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                                                                    Status Periode Ini
                                                                </div>
                                                                <div className="text-sm sm:text-base font-black text-slate-700 leading-tight">
                                                                    Belum Bergabung
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="bg-slate-900 text-white rounded-xl px-4 py-2 flex items-center gap-3 shadow-xs">
                                                            <div>
                                                                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-300">
                                                                    Kehadiran
                                                                </div>
                                                                <div className="text-base sm:text-lg font-black leading-tight">
                                                                    {row.weekdayPresentDays} / {row.totalWorkdaysRef}{" "}
                                                                    <span className="text-xs font-bold text-slate-300">
                                                                        Hari
                                                                    </span>
                                                                </div>
                                                            </div>
                                                            <div className="h-8 w-px bg-slate-700" />
                                                            <div className="text-right">
                                                                <div className="text-base font-black text-emerald-400 leading-tight">
                                                                    {row.attendanceRate}%
                                                                </div>
                                                                <div className="text-[10px] font-bold text-slate-300">
                                                                    {row.categoryLabel}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {row.weekendPresentDays > 0 && (
                                                        <div className="bg-orange-50 text-orange-900 border border-orange-200 rounded-xl px-3.5 py-2 shadow-2xs">
                                                            <div className="text-[9px] font-bold uppercase tracking-wider text-orange-600">
                                                                Lembur
                                                            </div>
                                                            <div className="text-sm sm:text-base font-black leading-tight">
                                                                {row.weekendPresentDays} Kali Lembur
                                                            </div>
                                                        </div>
                                                    )}

                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={isExportingPdf}
                                                        onClick={() => handleExportHtmlPrint("preview", row, idx + 1, cardDayFilter)}
                                                        className="h-10 px-3 text-xs font-bold gap-1.5 bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100 cursor-pointer"
                                                        title={`Buka HTML & Print PDF bukti kehadiran + foto khusus ${row.nama}`}
                                                    >
                                                        <Printer className="h-3.5 w-3.5" />
                                                        HTML / PDF
                                                    </Button>

                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant={isExpanded ? "default" : "outline"}
                                                        onClick={() => toggleExpandEmployee(row.userId)}
                                                        className={`h-10 px-3.5 text-xs font-bold gap-1.5 cursor-pointer ${
                                                            isExpanded
                                                                ? "bg-indigo-600 hover:bg-indigo-700 text-white"
                                                                : "bg-white border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                                                        }`}
                                                    >
                                                        <Camera className="h-3.5 w-3.5" />
                                                        {isExpanded ? "Tutup Bukti" : "Lihat Bukti"}
                                                        {isExpanded ? (
                                                            <ChevronUp className="h-3.5 w-3.5" />
                                                        ) : (
                                                            <ChevronDown className="h-3.5 w-3.5" />
                                                        )}
                                                    </Button>
                                                </div>
                                            </div>

                                            {/* Progress Bar + Quick Stat Pills */}
                                            <div className="space-y-2">
                                                <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full transition-all ${getProgressBarClass(
                                                            row.category
                                                        )}`}
                                                        style={{
                                                            width: `${Math.max(
                                                                row.totalPresentDays > 0 ? 3 : 0,
                                                                row.attendanceRate
                                                            )}%`,
                                                        }}
                                                    />
                                                </div>

                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                                        <span
                                                            className={`font-extrabold px-2 py-0.5 rounded-full border ${getCategoryBadgeClass(
                                                                row.category
                                                            )}`}
                                                        >
                                                            {row.categoryLabel}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                                            <CheckCircle2 className="h-3 w-3" />
                                                            Tepat Waktu: {row.onTimeDays}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1 font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                                                            <Clock className="h-3 w-3" />
                                                            Telat: {row.lateDays}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1 font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                                            <Camera className="h-3 w-3" />
                                                            Bukti Foto: {row.photoProofDays} Hari
                                                        </span>
                                                        <span className="font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                                                            Lengkap In/Out: {row.completeTapDays}
                                                        </span>
                                                        {row.weekendPresentDays > 0 && (
                                                            <span className="font-bold text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-md">
                                                                Lembur: {row.weekendPresentDays} Kali Lembur
                                                            </span>
                                                        )}
                                                        {row.sickDays + row.permissionDays + row.cutiDays > 0 && (
                                                            <span className="font-bold text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md">
                                                                S:{row.sickDays} / I:{row.permissionDays} / C:{row.cutiDays}
                                                            </span>
                                                        )}
                                                        <span
                                                            className={`font-bold px-2 py-0.5 rounded-md border ${
                                                                row.isNotYetJoined
                                                                    ? "text-slate-600 bg-slate-100 border-slate-200"
                                                                    : row.missedWorkdays === 0
                                                                    ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                                                                    : "text-rose-700 bg-rose-50 border-rose-200"
                                                            }`}
                                                        >
                                                            {row.isNotYetJoined
                                                                ? "Belum Bergabung di Periode Ini"
                                                                : `Tidak Absen: ${row.missedWorkdays} Hari`}
                                                        </span>
                                                    </div>

                                                    {/* Quick Photo Proof Preview Strip (Latest 5 photos right on the card!) */}
                                                    {!isExpanded && recordedPhotos.length > 0 && (
                                                        <div className="flex items-center gap-1">
                                                            <span className="text-[10px] font-semibold text-gray-400 mr-1">
                                                                Bukti terbaru:
                                                            </span>
                                                            {recordedPhotos.slice(0, 5).map((d) => {
                                                                const thumb = d.checkInPhoto || d.checkOutPhoto;
                                                                if (!thumb) return null;
                                                                return (
                                                                    <button
                                                                        key={d.dateKey}
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setLightboxPhoto({
                                                                                employeeName: row.nama,
                                                                                dept: row.dept,
                                                                                dayLabel: d.dayLabel,
                                                                                photoLabel: d.checkInPhoto
                                                                                    ? "Bukti Foto Masuk"
                                                                                    : "Bukti Foto Pulang",
                                                                                photoUrl: resolveFileUrl(thumb),
                                                                                timeStr: `Masuk: ${d.checkInStr} • Pulang: ${d.checkOutStr} WIB`,
                                                                                locationStr: d.locationStr,
                                                                            })
                                                                        }
                                                                        className="relative group cursor-pointer"
                                                                        title={`${d.dayLabel} (${d.checkInStr} - ${d.checkOutStr})`}
                                                                    >
                                                                        <img
                                                                            src={resolveFileUrl(thumb)}
                                                                            alt={d.shortDateLabel}
                                                                            loading="lazy"
                                                                            className="w-8 h-8 rounded-md object-cover border border-gray-200 group-hover:scale-110 group-hover:border-indigo-400 transition-transform"
                                                                        />
                                                                    </button>
                                                                );
                                                            })}
                                                            {recordedPhotos.length > 5 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => toggleExpandEmployee(row.userId)}
                                                                    className="h-8 px-2 rounded-md bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[10px] font-black text-indigo-700 cursor-pointer"
                                                                >
                                                                    +{recordedPhotos.length - 5}
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Expanded Inline Proof Table */}
                                        {isExpanded && (
                                            <div className="border-t border-indigo-100 bg-indigo-50/30 p-4 space-y-3">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                                                        <Camera className="h-4 w-4 text-indigo-600" />
                                                        Bukti Rincian Kehadiran — {row.nama} ({row.weekdayPresentDays} / {row.totalWorkdaysRef} Hari Kerja)
                                                    </div>
                                                    <div className="inline-flex rounded-lg border border-indigo-200 bg-white p-0.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => setCardDayFilter("all_workdays")}
                                                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                                                                cardDayFilter === "all_workdays"
                                                                    ? "bg-indigo-600 text-white"
                                                                    : "text-gray-600 hover:text-gray-900"
                                                            }`}
                                                        >
                                                            Semua Hari Kerja ({inlineDaysList.length})
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setCardDayFilter("recorded_only")}
                                                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                                                                cardDayFilter === "recorded_only"
                                                                    ? "bg-indigo-600 text-white"
                                                                    : "text-gray-600 hover:text-gray-900"
                                                            }`}
                                                        >
                                                            Hanya Hari Tercatat ({row.dayMap.size})
                                                        </button>
                                                    </div>
                                                </div>

                                                {renderProofTable(row, inlineDaysList, "max-h-[420px]")}
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                ) : (
                    /* DISPLAY MODE 2: COMPACT RANKING TABLE */
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left whitespace-nowrap">
                            <thead className="bg-slate-900 text-white font-bold uppercase text-[10px] tracking-wider">
                                <tr>
                                    <th className="px-4 py-3.5 text-center w-14">RANK</th>
                                    <th className="px-4 py-3.5">KARYAWAN | JABATAN</th>
                                    <th className="px-4 py-3.5 text-center">KEHADIRAN</th>
                                    <th className="px-4 py-3.5 text-center">LEMBUR</th>
                                    <th className="px-4 py-3.5 min-w-[180px]">TINGKAT KERAJINAN</th>
                                    <th className="px-4 py-3.5 text-center">BUKTI FOTO</th>
                                    <th className="px-4 py-3.5 text-center">TEPAT / TELAT</th>
                                    <th className="px-4 py-3.5 text-center">ABSEN LENGKAP</th>
                                    <th className="px-4 py-3.5 text-center">TIDAK ABSEN</th>
                                    <th className="px-4 py-3.5 text-center">ABSEN TERAKHIR</th>
                                    <th className="px-4 py-3.5 text-center">BUKTI</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {isLoadingAttendance ? (
                                    <tr>
                                        <td colSpan={11} className="px-6 py-12 text-center text-gray-400">
                                            Memuat data absensi karyawan...
                                        </td>
                                    </tr>
                                ) : filteredAndSortedRows.length === 0 ? (
                                    <tr>
                                        <td colSpan={11} className="px-6 py-12 text-center text-gray-400 italic">
                                            Tidak ada karyawan yang sesuai dengan filter saat ini.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredAndSortedRows.map((row, idx) => {
                                        const showMedal =
                                            sortBy === "diligence_desc" &&
                                            categoryFilter === "all" &&
                                            !searchQuery.trim() &&
                                            !row.isNotYetJoined &&
                                            row.totalPresentDays > 0;
                                        const rankBadge = row.isNotYetJoined
                                            ? "-"
                                            : showMedal && idx === 0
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
                                                            <span className="text-gray-300">|</span>
                                                            <span className="text-[11px] font-bold text-indigo-700">
                                                                {row.dept}
                                                            </span>
                                                        </div>
                                                        <span className="text-[10px] text-gray-400 font-medium">
                                                            NIK: {row.nik}
                                                            {row.joinDateKey ? ` • Join: ${formatDateKey(row.joinDateKey)}` : ""}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    {row.isNotYetJoined ? (
                                                        <span className="font-bold text-xs text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md inline-block">
                                                            Belum Bergabung
                                                        </span>
                                                    ) : (
                                                        <span className="font-black text-xs text-slate-900 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md inline-block">
                                                            Hadir {row.weekdayPresentDays} / {row.totalWorkdaysRef} Hari
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    {row.weekendPresentDays > 0 ? (
                                                        <span className="text-xs font-extrabold text-orange-800 bg-orange-50 border border-orange-200 px-2.5 py-1 rounded-md inline-block">
                                                            {row.weekendPresentDays} Kali Lembur
                                                        </span>
                                                    ) : (
                                                        <span className="text-gray-300">-</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3">
                                                    {row.isNotYetJoined ? (
                                                        <span
                                                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${getCategoryBadgeClass(
                                                                row.category
                                                            )}`}
                                                        >
                                                            Belum Bergabung
                                                        </span>
                                                    ) : (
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
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                                        <Camera className="h-3 w-3" />
                                                        {row.photoProofDays} Hari
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    <div className="flex items-center justify-center gap-1.5">
                                                        <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                                                            <CheckCircle2 className="h-3 w-3" />
                                                            {row.onTimeDays}
                                                        </span>
                                                        <span
                                                            className={`inline-flex items-center gap-0.5 text-[11px] font-bold px-2 py-0.5 rounded border ${
                                                                row.lateDays > 0
                                                                    ? "text-amber-700 bg-amber-50 border-amber-200"
                                                                    : "text-gray-400 bg-gray-50 border-gray-200"
                                                            }`}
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
                                                                Tertib
                                                            </span>
                                                        ) : (
                                                            <span className="text-[10px] text-gray-400">-</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    {row.isNotYetJoined ? (
                                                        <span className="text-xs font-semibold text-slate-400">-</span>
                                                    ) : (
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
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-center text-xs font-bold text-gray-700">
                                                    {formatDateKey(row.lastAttendanceDate)}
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
                                                        Lihat Bukti
                                                    </Button>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                )}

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

            {/* Modal Detail Per Hari & Bukti Foto (dari Tabel Ringkas) */}
            <Dialog
                open={detailEmployee !== null}
                onOpenChange={(open) => {
                    if (!open) setDetailEmployeeId(null);
                }}
            >
                <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col">
                    <DialogHeader>
                        <DialogTitle className="text-lg font-black text-gray-900 flex flex-wrap items-center gap-2">
                            <UserCheck className="h-5 w-5 text-indigo-600" />
                            <span>{detailEmployee?.nama}</span>
                            <span className="text-gray-300">|</span>
                            <span className="text-sm font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                {detailEmployee?.dept}
                            </span>
                            <span className="ml-auto text-sm font-black bg-slate-900 text-white px-3 py-1 rounded-lg">
                                {detailEmployee?.isNotYetJoined
                                    ? "Belum Bergabung"
                                    : `Kehadiran ${detailEmployee?.weekdayPresentDays} / ${detailEmployee?.totalWorkdaysRef} Hari (${detailEmployee?.attendanceRate}%)`}
                            </span>
                        </DialogTitle>
                        <DialogDescription className="text-xs">
                            NIK: {detailEmployee?.nik}
                            {detailEmployee?.joinDateKey ? ` • Bergabung: ${formatDateKey(detailEmployee.joinDateKey)}` : ""} • Periode:{" "}
                            <strong>{formatDateKey(effectiveStartKey, "d MMM yyyy")}</strong> s/d{" "}
                            <strong>{formatDateKey(effectiveEndKey, "d MMM yyyy")}</strong>
                        </DialogDescription>
                    </DialogHeader>

                    {detailEmployee && (
                        <>
                            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 py-2">
                                <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2 text-center">
                                    <div className="text-[10px] font-bold text-emerald-700 uppercase">
                                        Hadir Kerja
                                    </div>
                                    <div className="text-sm font-black text-emerald-900">
                                        {detailEmployee.isNotYetJoined
                                            ? "Belum Bergabung"
                                            : `${detailEmployee.weekdayPresentDays} / ${detailEmployee.totalWorkdaysRef}`}
                                    </div>
                                </div>
                                <div className="bg-orange-50 border border-orange-200 rounded-lg p-2 text-center">
                                    <div className="text-[10px] font-bold text-orange-700 uppercase">
                                        Lembur
                                    </div>
                                    <div className="text-sm font-black text-orange-900">
                                        {detailEmployee.weekendPresentDays > 0
                                            ? `${detailEmployee.weekendPresentDays} Kali Lembur`
                                            : "-"}
                                    </div>
                                </div>
                                <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-2 text-center">
                                    <div className="text-[10px] font-bold text-indigo-700 uppercase">
                                        Bukti Foto
                                    </div>
                                    <div className="text-sm font-black text-indigo-900">
                                        {detailEmployee.photoProofDays} hari
                                    </div>
                                </div>
                                <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 text-center">
                                    <div className="text-[10px] font-bold text-blue-700 uppercase">
                                        Tepat / Telat
                                    </div>
                                    <div className="text-sm font-black text-blue-900">
                                        {detailEmployee.onTimeDays} / {detailEmployee.lateDays}
                                    </div>
                                </div>
                                <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center">
                                    <div className="text-[10px] font-bold text-slate-700 uppercase">
                                        Lengkap In/Out
                                    </div>
                                    <div className="text-sm font-black text-slate-900">
                                        {detailEmployee.completeTapDays} hari
                                    </div>
                                </div>
                                <div className="bg-rose-50 border border-rose-200 rounded-lg p-2 text-center">
                                    <div className="text-[10px] font-bold text-rose-700 uppercase">
                                        Tidak Absen
                                    </div>
                                    <div className="text-sm font-black text-rose-900">
                                        {detailEmployee.isNotYetJoined
                                            ? "-"
                                            : `${detailEmployee.missedWorkdays} hari`}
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
                                <div className="flex items-center gap-2">
                                    <span className="text-[11px] text-gray-500 font-medium">
                                        Total {detailDaysList.length} baris hari
                                    </span>
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={isExportingPdf}
                                        onClick={() => {
                                            const rankIdx = filteredAndSortedRows.findIndex(
                                                (r) => r.userId === detailEmployee.userId
                                            );
                                            handleExportHtmlPrint(
                                                "preview",
                                                detailEmployee,
                                                rankIdx >= 0 ? rankIdx + 1 : 1,
                                                detailViewFilter
                                            );
                                        }}
                                        className="h-8 text-xs font-bold gap-1.5 bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                                    >
                                        <Printer className="h-3.5 w-3.5" />
                                        {isExportingPdf ? (pdfProgress || "Menyusun HTML...") : "HTML & Print PDF"}
                                    </Button>
                                </div>
                            </div>

                            <div className="flex-1 min-h-0">
                                {renderProofTable(detailEmployee, detailDaysList, "max-h-[52vh]")}
                            </div>
                        </>
                    )}
                </DialogContent>
            </Dialog>

            {/* Lightbox Preview Foto Bukti Absensi */}
            <Dialog
                open={lightboxPhoto !== null}
                onOpenChange={(open) => {
                    if (!open) setLightboxPhoto(null);
                }}
            >
                <DialogContent className="sm:max-w-lg bg-white rounded-xl p-5">
                    <DialogHeader>
                        <DialogTitle className="text-base font-black text-gray-900 flex items-center gap-2">
                            <Camera className="h-4 w-4 text-indigo-600" />
                            {lightboxPhoto?.photoLabel}
                        </DialogTitle>
                        <DialogDescription className="text-xs">
                            <strong>{lightboxPhoto?.employeeName}</strong> ({lightboxPhoto?.dept}) •{" "}
                            {lightboxPhoto?.dayLabel}
                        </DialogDescription>
                    </DialogHeader>
                    {lightboxPhoto && (
                        <div className="space-y-3 mt-1">
                            <div className="rounded-xl overflow-hidden border border-gray-200 bg-slate-100 flex items-center justify-center max-h-[65vh]">
                                <img
                                    src={lightboxPhoto.photoUrl}
                                    alt={lightboxPhoto.photoLabel}
                                    className="w-full h-full max-h-[65vh] object-contain"
                                />
                            </div>
                            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200 text-xs space-y-1">
                                <div className="font-bold text-slate-800">
                                    {lightboxPhoto.timeStr}
                                </div>
                                {lightboxPhoto.locationStr && (
                                    <div className="text-slate-600 flex items-start gap-1">
                                        <MapPin className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                                        <span>{lightboxPhoto.locationStr}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
