import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { User, Attendance, Shift } from "@shared/schema";
import { format, subMonths, addMonths, isSameMonth, setDate, isAfter, isBefore, isEqual, startOfWeek, endOfWeek, startOfDay, endOfDay, subDays, addDays } from "date-fns";
import { id } from "date-fns/locale";
import React, { useState, useEffect, Fragment, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronLeft, ChevronRight, FileDown, ArrowLeft, Search, ArrowUpDown, MessageSquare, Plus, Edit2, Trash2, Camera, Image as ImageIcon, FileSpreadsheet, Calendar, Users, Clock, CheckCircle2, Printer, Eye, FileCode, RotateCcw, Check, Download, Upload, Award } from "lucide-react";
import { useLocation } from "wouter";
import { Input } from "@/components/ui/input";
import { differenceInMinutes } from "date-fns";
import { calculateDailyTotal, calculateDuration, formatDuration, calculateDurationSeconds, formatDurationFull, resolveEffectiveDayShift } from "@/lib/attendance";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { TimePicker24h } from "@/components/TimePicker24h";
import { resolveFileUrl } from "@/lib/utils";
import AttendanceDiligenceTab from "@/components/admin/AttendanceDiligenceTab";

const loadHtml2Pdf = () => {
    return new Promise<any>((resolve, reject) => {
        if ((window as any).html2pdf) {
            resolve((window as any).html2pdf);
            return;
        }
        const script = document.createElement('script');
        script.src = "https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js";
        script.onload = () => resolve((window as any).html2pdf);
        script.onerror = () => reject(new Error("Gagal memuat script html2pdf"));
        document.head.appendChild(script);
    });
};

const loadJsZip = () => {
    return new Promise<any>((resolve, reject) => {
        if ((window as any).JSZip) {
            resolve((window as any).JSZip);
            return;
        }
        const script = document.createElement('script');
        script.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
        script.onload = () => resolve((window as any).JSZip);
        script.onerror = () => reject(new Error("Gagal memuat script JSZip"));
        document.head.appendChild(script);
    });
};

const loadXlsx = () => {
    return new Promise<any>((resolve, reject) => {
        if ((window as any).XLSX) {
            resolve((window as any).XLSX);
            return;
        }
        const script = document.createElement('script');
        script.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
        script.onload = () => resolve((window as any).XLSX);
        script.onerror = () => reject(new Error("Gagal memuat script XLSX"));
        document.head.appendChild(script);
    });
};

const triggerBlobDownload = (blob: Blob, fileName: string) => {
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        if (a.parentNode) a.parentNode.removeChild(a);
        URL.revokeObjectURL(blobUrl);
    }, 8000);
};

const renderRecapHtmlToPdfBlob = async ({
    html,
    pdfFileName,
    html2pdfLib,
    splitMode
}: {
    html: string;
    pdfFileName: string;
    html2pdfLib: any;
    splitMode: "split" | "combine";
}): Promise<Blob> => {
    const parsedDoc = new DOMParser().parseFromString(html, 'text/html');
    const styleTags = Array.from(parsedDoc.querySelectorAll('style')).map(s => s.innerHTML).join('\n');
    const reportSections = Array.from(parsedDoc.querySelectorAll('section.report'));

    const savedScrollX = window.scrollX;
    const savedScrollY = window.scrollY;
    window.scrollTo(0, 0);

    // Container mounted directly with explicit A4 landscape inner printable width (277mm ~ 1047px)
    const container = document.createElement('div');
    container.style.position = 'fixed';
    container.style.left = '0';
    container.style.top = '0';
    container.style.width = '1047px';
    container.style.backgroundColor = '#ffffff';
    container.style.zIndex = '-9999';
    container.style.opacity = '0';
    container.style.pointerEvents = 'none';
    container.style.margin = '0';
    container.style.padding = '0';

    const wrapper = document.createElement('div');
    wrapper.className = 'pdf-recap-root';
    wrapper.style.width = '1047px';
    wrapper.style.margin = '0';
    wrapper.style.padding = '0';
    wrapper.style.backgroundColor = '#ffffff';

    if (reportSections.length === 0) {
        const laporanEl = parsedDoc.getElementById('laporan');
        wrapper.innerHTML = `<style>${styleTags}</style>${laporanEl ? laporanEl.innerHTML : parsedDoc.body.innerHTML}`;
    } else {
        wrapper.innerHTML = `<style>${styleTags}</style>` + reportSections.map(sec => sec.outerHTML).join('\n');
    }

    container.appendChild(wrapper);
    document.body.appendChild(container);

    try {
        // Tunggu seluruh gambar di dalam container selesai dimuat
        const imgs = Array.from(container.querySelectorAll('img'));
        await Promise.all(imgs.map(img => {
            if (img.complete) return Promise.resolve();
            return new Promise(res => { img.onload = res; img.onerror = res; });
        }));

        // Margin [6mm, 10mm, 6mm, 10mm] persis seperti @media print CSS pada file referensi
        const opt = {
            margin: [6, 10, 6, 10],
            filename: pdfFileName,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: {
                scale: 2,
                useCORS: true,
                logging: false,
                scrollX: 0,
                scrollY: 0,
                letterRendering: true
            },
            jsPDF: {
                unit: 'mm',
                format: 'a4',
                orientation: 'landscape',
                compress: true
            },
            pagebreak: {
                mode: ['css', 'legacy'],
                avoid: ['tr', '.attendance-table tbody tr', '.summary', '.header', '.photo-item']
            }
        };

        const worker = html2pdfLib().set(opt).from(wrapper);
        const blob: Blob = await worker.output('blob');
        return blob;
    } finally {
        if (container.parentNode) {
            container.parentNode.removeChild(container);
        }
        window.scrollTo(savedScrollX, savedScrollY);
    }
};

const buildCustomBulkPeriods = (rangeStart: Date, rangeEnd: Date): Array<{ start: Date; end: Date }> => {
    const periods: Array<{ start: Date; end: Date }> = [];
    let curr = startOfDay(new Date(rangeStart));
    const end = startOfDay(new Date(rangeEnd));

    if (curr > end) return periods;

    if (curr.getTime() === end.getTime()) {
        const dayOfWeek = curr.getDay();
        const stepDays = dayOfWeek === 5 ? 3 : dayOfWeek === 6 ? 2 : 1;
        periods.push({
            start: new Date(curr),
            end: addDays(curr, stepDays),
        });
        return periods;
    }

    while (curr < end) {
        const pStart = new Date(curr);
        const dayOfWeek = pStart.getDay();
        // Jika hari Jumat (5), hitung Jumat, Sabtu, Minggu, Senin (+3 hari, misal 9 -> 12)
        // Jika mulai hari Sabtu (6), hitung Sabtu, Minggu, Senin (+2 hari, misal 10 -> 12)
        // Hari lainnya (+1 hari, misal 8 -> 9, 12 -> 13)
        const stepDays = dayOfWeek === 5 ? 3 : dayOfWeek === 6 ? 2 : 1;
        const pEnd = addDays(pStart, stepDays);
        periods.push({
            start: pStart,
            end: pEnd,
        });
        curr = pEnd;
    }

    return periods;
};

const safeFormatDate = (dateVal: any, formatStr: string, options?: any) => {
    try {
        if (!dateVal) return "";
        let d: Date;
        if (typeof dateVal === "string" && dateVal.length === 10 && dateVal.includes("-")) {
            const [y, m, day] = dateVal.split("-").map(Number);
            d = new Date(y, m - 1, day, 12, 0, 0);
        } else {
            d = new Date(dateVal);
        }
        if (isNaN(d.getTime())) return "";
        return format(d, formatStr, { locale: id, ...options });
    } catch (e) {
        return "";
    }
};

const escapeHTML = (value: any): string => {
    if (value === null || value === undefined) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
};

export default function RecapPage() {
    const [, setLocation] = useLocation();
    const { toast } = useToast();
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const [isExporting, setIsExporting] = useState(false);
    const [exportProgress, setExportProgress] = useState("");

    const { data: config } = useQuery<any>({
        queryKey: ["/api/config"],
    });
    const namaPt = config?.namaPt || import.meta.env.VITE_NAMA_PT || "PT MEKANO INDUSTRIAL PRESISI";
    const singkatanPt = config?.singkatanPt || import.meta.env.VITE_SINGKATAN_PT || "PT MIP";
    const alamatPt = config?.alamatPt || import.meta.env.VITE_ALAMAT_PT || "";

    const [targetDate, setTargetDate] = useState(new Date());
    const [selectedPhotoRecord, setSelectedPhotoRecord] = useState<Attendance | null>(null);
    const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

    const [isManualModalOpen, setIsManualModalOpen] = useState(false);
    const [editingAttendance, setEditingAttendance] = useState<Partial<Attendance> | null>(null);
    const [manualEntry, setManualEntry] = useState({
        userId: "",
        date: format(new Date(), "yyyy-MM-dd"),
        checkIn: "",
        checkOut: "",
        breakStart: "",
        breakEnd: "",
        status: "present",
        notes: "",
        shift: "-"
    });

    const [reportType, setReportType] = useState<"daily" | "weekly" | "monthly" | "custom">("daily");
    const [customStartDate, setCustomStartDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
    const [customEndDate, setCustomEndDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
    const [pageSplitMode, setPageSplitMode] = useState<"split" | "combine">("split");
    const [viewMode, setViewMode] = useState<"detailed" | "summary">("detailed");
    const [activeTab, setActiveTab] = useState<"rekap" | "ringkasan" | "kerajinan">("rekap");
    const [ringkasanStartDate, setRingkasanStartDate] = useState<string>(format(new Date(new Date().getFullYear(), new Date().getMonth(), 1), 'yyyy-MM-dd'));
    const [ringkasanEndDate, setRingkasanEndDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
    const [isExportingExcel, setIsExportingExcel] = useState(false);
    const [isExportingPdfRingkasan, setIsExportingPdfRingkasan] = useState(false);
    const [isExportingHtmlRingkasan, setIsExportingHtmlRingkasan] = useState(false);
    const [isEditingRingkasan, setIsEditingRingkasan] = useState(false);
    const [ringkasanOverrides, setRingkasanOverrides] = useState<Record<number, {
        totalHadirHariKerja?: number;
        totalLemburHours?: number;
        dept?: string;
        nama?: string;
    }>>({});
    const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("all");
    const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
    const [isEmployeeModalOpen, setIsEmployeeModalOpen] = useState(false);
    const [employeeFilterSearch, setEmployeeFilterSearch] = useState("");
    const [isExportingCompletePdf, setIsExportingCompletePdf] = useState(false);

    // State Modal & Export Rekap Lembur (PDF)
    const [isOvertimePdfModalOpen, setIsOvertimePdfModalOpen] = useState(false);
    const [otPdfStartDate, setOtPdfStartDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
    const [otPdfEndDate, setOtPdfEndDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
    const [otPdfEmployeeId, setOtPdfEmployeeId] = useState<string>("all");
    const [otPdfSelectedEmployeeIds, setOtPdfSelectedEmployeeIds] = useState<string[]>([]);
    const [otPdfFilterSearch, setOtPdfFilterSearch] = useState<string>("");
    const [otPdfIncludePhotos, setOtPdfIncludePhotos] = useState<boolean>(true);
    const [otPdfOnlyWithOvertime, setOtPdfOnlyWithOvertime] = useState<boolean>(false);
    const [isExportingOvertimePdf, setIsExportingOvertimePdf] = useState(false);

    // Sinkronisasi tanggal cutoff bulanan dari konfigurasi (default 21 s/d 20)
    useEffect(() => {
        if (config?.cutoffStartDay !== undefined && config?.cutoffEndDay !== undefined) {
            const cStart = Number(config.cutoffStartDay) || 21;
            const cEnd = Number(config.cutoffEndDay) || 20;
            const now = new Date();
            setRingkasanStartDate(format(new Date(now.getFullYear(), now.getMonth() - 1, cStart), 'yyyy-MM-dd'));
            setRingkasanEndDate(format(new Date(now.getFullYear(), now.getMonth(), cEnd), 'yyyy-MM-dd'));
        }
    }, [config?.cutoffStartDay, config?.cutoffEndDay]);

    let startDate: Date;
    let endDate: Date;

    if (reportType === "daily") {
        startDate = startOfDay(targetDate);
        endDate = endOfDay(targetDate);
    } else if (reportType === "weekly") {
        startDate = startOfWeek(targetDate, { weekStartsOn: 1 });
        endDate = endOfWeek(targetDate, { weekStartsOn: 1 });
    } else if (reportType === "custom") {
        startDate = startOfDay(new Date(customStartDate));
        endDate = endOfDay(new Date(customEndDate));
    } else {
        const cStart = Number(config?.cutoffStartDay ?? 21);
        const cEnd = Number(config?.cutoffEndDay ?? 20);
        startDate = new Date(targetDate.getFullYear(), targetDate.getMonth() - 1, cStart);
        endDate = new Date(targetDate.getFullYear(), targetDate.getMonth(), cEnd);
    }

    const { data: users } = useQuery<User[]>({
        queryKey: ["/api/admin/users"],
    });

    const { data: allResignations } = useQuery<any[]>({
        queryKey: ["/api/admin/resignations"],
    });

    const isAdminUser = (u: any) => {
        if (!u) return false;
        if (u.isAdmin === true) return true;
        const role = (u.role || '').toLowerCase();
        if (role === 'admin' || role === 'superadmin') return true;
        if ((u.username || '').toLowerCase() === 'admin') return true;
        return false;
    };

    const isResignedUser = (u: any) => {
        if (!u) return false;
        const empStatus = (u.employmentStatus || '').toLowerCase();
        if (empStatus === 'resign') return true;
        const st = (u.status || '').toLowerCase();
        if (st === 'resign' || u.isResigned) return true;
        if (allResignations && allResignations.some((r: any) => Number(r.userId) === Number(u.id) && (r.status === 'approved' || !r.status))) return true;
        return false;
    };

    const activeEmployeeList = useMemo(() => {
        return (users || [])
            .filter(u => !isAdminUser(u) && !isResignedUser(u))
            .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'));
    }, [users, allResignations]);

    const allSelectableEmployees = useMemo(() => {
        return (users || [])
            .filter(u => !isAdminUser(u))
            .sort((a, b) => {
                const aRes = isResignedUser(a) ? 1 : 0;
                const bRes = isResignedUser(b) ? 1 : 0;
                if (aRes !== bRes) return aRes - bRes;
                return (a.fullName || '').localeCompare(b.fullName || '', 'id');
            });
    }, [users, allResignations]);

    const formatLemburDisplay = (totalMins: number) => {
        if (!totalMins || totalMins <= 0) return "0 Jam";
        const h = Math.floor(totalMins / 60);
        return `${h} Jam`;
    };

    // Helper untuk menyesuaikan perhitungan lembur:
    // 1. Khusus hari Sabtu dan Minggu (weekend): KUNCI hitungan jam 08:00 - 17:00 dikurang istirahat 1 jam (= 8 Jam). Sistem absensi tidak diubah, hanya rekap yang dikunci.
    // 2. Hari kerja biasa: Sesuaikan jam penugasan bulat
    const calculateWeekendOvertimeHours = (checkInVal: any, checkOutVal: any, customBreakHours?: number | null): number => {
        if (!checkInVal || !checkOutVal) return 0;
        const cin = new Date(checkInVal);
        const cout = new Date(checkOutVal);
        if (isNaN(cin.getTime()) || isNaN(cout.getTime()) || cout <= cin) return 0;

        const isSameDay = cin.getFullYear() === cout.getFullYear() &&
            cin.getMonth() === cout.getMonth() &&
            cin.getDate() === cout.getDate();

        const inHour = cin.getHours() + cin.getMinutes() / 60;
        const outHour = cout.getHours() + cout.getMinutes() / 60;

        let grossHours = 0;
        if (isSameDay && outHour <= 17.5) {
            // Kunci jam 8 - 17 standar seperti awal
            const effIn = inHour <= 8.25 ? 8 : inHour;
            const effOut = outHour >= 16.75 ? 17 : Math.min(17, outHour);
            grossHours = Math.min(9, Math.max(0, Math.floor(effOut - effIn)));
        } else {
            // Lembur weekend lintas tengah malam atau melewati 17:30 (misal 08:00 s/d 03:00 besoknya)
            const sTime = new Date(cin);
            if (inHour <= 8.25) sTime.setHours(8, 0, 0, 0);
            else if (sTime.getMinutes() >= 35) sTime.setHours(sTime.getHours() + 1, 0, 0, 0);
            else if (sTime.getMinutes() <= 15) sTime.setMinutes(0, 0, 0);

            const eTime = new Date(cout);
            if (eTime.getMinutes() <= 20) eTime.setMinutes(0, 0, 0);
            else if (eTime.getMinutes() >= 45) eTime.setHours(eTime.getHours() + 1, 0, 0, 0);

            let diffMins = Math.round((eTime.getTime() - sTime.getTime()) / 60000);
            if (diffMins <= 0) diffMins = Math.round((cout.getTime() - cin.getTime()) / 60000);
            grossHours = Math.max(0, Math.floor(diffMins / 60));
        }

        if (customBreakHours !== undefined && customBreakHours !== null) {
            return Math.max(0, grossHours - Math.max(0, Number(customBreakHours)));
        }
        if (grossHours >= 5) {
            return Math.max(0, grossHours - 1);
        }
        return grossHours;
    };

    const normalizeOvertimeDuration = (
        startTimeVal: any,
        endTimeVal: any,
        isWeekend: boolean,
        customBreakHours?: number | null
    ): number => {
        if (!startTimeVal || !endTimeVal) return 0;
        const start = new Date(startTimeVal);
        const end = new Date(endTimeVal);
        if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return 0;

        // Aturan Khusus Lembur Sabtu & Minggu (Weekend):
        if (isWeekend) {
            return calculateWeekendOvertimeHours(start, end, customBreakHours);
        }

        const diffMins = Math.round((end.getTime() - start.getTime()) / 60000);
        const grossHours = Math.max(0, Math.floor(diffMins / 60));
        if (customBreakHours !== undefined && customBreakHours !== null) {
            return Math.max(0, grossHours - Math.max(0, Number(customBreakHours)));
        }
        return grossHours;
    };

    const [searchRingkasan, setSearchRingkasan] = useState("");

    const { data: ringkasanAttendanceData, isLoading: isLoadingRingkasan } = useQuery<Attendance[]>({
        queryKey: [`/api/attendance?startDate=${ringkasanStartDate}&endDate=${ringkasanEndDate}`],
        enabled: activeTab === "ringkasan" || isExportingExcel,
    });

    const { data: allAttendance } = useQuery<Attendance[]>({
        queryKey: [`/api/attendance?startDate=${format(startDate, 'yyyy-MM-dd')}&endDate=${format(endDate, 'yyyy-MM-dd')}`],
    });

    const { data: allOvertimes } = useQuery<any[]>({
        queryKey: ["/api/admin/overtimes"],
        refetchInterval: 3000,
    });

    const { data: allShifts } = useQuery<Shift[]>({
        queryKey: ["/api/shifts"],
    });

    const [showOvertimeInput, setShowOvertimeInput] = useState(false);
    const [manualOvertime, setManualOvertime] = useState({
        id: null as number | null,
        startTime: "",
        endTime: "",
        description: "",
    });

    // State Modal Edit Lembur Khusus di Rekap Absen
    const [editOvertimeItem, setEditOvertimeItem] = useState<any | null>(null);
    const [editOtDate, setEditOtDate] = useState<string>("");
    const [editOtStartTime, setEditOtStartTime] = useState<string>("17:00");
    const [editOtEndTime, setEditOtEndTime] = useState<string>("20:00");
    const [editOtDescription, setEditOtDescription] = useState<string>("");
    const [editOtStatus, setEditOtStatus] = useState<string>("completed");
    const [editOtApproval, setEditOtApproval] = useState<string>("approved");

    const editOvertimeMutation = useMutation({
        mutationFn: async () => {
            if (!editOvertimeItem) return;
            const startIso = `${editOtDate}T${editOtStartTime}:00+07:00`;
            let endIso: string | null = null;
            if (editOtEndTime) {
                let tempEnd = new Date(`${editOtDate}T${editOtEndTime}:00+07:00`);
                let tempStart = new Date(startIso);
                if (tempEnd < tempStart) {
                    tempEnd.setDate(tempEnd.getDate() + 1);
                }
                endIso = tempEnd.toISOString();
            }

            const res = await fetch(`/api/admin/overtimes/${editOvertimeItem.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    date: editOtDate,
                    startTime: new Date(startIso).toISOString(),
                    endTime: endIso,
                    description: editOtDescription,
                    status: editOtStatus,
                    employeeApproval: editOtApproval,
                })
            });
            if (!res.ok) throw new Error("Gagal memperbarui data lembur");
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["/api/admin/overtimes"] });
            queryClient.invalidateQueries({ queryKey: ["/api/admin/summary-cutoff"] });
            queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] === "/api/attendance" });
            setEditOvertimeItem(null);
            toast({ title: "Lembur Berhasil Diperbarui", description: "Perubahan jam lembur telah disimpan dan rekap dihitung ulang." });
        },
        onError: (err: any) => {
            toast({ title: "Gagal Mengubah Lembur", description: err.message, variant: "destructive" });
        }
    });

    const handleOpenEditOt = (ot: any) => {
        setEditOvertimeItem(ot);
        let dateStr = format(new Date(), "yyyy-MM-dd");
        if (ot.date) {
            dateStr = format(new Date(ot.date), "yyyy-MM-dd");
        } else if (ot.startTime) {
            dateStr = format(new Date(ot.startTime), "yyyy-MM-dd");
        }
        setEditOtDate(dateStr);
        setEditOtStartTime(ot.startTime ? format(new Date(ot.startTime), "HH:mm") : "17:00");
        setEditOtEndTime(ot.endTime ? format(new Date(ot.endTime), "HH:mm") : "20:00");
        setEditOtDescription(ot.description || ot.finalDescription || "");
        setEditOtStatus(ot.status || "completed");
        setEditOtApproval(ot.employeeApproval || "approved");
    };

    // State & Parser untuk Import / Update Massal Absensi dari Fingerprint
    const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
    const [bulkImportText, setBulkImportText] = useState("");
    const [bulkImportMode, setBulkImportMode] = useState<"insert_only" | "fill_missing" | "overwrite_all">("insert_only");
    const [isBulkImporting, setIsBulkImporting] = useState(false);

    const parsedBulkImport = useMemo(() => {
        const lines = bulkImportText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const monthMap: Record<string, string> = {
            jan: "01", januari: "01", feb: "02", februari: "02", mar: "03", maret: "03",
            apr: "04", april: "04", mei: "05", jun: "06", juni: "06", jul: "07", juli: "07",
            agu: "08", agustus: "08", agt: "08", sep: "09", september: "09",
            okt: "10", oktober: "10", nov: "11", november: "11", des: "12", desember: "12"
        };

        const nonAdminUsers = (users || []).filter(u => !isAdminUser(u));
        const findUserByFpName = (fpName: string) => {
            const clean = fpName.toUpperCase().replace(/[^A-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
            if (!clean) return null;
            // Exact or substring match
            let found = nonAdminUsers.find(u => (u.fullName || "").toUpperCase().trim() === clean);
            if (found) return found;
            found = nonAdminUsers.find(u => {
                const uName = (u.fullName || "").toUpperCase().trim();
                return uName.includes(clean) || clean.includes(uName);
            });
            if (found) return found;
            // Alias matching e.g. "M PRAYUDI" -> "MUHAMAD PRAYUDI NUGRAHA", "M PRAYOGA" -> "MUHAMMAD PRAYOGA"
            const tokens = clean.split(" ").filter(t => t.length > 1);
            if (tokens.length > 0) {
                found = nonAdminUsers.find(u => {
                    const uName = (u.fullName || "").toUpperCase();
                    return tokens.every(tok => uName.includes(tok));
                });
            }
            return found || null;
        };

        const items: Array<{
            userId: number;
            empName: string;
            date: string;
            status: string;
            checkIn: string | null;
            checkOut: string | null;
            notes: string;
            rawVal: string;
        }> = [];
        const unmatchedNames = new Set<string>();
        let skippedNonAttendance = 0;
        let currentUser: any = null;
        let currentRawName = "";

        for (const line of lines) {
            if (line === "Rekap absensi karyawan" || line.startsWith("Tanggal\t") || line === "Tanggal Jam / Keterangan") continue;

            const empMatch = line.match(/^\d+\.\s+(.+?)\s+[—\-]\s+(.+)$/);
            if (empMatch) {
                currentRawName = empMatch[1].trim();
                currentUser = findUserByFpName(currentRawName);
                if (!currentUser) unmatchedNames.add(currentRawName);
                continue;
            }

            if (!currentUser) continue;

            // Parse date + value (separated by tab or >=2 spaces or right after year YYYY)
            const dateMatch = line.match(/^(?:[A-Za-z]+,\s*)?(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})[\t\s]+(.+)$/);
            if (!dateMatch) continue;

            const dayNum = parseInt(dateMatch[1], 10);
            const monStr = monthMap[dateMatch[2].toLowerCase()];
            const yearStr = dateMatch[3];
            const valPart = dateMatch[4].trim();
            if (!monStr) continue;

            const isoDate = `${yearStr}-${monStr}-${String(dayNum).padStart(2, "0")}`;
            const parsedDateObj = new Date(`${isoDate}T12:00:00+07:00`);
            const dayOfWeek = parsedDateObj.getDay();
            if (dayOfWeek === 0 || dayOfWeek === 6) {
                skippedNonAttendance++;
                continue;
            }
            const valUpper = valPart.toUpperCase();

            if (valUpper.includes("BELUM JOINT") || valUpper.includes("RESIGN") || valUpper.includes("TIDAK ADA DATA")) {
                skippedNonAttendance++;
                continue;
            }

            let status = "present";
            let checkIn: string | null = null;
            let checkOut: string | null = null;
            let notes = "Sync Fingerprint";

            if (valUpper.includes("SAKIT") && valUpper.includes("IZIN")) {
                status = "permission";
                notes = valPart;
            } else if (valUpper.includes("SAKIT")) {
                status = "sick";
                notes = valPart;
            } else if (valUpper.includes("IZIN")) {
                status = "permission";
                notes = valPart;
            } else if (valUpper.includes("CUTI")) {
                status = "cuti";
                notes = valPart;
            } else {
                const times = valPart.match(/\d{2}[.:]\d{2}/g) || [];
                if (times.length >= 1) checkIn = times[0].replace(".", ":");
                if (times.length >= 2) checkOut = times[1].replace(".", ":");
                if (!checkIn) {
                    skippedNonAttendance++;
                    continue;
                }
            }

            items.push({
                userId: currentUser.id,
                empName: currentUser.fullName,
                date: isoDate,
                status,
                checkIn,
                checkOut,
                notes,
                rawVal: valPart,
            });
        }

        return {
            items,
            unmatchedNames: Array.from(unmatchedNames),
            matchedEmployeesCount: new Set(items.map(i => i.userId)).size,
            skippedNonAttendance,
        };
    }, [bulkImportText, users]);

    const handleExecuteBulkImport = async () => {
        if (parsedBulkImport.items.length === 0) {
            toast({ title: "Tidak Ada Data Valid", description: "Silakan tempel atau upload isi teks Fingerprint yang valid.", variant: "destructive" });
            return;
        }
        setIsBulkImporting(true);
        try {
            const res = await fetch("/api/admin/attendance/bulk-import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    items: parsedBulkImport.items.map(({ userId, date, status, checkIn, checkOut, notes }) => ({
                        userId, date, status, checkIn, checkOut, notes
                    })),
                    mode: bulkImportMode,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || "Gagal mengimport absensi");

            await queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0] || "").startsWith("/api/attendance") });
            await queryClient.invalidateQueries({ queryKey: ["/api/admin/summary-cutoff"] });
            await queryClient.invalidateQueries({ queryKey: ["/api/admin/attendance/bulk-import/undo-status"] });
            toast({
                title: "✅ Sinkronisasi Fingerprint Selesai",
                description: `${data.inserted} ditambahkan, ${data.updated} diperbarui, ${data.skipped} dilewati.`,
            });
            setIsBulkImportOpen(false);
        } catch (err: any) {
            toast({ title: "Gagal Import Fingerprint", description: err.message, variant: "destructive" });
        } finally {
            setIsBulkImporting(false);
        }
    };

    const [isUndoingBulkImport, setIsUndoingBulkImport] = useState(false);
    const { data: bulkUndoStatus } = useQuery<{ canUndo: boolean; timestamp?: string; inserted?: number; updated?: number }>({
        queryKey: ["/api/admin/attendance/bulk-import/undo-status"],
    });

    const handleUndoBulkImport = async () => {
        if (!bulkUndoStatus?.canUndo) return;
        const ok = window.confirm(
            `Yakin ingin membatalkan (Undo) hasil Import Fingerprint terakhir?\n\n(${bulkUndoStatus.inserted || 0} data baru akan dihapus & ${bulkUndoStatus.updated || 0} data yang diubah akan dikembalikan seperti semula.)`
        );
        if (!ok) return;
        setIsUndoingBulkImport(true);
        try {
            const res = await fetch("/api/admin/attendance/bulk-import/undo", { method: "POST" });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || "Gagal melakukan undo");
            await queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0] || "").startsWith("/api/attendance") });
            await queryClient.invalidateQueries({ queryKey: ["/api/admin/summary-cutoff"] });
            await queryClient.invalidateQueries({ queryKey: ["/api/admin/attendance/bulk-import/undo-status"] });
            toast({
                title: "↩️ Undo Import Berhasil",
                description: `${data.restoredCount} data dikembalikan & ${data.deletedCount} data baru dihapus.`,
            });
        } catch (err: any) {
            toast({ title: "Gagal Undo Import", description: err.message, variant: "destructive" });
        } finally {
            setIsUndoingBulkImport(false);
        }
    };

    const deleteOvertimeMutation = useMutation({
        mutationFn: async (id: number) => {
            const res = await fetch(`/api/admin/overtimes/${id}`, { method: "DELETE" });
            if (!res.ok) throw new Error("Gagal menghapus lembur");
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["/api/admin/overtimes"] });
            queryClient.invalidateQueries({ queryKey: ["/api/admin/summary-cutoff"] });
            queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] === "/api/attendance" });
            toast({ title: "Lembur Dihapus", description: "Data penugasan lembur telah dihapus." });
        }
    });

    const handlePrev = () => {
        if (reportType === "daily") setTargetDate(d => subDays(d, 1));
        else if (reportType === "weekly") setTargetDate(d => subDays(d, 7));
        else setTargetDate(d => subMonths(d, 1));
    };

    const handleNext = () => {
        if (reportType === "daily") setTargetDate(d => addDays(d, 1));
        else if (reportType === "weekly") setTargetDate(d => addDays(d, 7));
        else setTargetDate(d => addMonths(d, 1));
    };

    const [searchName, setSearchName] = useState("");
    const [sortField, setSortField] = useState<'date' | 'name'>('date');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

    // Pagination State
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 50;

    useEffect(() => {
        setCurrentPage(1);
    }, [searchName, reportType, targetDate, customStartDate, customEndDate]);

    const getUserName = (userId: number) => {
        return users?.find(u => u.id === userId)?.fullName || null;
    };

    const filteredRecords = (allAttendance || []).filter(att => {
        if (!getUserName(att.userId)) return false;

        // Filter Karyawan jika dipilih
        if ((selectedEmployeeIds.length > 0 && !selectedEmployeeIds.includes(String(att.userId))) || (selectedEmployeeId !== "all" && String(att.userId) !== selectedEmployeeId)) {
            return false;
        }

        const attDateStr = safeFormatDate(att.date, "yyyy-MM-dd");

        const hasOvertime = allOvertimes?.some(o => {
            if (!o) return false;
            if (o.attendanceId === att.id) return true;
            if (o.userId === att.userId) {
                const otDateStr = o.date ? safeFormatDate(o.date, "yyyy-MM-dd") : (o.startTime ? safeFormatDate(o.startTime, "yyyy-MM-dd") : "");
                return otDateStr === attDateStr;
            }
            return false;
        });

        // Tampilkan jika sudah absen (checkIn ada), ATAU izin/sakit/cuti/off, ATAU ada penugasan lembur (termasuk sedang berlangsung)
        const hasStartedAttendance = !!att.checkIn || ['sick', 'permission', 'cuti', 'off'].includes(att.status || '') || hasOvertime;
        if (!hasStartedAttendance) return false;

        const attDate = new Date(att.date);
        const d = new Date(attDate);
        d.setHours(0, 0, 0, 0);
        const s = new Date(startDate);
        s.setHours(0, 0, 0, 0);
        const e = new Date(endDate);
        e.setHours(23, 59, 59, 999);
        return (isAfter(d, s) || isEqual(d, s)) && (isBefore(d, e) || isEqual(d, e));
    });

    // Inject overtimes that might not have a matching attendance record in allAttendance
    const overtimesWithoutAtt = (allOvertimes || []).filter(ot => {
        if (!ot || ot.employeeApproval === "rejected" || ot.status === "cancelled") return false;
        const otDateStr = ot.date ? safeFormatDate(ot.date, "yyyy-MM-dd") : (ot.startTime ? safeFormatDate(ot.startTime, "yyyy-MM-dd") : "");
        if (!otDateStr) return false;

        const targetUserId = ot.userId || (ot.attendance ? ot.attendance.userId : undefined);
        if (!targetUserId || !getUserName(targetUserId)) return false;

        // Filter Karyawan jika dipilih
        if ((selectedEmployeeIds.length > 0 && !selectedEmployeeIds.includes(String(targetUserId))) || (selectedEmployeeId !== "all" && String(targetUserId) !== selectedEmployeeId)) {
            return false;
        }

        const alreadyExists = filteredRecords.some(att => 
            att.userId === targetUserId && safeFormatDate(att.date, "yyyy-MM-dd") === otDateStr
        );
        if (alreadyExists) return false;

        const d = new Date(otDateStr);
        d.setHours(0, 0, 0, 0);
        const s = new Date(startDate);
        s.setHours(0, 0, 0, 0);
        const e = new Date(endDate);
        e.setHours(23, 59, 59, 999);
        return (isAfter(d, s) || isEqual(d, s)) && (isBefore(d, e) || isEqual(d, e));
    }).map(ot => {
        const targetUserId = ot.userId || (ot.attendance ? ot.attendance.userId : undefined);
        const otDateStr = ot.date ? safeFormatDate(ot.date, "yyyy-MM-dd") : (ot.startTime ? safeFormatDate(ot.startTime, "yyyy-MM-dd") : "");
        return {
            id: `ot-synth-${ot.id}`,
            userId: targetUserId,
            date: ot.startTime || ot.date || `${otDateStr}T08:00:00`,
            status: "present",
            checkIn: null,
            checkOut: null,
            isSynthetic: true
        } as any;
    });

    const combinedRecords = [...filteredRecords, ...overtimesWithoutAtt];

    const processedData = combinedRecords
        .filter(att => {
            const name = (getUserName(att.userId) || '').toLowerCase();
            return name.includes(searchName.toLowerCase());
        })
        .sort((a, b) => {
            if (sortField === 'date') {
                const dateA = new Date(a.date).setHours(0, 0, 0, 0);
                const dateB = new Date(b.date).setHours(0, 0, 0, 0);
                if (dateA !== dateB) return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
                const nameA = (getUserName(a.userId) || '').toLowerCase();
                const nameB = (getUserName(b.userId) || '').toLowerCase();
                if (nameA < nameB) return -1;
                if (nameA > nameB) return 1;
                const checkInA = a.checkIn ? new Date(a.checkIn).getTime() : 0;
                const checkInB = b.checkIn ? new Date(b.checkIn).getTime() : 0;
                return sortOrder === 'desc' ? checkInB - checkInA : checkInA - checkInB;
            } else {
                const nameA = (getUserName(a.userId) || '').toLowerCase();
                const nameB = (getUserName(b.userId) || '').toLowerCase();
                if (nameA < nameB) return sortOrder === 'asc' ? -1 : 1;
                if (nameA > nameB) return sortOrder === 'asc' ? 1 : -1;
                const timeA = new Date(a.date).getTime();
                const timeB = new Date(b.date).getTime();
                return timeB - timeA;
            }
        });

    const userWeekdayShiftInfo = useMemo(() => {
        const infoMap = new Map<number, { weekdayShifts: Set<string>; primaryWeekdayShift: string }>();
        const countByUser = new Map<number, Map<string, number>>();
        const source = ringkasanAttendanceData || allAttendance || [];
        for (const rec of source) {
            const uid = Number(rec.userId);
            const d = new Date(rec.date);
            if (isNaN(d.getTime())) continue;
            const dow = d.getDay();
            if (dow === 0 || dow === 6) continue;
            const s = rec.shift?.trim();
            if (!s || s === "-") continue;
            if (!infoMap.has(uid)) {
                infoMap.set(uid, { weekdayShifts: new Set<string>(), primaryWeekdayShift: s });
                countByUser.set(uid, new Map<string, number>());
            }
            infoMap.get(uid)!.weekdayShifts.add(s);
            const cMap = countByUser.get(uid)!;
            cMap.set(s, (cMap.get(s) || 0) + 1);
        }
        infoMap.forEach((entry, uid) => {
            const cMap = countByUser.get(uid);
            if (cMap) {
                let best = entry.primaryWeekdayShift;
                let bestCnt = 0;
                cMap.forEach((cnt, sName) => {
                    if (cnt > bestCnt) {
                        bestCnt = cnt;
                        best = sName;
                    }
                });
                entry.primaryWeekdayShift = best;
            }
        });
        return infoMap;
    }, [allAttendance, ringkasanAttendanceData]);

    const getResolvedShiftForRow = (row: any): string => {
        const uid = Number(row.userId);
        const empUser = users?.find(u => Number(u.id) === uid);
        const info = userWeekdayShiftInfo.get(uid);
        const d = new Date(row.date);
        const dow = isNaN(d.getTime()) ? -1 : d.getDay();
        const isWeekend = dow === 0 || dow === 6;
        const isOvertime = isWeekend || /lembur|\bspl\b/i.test(row.notes || "");
        return resolveEffectiveDayShift({
            rawShift: row.shift,
            userShift: empUser?.shift,
            weekdayShifts: info?.weekdayShifts,
            primaryWeekdayShift: info?.primaryWeekdayShift,
            isWeekend,
            isOvertime,
        });
    };

    const totalPages = Math.ceil(processedData.length / itemsPerPage) || 1;
    const startIndex = (currentPage - 1) * itemsPerPage;
    const paginatedData = processedData.slice(startIndex, startIndex + itemsPerPage);

    const toggleSort = (field: 'date' | 'name') => {
        if (sortField === field) {
            setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };


    const dailyTotals = new Map<string, { mins: number; complete: boolean }>();
    processedData.forEach(row => {
        const dateKey = safeFormatDate(row.date, "yyyy-MM-dd");
        const key = `${dateKey}-${row.userId}`;
        if (dateKey && !dailyTotals.has(key)) {
            const dayRecords = processedData.filter(r =>
                safeFormatDate(r.date, "yyyy-MM-dd") === dateKey &&
                r.userId === row.userId
            );
            const { netWorkMins, hasAllCheckOuts } = calculateDailyTotal(dayRecords);
            dailyTotals.set(key, { mins: netWorkMins, complete: hasAllCheckOuts });
        }
    });


    const _activeEmployeeListUnused = useMemo(() => {
        return (users || [])
            .filter(u => !isAdminUser(u) && !isResignedUser(u))
            .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'));
    }, [users, allResignations]);

    // ========== RINGKASAN BULANAN: Pisah hari kerja reguler (Senin-Jumat) vs lembur ==========
    const ringkasanData = useMemo(() => {
        if (!users) return [];

        const rs = new Date(ringkasanStartDate);
        rs.setHours(0, 0, 0, 0);
        const re = new Date(ringkasanEndDate);
        re.setHours(23, 59, 59, 999);

        const isInRange = (dateVal: any) => {
            if (!dateVal) return false;
            const d = new Date(dateVal);
            return d >= rs && d <= re;
        };

        // Attendance dalam range (prioritaskan ringkasanAttendanceData jika aktif)
        const currentAttSource = ringkasanAttendanceData || allAttendance || [];
        const rangeAtt = currentAttSource.filter(att => isInRange(att.date));

        // Overtimes dalam range
        const rangeOt = (allOvertimes || []).filter(ot => {
            if (!ot || ot.employeeApproval === 'rejected' || ot.status === 'cancelled') return false;
            const dtStr = ot.date ? ot.date : (ot.startTime ? ot.startTime : null);
            if (!dtStr) return false;
            return isInRange(dtStr);
        });

        // Seluruh karyawan aktif (non-admin dan bukan karyawan resign)
        const activeEmployees = (users || [])
            .filter(u => !isAdminUser(u))
            .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'));

        return activeEmployees.map(user => {
            const uid = user.id;

            // Attendance records dalam range untuk user ini
            const userAtt = rangeAtt.filter(a => a.userId === uid);

            // Hari kerja reguler: hanya absen di Senin-Jumat (getDay 1 = Senin, ..., 5 = Jumat)
            const regularAtt = userAtt.filter(a => {
                const d = new Date(a.date);
                const day = d.getDay();
                return day >= 1 && day <= 5;
            });

            // Hitung total hadir hari kerja reguler (Senin-Jumat)
            // Menggunakan Set tanggal unik (yyyy-MM-dd) agar 1 hari kerja hanya dihitung 1x meski ada multi sesi
            const presentDates = new Set<string>();
            regularAtt.forEach(a => {
                const isPresent = (a.checkIn || a.status === 'present' || a.status === 'late') &&
                    !['sick', 'permission', 'cuti', 'off', 'absent'].includes(a.status || '');
                if (isPresent) {
                    const dStr = safeFormatDate(a.date, 'yyyy-MM-dd');
                    if (dStr) presentDates.add(dStr);
                }
            });
            const totalHadirHariKerja = presentDates.size;

            // Hitung total jam kerja reguler
            let totalJamKerjaRegMins = 0;
            const processedRegDates = new Set<string>();
            regularAtt.forEach(a => {
                const dStr = safeFormatDate(a.date, 'yyyy-MM-dd');
                if (dStr && !processedRegDates.has(dStr)) {
                    processedRegDates.add(dStr);
                    const dayRecs = regularAtt.filter(r => safeFormatDate(r.date, 'yyyy-MM-dd') === dStr);
                    const { netWorkMins } = calculateDailyTotal(dayRecs);
                    if (netWorkMins > 0) totalJamKerjaRegMins += netWorkMins;
                }
            });

            // Overtime assignments untuk user ini
            const userOt = rangeOt.filter(o => {
                const targetUid = o.userId || (o.attendance?.userId);
                return Number(targetUid) === Number(uid);
            });

            // 1. Akumulasi jam dari seluruh penugasan lembur (overtimes)
            // Sesuai aturan: sesuaikan jam penugasan bulat & kurangi istirahat 1 jam khusus Sabtu/Minggu
            let totalLemburMins = 0;
            const otDatesWithDuration = new Map<string, number>();

            userOt.forEach(ot => {
                if (ot.startTime && ot.endTime) {
                    const otDate = ot.date ? new Date(ot.date) : (ot.startTime ? new Date(ot.startTime) : null);
                    const isWeekendOt = otDate ? (otDate.getDay() === 0 || otDate.getDay() === 6) : false;

                    const sessionHours = normalizeOvertimeDuration(ot.startTime, ot.endTime, isWeekendOt, ot.breakHours);
                    if (sessionHours > 0) {
                        const roundedMins = sessionHours * 60;
                        totalLemburMins += roundedMins;
                        const otDateStr = ot.date ? safeFormatDate(ot.date, 'yyyy-MM-dd') : safeFormatDate(ot.startTime, 'yyyy-MM-dd');
                        if (otDateStr) {
                            otDatesWithDuration.set(otDateStr, (otDatesWithDuration.get(otDateStr) || 0) + roundedMins);
                        }
                    }
                }
            });

            // 2. Akumulasi jam dari kehadiran di hari Sabtu & Minggu (Weekend)
            // Semua kehadiran di akhir pekan otomatis dihitung lembur, dan dikurangi istirahat 1 jam!
            const weekendAtt = userAtt.filter(a => {
                const d = new Date(a.date);
                const day = d.getDay();
                return day === 0 || day === 6; // 0 = Minggu, 6 = Sabtu
            });

            const processedWeekendDates = new Set<string>();
            weekendAtt.forEach(a => {
                const dStr = safeFormatDate(a.date, 'yyyy-MM-dd');
                if (dStr && !processedWeekendDates.has(dStr)) {
                    processedWeekendDates.add(dStr);
                    const dayRecs = weekendAtt.filter(r => safeFormatDate(r.date, 'yyyy-MM-dd') === dStr);
                    const cin = dayRecs[0]?.checkIn;
                    const cout = dayRecs[dayRecs.length - 1]?.checkOut;
                    // Kunci hitungan lembur Sabtu & Minggu: jam 08:00 - 17:00 dikurang 1 jam istirahat = 8 Jam
                    const netWeekendHours = calculateWeekendOvertimeHours(cin, cout);
                    const roundedWeekendMins = netWeekendHours * 60;

                    // Jika hari weekend ini BELUM tercatat durasi lembur di table overtimes, tambahkan durasi absensi ini
                    const existingOtMins = otDatesWithDuration.get(dStr) || 0;
                    if (existingOtMins === 0 && roundedWeekendMins > 0) {
                        totalLemburMins += roundedWeekendMins;
                    } else if (roundedWeekendMins > existingOtMins) {
                        // Jika jam absensi nyata lebih besar dari yang diinput manual, sesuaikan selisihnya
                        totalLemburMins += (roundedWeekendMins - existingOtMins);
                    }
                }
            });

            // Format total jam lembur jadi jam bulat (integer murni)
            const totalLemburHours = Math.floor(totalLemburMins / 60);
            const totalLemburFormatted = totalLemburHours;

            const totalJamKerjaH = Math.floor(totalJamKerjaRegMins / 60);
            const totalJamKerjaM = totalJamKerjaRegMins % 60;
            const totalJamKerjaStr = totalJamKerjaRegMins > 0
                ? (totalJamKerjaM > 0 ? `${totalJamKerjaH}j ${totalJamKerjaM}m` : `${totalJamKerjaH}j`)
                : '-';

            const dept = ((user as any).position || (user as any).department || (user as any).dept || '-').toUpperCase();

            const totalHadirStr = `${totalHadirHariKerja} Hari`;
            const totalLemburStr = formatLemburDisplay(totalLemburMins);

            return {
                userId: uid,
                isResigned: isResignedUser(user),
                nik: user.nik || user.username || '-',
                nama: (user.fullName || '').toUpperCase(),
                dept,
                totalHadirHariKerja,
                totalHadirStr,
                totalLemburMins,
                totalLemburHours: totalLemburFormatted,
                totalLemburStr,
                totalJamKerjaRegMins,
                totalJamKerjaStr,
            };
        });
    }, [users, allResignations, allAttendance, ringkasanAttendanceData, allOvertimes, ringkasanStartDate, ringkasanEndDate]);

    const displayRingkasanData = useMemo(() => {
        return ringkasanData.map(row => {
            const override = ringkasanOverrides[row.userId];
            if (!override) return { ...row, isOverridden: false };
            const totalHadirHariKerja = override.totalHadirHariKerja !== undefined ? override.totalHadirHariKerja : row.totalHadirHariKerja;
            const totalLemburHours = override.totalLemburHours !== undefined ? override.totalLemburHours : row.totalLemburHours;
            const nama = override.nama !== undefined ? override.nama : row.nama;
            const dept = override.dept !== undefined ? override.dept : row.dept;
            const isModified = (
                (override.totalHadirHariKerja !== undefined && override.totalHadirHariKerja !== row.totalHadirHariKerja) ||
                (override.totalLemburHours !== undefined && override.totalLemburHours !== row.totalLemburHours) ||
                (override.nama !== undefined && override.nama !== row.nama) ||
                (override.dept !== undefined && override.dept !== row.dept)
            );
            return {
                ...row,
                nama,
                dept,
                totalHadirHariKerja,
                totalHadirStr: `${totalHadirHariKerja} Hari`,
                totalLemburHours,
                totalLemburStr: `${totalLemburHours} Jam`,
                isOverridden: isModified
            };
        });
    }, [ringkasanData, ringkasanOverrides]);

    const filteredDisplayRingkasanData = useMemo(() => {
        if (selectedEmployeeIds.length > 0) {
            return displayRingkasanData.filter((r: any) => selectedEmployeeIds.includes(String(r.userId)));
        }
        if (selectedEmployeeId !== "all") {
            return displayRingkasanData.filter((r: any) => String(r.userId) === selectedEmployeeId);
        }
        return displayRingkasanData.filter((r: any) => !r.isResigned);
    }, [displayRingkasanData, selectedEmployeeIds, selectedEmployeeId]);

    const handleExportExcel = async () => {
        if (!displayRingkasanData || displayRingkasanData.length === 0) {
            toast({ title: "Tidak ada data", description: "Belum ada data untuk rentang tanggal ini.", variant: "destructive" });
            return;
        }
        setIsExportingExcel(true);
        try {
            const XLSX = await loadXlsx();

            const exportTargetData = filteredDisplayRingkasanData; if (false) { const _unused = selectedEmployeeId === "all"
                ? displayRingkasanData
                : displayRingkasanData.filter((r: any) => String(r.userId) === selectedEmployeeId); }

            if (exportTargetData.length === 0) {
                toast({ title: "Tidak ada data", description: "Tidak ada data untuk karyawan yang dipilih.", variant: "destructive" });
                setIsExportingExcel(false);
                return;
            }

            const formattedStart = safeFormatDate(ringkasanStartDate, "d MMMM yyyy");
            const formattedEnd = safeFormatDate(ringkasanEndDate, "d MMMM yyyy");
            const titleRow = [`Rekap absensi tanggal ${formattedStart} s/d ${formattedEnd} ${namaPt}`];
            const emptyRow: string[] = [];

            // Header columns exact casing:
            // NO | NAMA | DEPT | Total Hadir Hari Kerja | Total Lembur (Jam)
            const headerRow = ['NO', 'NAMA', 'DEPT', 'Total Hadir Hari Kerja', 'Total Lembur (Jam)'];

            const dataRows = exportTargetData.map((row: any, i: number) => [
                i + 1,
                row.nama,
                row.dept,
                row.totalHadirStr,
                row.totalLemburStr,
            ]);

            const allRows = [titleRow, emptyRow, headerRow, ...dataRows];
            const ws = XLSX.utils.aoa_to_sheet(allRows);

            // Merge header title across columns A1 to E1
            ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 4 } }];

            // Set column widths matching the layout
            ws['!cols'] = [
                { wch: 6 },   // NO
                { wch: 36 },  // NAMA
                { wch: 30 },  // DEPT
                { wch: 24 },  // Total Hadir Hari Kerja
                { wch: 26 },  // Total Lembur (Jam)
            ];

            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Rekap Absensi');

            const startStr = ringkasanStartDate.replace(/-/g, '');
            const endStr = ringkasanEndDate.replace(/-/g, '');
            const empSuffix = selectedEmployeeId === "all" ? "" : `_${(exportTargetData[0]?.nama || '').replace(/\s+/g, '_')}`;
            const fileName = `REKAP_ABSENSI_${startStr}_to_${endStr}${empSuffix}.xlsx`;

            XLSX.writeFile(wb, fileName);
            toast({
                title: "✅ Export Excel Berhasil",
                description: `File ${fileName} berhasil dibuat dan diunduh.`
            });
        } catch (err: any) {
            toast({
                title: "Gagal Export Excel",
                description: err?.message || "Terjadi kesalahan saat memproses file Excel.",
                variant: "destructive"
            });
        } finally {
            setIsExportingExcel(false);
        }
    };

    const buildRingkasanReportHtml = ({
        exportTargetData,
        formattedStart,
        formattedEnd,
        periodStr,
        themeColor,
        logoDataUrl,
        isPdf = false,
        docTitle
    }: {
        exportTargetData: any[];
        formattedStart: string;
        formattedEnd: string;
        periodStr: string;
        themeColor: string;
        logoDataUrl: string;
        isPdf?: boolean;
        docTitle: string;
    }) => {
        let tableRowsHtml = "";
        exportTargetData.forEach((row: any, i: number) => {
            tableRowsHtml += `
                <tr>
                    <td class="td-center" style="font-weight: 700; color: #475569;">${i + 1}</td>
                    <td class="td-left td-name">${escapeHTML(row.nama)}</td>
                    <td class="td-center td-dept">${escapeHTML(row.dept)}</td>
                    <td class="td-center td-hadir">${escapeHTML(row.totalHadirStr)}</td>
                    <td class="td-center td-lembur">${escapeHTML(row.totalLemburStr)}</td>
                </tr>
            `;
        });

        let singleEmpDetailsHtml = "";
        if (selectedEmployeeId !== "all") {
            const rs = new Date(ringkasanStartDate);
            rs.setHours(0, 0, 0, 0);
            const re = new Date(ringkasanEndDate);
            re.setHours(23, 59, 59, 999);
            const isInDateRange = (dateVal: any) => {
                if (!dateVal) return false;
                const d = new Date(dateVal);
                return d >= rs && d <= re;
            };

            const currentAttSource = ringkasanAttendanceData || allAttendance || [];
            const empAtt = currentAttSource
                .filter(a => String(a.userId) === selectedEmployeeId && isInDateRange(a.date))
                .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

            const regularRecords = empAtt.filter(a => {
                const day = new Date(a.date).getDay();
                return day >= 1 && day <= 5;
            });

            const empOvertimes = (allOvertimes || []).filter(ot => {
                if (!ot || ot.employeeApproval === 'rejected' || ot.status === 'cancelled') return false;
                const targetUid = ot.userId || (ot.attendance?.userId);
                if (String(targetUid) !== selectedEmployeeId) return false;
                const dtStr = ot.date ? ot.date : (ot.startTime ? ot.startTime : null);
                return isInDateRange(dtStr);
            });

            const otDates = new Set(
                empOvertimes.map(ot => {
                    return ot.date ? safeFormatDate(ot.date, 'yyyy-MM-dd') : safeFormatDate(ot.startTime, 'yyyy-MM-dd');
                }).filter(Boolean)
            );

            const weekendRecords = empAtt.filter(a => {
                const day = new Date(a.date).getDay();
                const isWeekend = day === 0 || day === 6;
                if (!isWeekend) return false;
                const hasClock = !!(a.checkIn || a.checkOut);
                if (!hasClock) return false;
                const dStr = safeFormatDate(a.date, 'yyyy-MM-dd');
                if (dStr && otDates.has(dStr)) return false;
                return true;
            });

            let regRows = "";
            regularRecords.forEach((r, idx) => {
                const statusText = r.status === 'present' ? 'Hadir Tepat Waktu' : (r.status === 'late' ? 'Terlambat' : (r.status || 'Hadir'));
                const statusColor = r.status === 'late' ? '#dc2626' : '#166534';
                const rDate = new Date(r.date);
                const today = new Date();
                const isPastDay = new Date(rDate.getFullYear(), rDate.getMonth(), rDate.getDate()).getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
                const pulangLabel = r.checkOut ? safeFormatDate(r.checkOut, "HH:mm") : (r.checkIn ? (isPastDay ? '<span style="color:#e11d48;font-weight:bold;">Tidak Absen Pulang</span>' : '<span style="color:#d97706;font-weight:bold;">Belum Absen Pulang</span>') : "-");
                regRows += `
                    <tr>
                        <td class="td-center">${idx + 1}</td>
                        <td class="td-left" style="font-weight: 700;">${safeFormatDate(r.date, "EEEE, d MMM yyyy", { locale: id })}</td>
                        <td class="td-center">${r.checkIn ? safeFormatDate(r.checkIn, "HH:mm") : "-"}</td>
                        <td class="td-center">${r.breakStart ? safeFormatDate(r.breakStart, "HH:mm") : "-"} s/d ${r.breakEnd ? safeFormatDate(r.breakEnd, "HH:mm") : "-"}</td>
                        <td class="td-center">${pulangLabel}</td>
                        <td class="td-center" style="font-weight: 700; color: ${statusColor};">${escapeHTML(statusText)}</td>
                        <td class="td-left" style="font-size: 6.8pt; color: #64748b;">${escapeHTML(r.lateReason || r.notes || "-")}</td>
                    </tr>
                `;
            });

            let otRows = "";
            let otIdx = 1;
            weekendRecords.forEach(w => {
                const wDate = new Date(w.date);
                const today = new Date();
                const isPastDayW = new Date(wDate.getFullYear(), wDate.getMonth(), wDate.getDate()).getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
                const pulangLabelW = w.checkOut ? safeFormatDate(w.checkOut, "HH:mm") : (w.checkIn ? (isPastDayW ? '<span style="color:#e11d48;font-weight:bold;">Tidak Absen Pulang</span>' : '<span style="color:#d97706;font-weight:bold;">Belum Absen Pulang</span>') : "-");
                otRows += `
                    <tr>
                        <td class="td-center">${otIdx++}</td>
                        <td class="td-left" style="font-weight: 700;">${safeFormatDate(w.date, "EEEE, d MMM yyyy", { locale: id })}</td>
                        <td class="td-center">${w.checkIn ? safeFormatDate(w.checkIn, "HH:mm") : "-"}</td>
                        <td class="td-center">${pulangLabelW}</td>
                        <td class="td-left" style="color: #c2410c; font-weight: 700;">Lembur Akhir Pekan (Sabtu/Minggu)</td>
                        <td class="td-center" style="font-weight: 700; color: #166534;">Otomatis Dihitung</td>
                    </tr>
                `;
            });
            empOvertimes.forEach(ot => {
                const otDateStr = ot.date ? safeFormatDate(ot.date, "EEEE, d MMM yyyy", { locale: id }) : (ot.startTime ? safeFormatDate(ot.startTime, "EEEE, d MMM yyyy", { locale: id }) : "-");
                otRows += `
                    <tr>
                        <td class="td-center">${otIdx++}</td>
                        <td class="td-left" style="font-weight: 700;">${otDateStr}</td>
                        <td class="td-center">${ot.startTime ? safeFormatDate(ot.startTime, "HH:mm") : "-"}</td>
                        <td class="td-center">${ot.endTime ? safeFormatDate(ot.endTime, "HH:mm") : "-"}</td>
                        <td class="td-left">${escapeHTML(ot.reason || ot.notes || "Penugasan Lembur")}</td>
                        <td class="td-center" style="font-weight: 700; color: #166534;">Disetujui</td>
                    </tr>
                `;
            });

            singleEmpDetailsHtml = `
                <div style="margin-top: 18px; page-break-inside: avoid;">
                    <h4 style="font-size: 8.8pt; font-weight: 800; color: #0f172a; text-transform: uppercase; margin: 0 0 6px 0; border-left: 3px solid ${themeColor}; padding-left: 6px;">
                        1. Rincian Absensi Hari Kerja Reguler (Senin s/d Jumat)
                    </h4>
                    <table class="recap-table" style="font-size: 7pt; margin-bottom: 12px;">
                        <thead>
                            <tr>
                                <th style="width: 5%;">NO</th>
                                <th style="width: 22%;">HARI, TANGGAL</th>
                                <th style="width: 13%;">MASUK</th>
                                <th style="width: 18%;">ISTIRAHAT</th>
                                <th style="width: 13%;">PULANG</th>
                                <th style="width: 14%;">STATUS</th>
                                <th style="width: 15%;">KETERANGAN</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${regRows || '<tr><td colspan="7" class="td-center" style="padding: 10px; color: #94a3b8;">Tidak ada catatan kehadiran reguler pada periode ini.</td></tr>'}
                        </tbody>
                    </table>

                    <h4 style="font-size: 8.8pt; font-weight: 800; color: #0f172a; text-transform: uppercase; margin: 12px 0 6px 0; border-left: 3px solid #c2410c; padding-left: 6px;">
                        2. Rincian Riwayat Lembur (Weekend &amp; Penugasan Lembur)
                    </h4>
                    <table class="recap-table" style="font-size: 7pt; margin-bottom: 12px;">
                        <thead>
                            <tr>
                                <th style="width: 5%;">NO</th>
                                <th style="width: 24%;">HARI, TANGGAL</th>
                                <th style="width: 14%;">JAM MULAI</th>
                                <th style="width: 14%;">JAM SELESAI</th>
                                <th style="width: 28%;">KEPERLUAN / ALASAN LEMBUR</th>
                                <th style="width: 15%;">STATUS</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${otRows || '<tr><td colspan="6" class="td-center" style="padding: 10px; color: #94a3b8;">Tidak ada catatan lembur pada periode ini.</td></tr>'}
                        </tbody>
                    </table>
                </div>
            `;
        }

        return `<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <title>${escapeHTML(docTitle)} - ${escapeHTML(namaPt)}</title>
    <style>
        @page {
            size: A4 landscape;
            margin: 8mm 10mm 8mm 10mm;
        }
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        body {
            margin: 0 !important;
            padding: 0 !important;
            background: ${!isPdf ? '#e2e8f0' : '#ffffff'};
            color: #0f172a;
            font-family: Arial, Helvetica, sans-serif;
            font-size: 8pt;
        }
        ${!isPdf ? `
        body {
            padding: 56px 16px 40px 16px !important;
        }
        .pdf-recap-root {
            max-width: 1047px;
            margin: 0 auto;
            background: #ffffff;
            border-radius: 8px;
            box-shadow: 0 4px 20px rgba(15, 23, 42, 0.12);
            border: 1px solid #cbd5e1;
            padding: 24px;
        }
        ` : `
        .pdf-recap-root {
            width: 1047px !important;
            padding: 0 !important;
            background: #ffffff;
        }
        `}
        .report-card {
            width: 100%;
            background: #ffffff;
        }
        .kop-surat {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding-bottom: 6px;
            border-bottom: 2.5px solid #0f172a;
            position: relative;
        }
        .kop-surat::after {
            content: "";
            position: absolute;
            left: 0;
            right: 0;
            bottom: -4px;
            height: 1px;
            background: #64748b;
        }
        .kop-logo-wrapper {
            flex-shrink: 0;
            display: flex;
            align-items: center;
        }
        .kop-logo {
            max-height: 48px;
            max-width: 120px;
            object-fit: contain;
        }
        .company-block {
            text-align: right;
            flex-grow: 1;
            margin-left: 16px;
        }
        .company-name {
            font-size: 14.5pt;
            font-weight: 900;
            letter-spacing: 0.5px;
            color: #0f172a;
            text-transform: uppercase;
            margin: 0 0 2px 0;
        }
        .company-address {
            font-size: 8.5pt;
            font-weight: normal;
            color: #334155;
            line-height: 1.3;
            margin: 0;
        }
        .report-header {
            text-align: center;
            margin-top: 14px;
            margin-bottom: 14px;
        }
        .report-title {
            font-size: 11.5pt;
            font-weight: 800;
            color: #0f172a;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            margin: 0 0 4px 0;
        }
        .report-period {
            font-size: 9pt;
            font-weight: 600;
            color: #334155;
            margin: 0;
        }
        .recap-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
            font-size: 7.5pt;
            margin-bottom: 12px;
        }
        .recap-table thead {
            display: table-header-group;
        }
        .recap-table thead tr th {
            background: ${themeColor};
            color: #ffffff;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.4px;
            padding: 6.5px 5px;
            border: 1px solid rgba(0, 0, 0, 0.15);
            text-align: center;
            font-size: 7.3pt;
        }
        .recap-table thead tr th.border-r-white {
            border-right: 1px solid rgba(255, 255, 255, 0.35);
        }
        .recap-table tbody tr {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
        }
        .recap-table tbody tr:nth-child(even) {
            background: #f8fafc;
        }
        .recap-table td {
            border: 1px solid #cbd5e1;
            padding: 5px 6px;
            vertical-align: middle;
            color: #1e293b;
            line-height: 1.25;
        }
        .td-center { text-align: center; }
        .td-left { text-align: left; }
        .td-name { font-weight: 700; color: #0f172a; text-transform: uppercase; }
        .td-dept { font-weight: 600; color: #475569; text-transform: uppercase; font-size: 7pt; }
        .td-hadir { font-weight: 800; color: #0f172a; background: rgba(234, 88, 12, 0.05); font-size: 8pt; }
        .td-lembur { font-weight: 800; color: #c2410c; background: #fff7ed; font-size: 8pt; }

        /* PREVIEW ACTION BAR */
        .preview-bar {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            background: #0f172a;
            color: white;
            padding: 8px 16px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            z-index: 9999;
            box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
        }
        .preview-btn {
            border: none;
            font-weight: bold;
            padding: 6px 14px;
            border-radius: 6px;
            cursor: pointer;
            font-size: 12px;
            transition: opacity 0.15s;
        }
        .preview-btn:hover {
            opacity: 0.9;
        }
        td[contenteditable="true"], th[contenteditable="true"] {
            outline: 2px dashed #3b82f6 !important;
            background-color: #eff6ff !important;
        }
        td[contenteditable="true"]:focus, th[contenteditable="true"]:focus {
            outline: 2px solid #2563eb !important;
            background-color: #dbeafe !important;
        }
        @media print {
            body { padding: 0 !important; background: white !important; }
            .no-print { display: none !important; }
            .pdf-recap-root {
                box-shadow: none !important;
                border: none !important;
                padding: 0 !important;
                margin: 0 !important;
                max-width: none !important;
                width: 100% !important;
            }
            td[contenteditable="true"], th[contenteditable="true"] {
                outline: none !important;
                background-color: transparent !important;
            }
        }
    </style>
</head>
<body>
    ${!isPdf ? `
    <div class="no-print preview-bar">
        <div style="font-size: 13px; font-weight: 800; display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 15px;">📊</span>
            <span>Pratinjau Rekap Absensi Bulanan &mdash; ${escapeHTML(singkatanPt)}</span>
        </div>
        <div style="display: flex; gap: 8px; align-items: center;">
            <button id="toggleEditBtn" class="preview-btn" style="background: #3b82f6; color: white;" onclick="toggleDocEdit()" title="Klik untuk mengedit langsung angka atau teks pada dokumen ini">
                ✏️ Mode Edit Tabel
            </button>
            <button class="preview-btn" style="background: #10b981; color: white;" onclick="downloadThisDocHtml()" title="Unduh berkas .html mandiri">
                💾 Unduh Berkas HTML
            </button>
            <button class="preview-btn" style="background: #f59e0b; color: #0f172a;" onclick="window.print()" title="Cetak atau simpan ke PDF">
                🖨️ Cetak / Simpan PDF
            </button>
            <button class="preview-btn" style="background: #334155; color: white;" onclick="window.close()" title="Tutup pratinjau">
                ✕ Tutup
            </button>
        </div>
    </div>
    <div id="editNotice" class="no-print" style="display: none; max-width: 1047px; margin: 0 auto 12px auto; background: #fef3c7; border: 1.5px dashed #f59e0b; color: #92400e; padding: 10px 16px; font-size: 11.5px; border-radius: 8px; text-align: center; font-weight: 700;">
        ✏️ Mode edit aktif! Anda dapat mengklik tabel atau teks mana saja untuk mengedit angka, nama, atau jam. Setelah selesai, klik tombol <strong>"Unduh Berkas HTML"</strong> atau <strong>"Cetak / Simpan PDF"</strong> di atas.
    </div>
    ` : ''}

    <div class="pdf-recap-root" id="reportRoot">
        <div class="report-card">
            <div class="kop-surat">
                <div class="kop-logo-wrapper">
                    ${logoDataUrl ? `<img src="${logoDataUrl}" class="kop-logo" alt="Logo Perusahaan" />` : `<div style="font-size: 16pt; font-weight: 900; color: ${themeColor};">${escapeHTML(singkatanPt)}</div>`}
                </div>
                <div class="company-block">
                    <h1 class="company-name">${escapeHTML(namaPt)}</h1>
                    <p class="company-address">${escapeHTML(alamatPt || "Jl. Raya Dukuh, Industri Anggadita, Karawang Timur")}</p>
                </div>
            </div>

            <div class="report-header">
                <h2 class="report-title">LAPORAN KEHADIRAN TENAGA KERJA</h2>
                <p class="report-period">
                    Periode: <strong>${escapeHTML(formattedStart)}</strong> s/d <strong>${escapeHTML(formattedEnd)}</strong>
                </p>
            </div>

            <table class="recap-table">
                <thead>
                    <tr>
                        <th class="border-r-white" style="width: 5%;">NO</th>
                        <th class="border-r-white" style="width: 33%;">NAMA KARYAWAN</th>
                        <th class="border-r-white" style="width: 24%;">DEPT / JABATAN</th>
                        <th class="border-r-white" style="width: 19%;">TOTAL HADIR HARI KERJA</th>
                        <th style="width: 19%;">TOTAL LEMBUR (JAM)</th>
                    </tr>
                </thead>
                <tbody>
                    ${tableRowsHtml}
                </tbody>
            </table>

            ${singleEmpDetailsHtml}
        </div>
    </div>

    ${!isPdf ? `
    <script>
        var isEditing = false;
        function toggleDocEdit() {
            isEditing = !isEditing;
            var tables = document.querySelectorAll('.recap-table');
            var btn = document.getElementById('toggleEditBtn');
            var notice = document.getElementById('editNotice');
            tables.forEach(function(tbl) {
                var cells = tbl.querySelectorAll('td');
                cells.forEach(function(c) {
                    c.contentEditable = isEditing ? 'true' : 'false';
                });
            });
            if (btn) {
                btn.innerHTML = isEditing ? '✅ Selesai Edit' : '✏️ Mode Edit Tabel';
                btn.style.background = isEditing ? '#059669' : '#3b82f6';
            }
            if (notice) {
                notice.style.display = isEditing ? 'block' : 'none';
            }
        }
        function downloadThisDocHtml() {
            var clone = document.documentElement.cloneNode(true);
            var editableCells = clone.querySelectorAll('[contenteditable]');
            editableCells.forEach(function(el) {
                el.removeAttribute('contenteditable');
            });
            var notice = clone.querySelector('#editNotice');
            if (notice) notice.style.display = 'none';
            var blob = new Blob([clone.outerHTML], { type: 'text/html;charset=utf-8' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = ${JSON.stringify(docTitle + ".html")};
            document.body.appendChild(a);
            a.click();
            setTimeout(function() { document.body.removeChild(a); URL.revokeObjectURL(url); }, 2000);
        }
    </script>
    ` : ''}
</body>
</html>`;
    };

    const handleExportPdfRingkasan = async () => {
        if (!displayRingkasanData || displayRingkasanData.length === 0) {
            toast({ title: "Tidak ada data", description: "Belum ada data untuk rentang tanggal ini.", variant: "destructive" });
            return;
        }

        setIsExportingPdfRingkasan(true);
        try {
            const html2pdfLib = await loadHtml2Pdf();
            const logoDataUrl = await fetchLogoBase64();

            const exportTargetData = filteredDisplayRingkasanData; if (false) { const _unused = selectedEmployeeId === "all"
                ? displayRingkasanData
                : displayRingkasanData.filter((r: any) => String(r.userId) === selectedEmployeeId); }

            if (exportTargetData.length === 0) {
                toast({ title: "Tidak ada data", description: "Tidak ada data untuk karyawan yang dipilih.", variant: "destructive" });
                setIsExportingPdfRingkasan(false);
                return;
            }

            const formattedStart = safeFormatDate(ringkasanStartDate, "d MMMM yyyy");
            const formattedEnd = safeFormatDate(ringkasanEndDate, "d MMMM yyyy");
            const themeColor = config?.hexPrimary || "#ea580c";

            const periodStart = safeFormatDate(ringkasanStartDate, "dd MMM yyyy", { locale: id }).toUpperCase();
            const periodEnd = safeFormatDate(ringkasanEndDate, "dd MMM yyyy", { locale: id }).toUpperCase();
            const periodStr = `${periodStart} - ${periodEnd}`;
            const empSuffix = selectedEmployeeId === "all" ? "" : ` - ${(exportTargetData[0]?.nama || '').replace(/\s+/g, ' ')}`;
            const pdfFileName = `LAPORAN REKAP ABSENSI TENAGA KERJA ${singkatanPt} - ${periodStr}${empSuffix}.pdf`;

            const html = buildRingkasanReportHtml({
                exportTargetData,
                formattedStart,
                formattedEnd,
                periodStr,
                themeColor,
                logoDataUrl,
                isPdf: true,
                docTitle: pdfFileName.replace('.pdf', '')
            });

            const pdfBlob = await renderRecapHtmlToPdfBlob({
                html,
                pdfFileName,
                html2pdfLib,
                splitMode: "combine"
            });

            triggerBlobDownload(pdfBlob, pdfFileName);
            toast({
                title: "✅ PDF Berhasil Diunduh",
                description: pdfFileName
            });
        } catch (err: any) {
            toast({
                title: "Gagal Export PDF",
                description: err?.message || "Terjadi kesalahan saat memproses file PDF.",
                variant: "destructive"
            });
        } finally {
            setIsExportingPdfRingkasan(false);
        }
    };

    const handleExportHtmlRingkasan = async (mode: 'download' | 'preview' = 'download') => {
        if (!displayRingkasanData || displayRingkasanData.length === 0) {
            toast({ title: "Tidak ada data", description: "Belum ada data untuk rentang tanggal ini.", variant: "destructive" });
            return;
        }

        setIsExportingHtmlRingkasan(true);
        try {
            const logoDataUrl = await fetchLogoBase64();

            const exportTargetData = filteredDisplayRingkasanData; if (false) { const _unused = selectedEmployeeId === "all"
                ? displayRingkasanData
                : displayRingkasanData.filter((r: any) => String(r.userId) === selectedEmployeeId); }

            if (exportTargetData.length === 0) {
                toast({ title: "Tidak ada data", description: "Tidak ada data untuk karyawan yang dipilih.", variant: "destructive" });
                setIsExportingHtmlRingkasan(false);
                return;
            }

            const formattedStart = safeFormatDate(ringkasanStartDate, "d MMMM yyyy");
            const formattedEnd = safeFormatDate(ringkasanEndDate, "d MMMM yyyy");
            const themeColor = config?.hexPrimary || "#ea580c";

            const periodStart = safeFormatDate(ringkasanStartDate, "dd MMM yyyy", { locale: id }).toUpperCase();
            const periodEnd = safeFormatDate(ringkasanEndDate, "dd MMM yyyy", { locale: id }).toUpperCase();
            const periodStr = `${periodStart} - ${periodEnd}`;
            const empSuffix = selectedEmployeeId === "all" ? "" : ` - ${(exportTargetData[0]?.nama || '').replace(/\s+/g, ' ')}`;
            const baseFileName = `LAPORAN REKAP ABSENSI TENAGA KERJA ${singkatanPt} - ${periodStr}${empSuffix}`;
            const htmlFileName = `${baseFileName}.html`;

            const html = buildRingkasanReportHtml({
                exportTargetData,
                formattedStart,
                formattedEnd,
                periodStr,
                themeColor,
                logoDataUrl,
                isPdf: false,
                docTitle: baseFileName
            });

            if (mode === 'preview') {
                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                const blobUrl = URL.createObjectURL(blob);
                window.open(blobUrl, '_blank');
                toast({
                    title: "🌐 Pratinjau HTML Rekap Dibuka",
                    description: "Anda dapat melihat dan mengedit tabel langsung pada tab baru browser."
                });
            } else {
                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                const blobUrl = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.style.display = 'none';
                a.href = blobUrl;
                a.download = htmlFileName;
                document.body.appendChild(a);
                a.click();
                setTimeout(() => {
                    document.body.removeChild(a);
                    URL.revokeObjectURL(blobUrl);
                }, 5000);
                toast({
                    title: "✅ Berkas HTML Rekap Berhasil Diunduh",
                    description: `${htmlFileName} (lengkap dengan fitur edit).`
                });
            }
        } catch (err: any) {
            toast({
                title: "Gagal Export HTML",
                description: err?.message || "Terjadi kesalahan saat memproses berkas HTML.",
                variant: "destructive"
            });
        } finally {
            setIsExportingHtmlRingkasan(false);
        }
    };
    const handleExportCompleteRecap = async (mode: 'pdf' | 'html' = 'pdf') => {
        setIsExportingCompletePdf(true);
        setExportProgress("Menyiapkan data rekap lengkap beserta foto bukti...");
        try {
            const html2pdfLib = await loadHtml2Pdf();
            const logoDataUrl = await fetchLogoBase64();

            const sDate = startOfDay(new Date(ringkasanStartDate));
            const eDate = endOfDay(new Date(ringkasanEndDate));
            const sStr = format(sDate, "yyyy-MM-dd");
            const eStr = format(eDate, "yyyy-MM-dd");

            let sourceAttendance: Attendance[] = [];
            try {
                const res = await fetch(`/api/attendance?startDate=${sStr}&endDate=${eStr}`);
                if (res.ok) {
                    sourceAttendance = await res.json();
                } else {
                    sourceAttendance = ringkasanAttendanceData || allAttendance || [];
                }
            } catch (_) {
                sourceAttendance = ringkasanAttendanceData || allAttendance || [];
            }

            const activeEmployees = (users || [])
                .filter(u => !isAdminUser(u))
                .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'));

            let targetEmployees = activeEmployees.filter(u => !isResignedUser(u));
            if (selectedEmployeeIds.length > 0) {
                targetEmployees = activeEmployees.filter(u => selectedEmployeeIds.includes(String(u.id)));
            } else if (selectedEmployeeId !== "all") {
                targetEmployees = activeEmployees.filter(u => String(u.id) === selectedEmployeeId);
            }

            if (targetEmployees.length === 0) {
                toast({ title: "Tidak ada karyawan", description: "Pilih setidaknya 1 karyawan untuk diekspor.", variant: "destructive" });
                setIsExportingCompletePdf(false);
                return;
            }

            const targetUserIds = new Set(targetEmployees.map(u => u.id));
            const recordsToExport = sourceAttendance.filter(a => targetUserIds.has(a.userId));

            const imageCache = await preloadAttendanceImages(recordsToExport, (loaded, total) => {
                setExportProgress(`Memuat bukti foto (${loaded}/${total})...`);
            });

            const periodStart = safeFormatDate(ringkasanStartDate, "dd MMM yyyy", { locale: id }).toUpperCase();
            const periodEnd = safeFormatDate(ringkasanEndDate, "dd MMM yyyy", { locale: id }).toUpperCase();
            const periodStr = `${periodStart} - ${periodEnd}`;
            const empSuffix = targetEmployees.length === 1
                ? ` - ${(targetEmployees[0].fullName || '').replace(/\s+/g, ' ')}`
                : (targetEmployees.length < activeEmployees.length ? ` - ${targetEmployees.length}_KARYAWAN` : "");
            const baseFileName = `REKAP LENGKAP ABSENSI DAN BUKTI LEMBUR ${singkatanPt} - ${periodStr}${empSuffix}`;
            const themeColor = config?.hexPrimary || "#ea580c";

            setExportProgress(mode === 'pdf' ? "Menyusun berkas PDF lengkap..." : "Menyusun berkas HTML...");
            const html = buildRecapReportHtml({
                docTitle: baseFileName,
                periodStr,
                namaPt,
                singkatanPt,
                alamatPt,
                logoDataUrl,
                usersList: targetEmployees,
                processedData: recordsToExport,
                startDate: sDate,
                endDate: eDate,
                imageCache,
                isPdf: mode === 'pdf',
                pageSplitMode: "combine",
                summaryRows: filteredDisplayRingkasanData,
                themeColor
            });

            if (mode === 'html') {
                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                const blobUrl = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.style.display = 'none';
                a.href = blobUrl;
                a.download = `${baseFileName}.html`;
                document.body.appendChild(a);
                a.click();
                setTimeout(() => {
                    document.body.removeChild(a);
                    URL.revokeObjectURL(blobUrl);
                }, 5000);
                toast({ title: "✅ Rekap Lengkap HTML Berhasil Diunduh", description: `${baseFileName}.html` });
            } else {
                const pdfBlob = await renderRecapHtmlToPdfBlob({
                    html,
                    pdfFileName: `${baseFileName}.pdf`,
                    html2pdfLib,
                    splitMode: "combine"
                });
                triggerBlobDownload(pdfBlob, `${baseFileName}.pdf`);
                toast({ title: "✅ Rekap Lengkap PDF Berhasil Diunduh", description: `${baseFileName}.pdf` });
            }
        } catch (err: any) {
            toast({ title: "Gagal Cetak Rekap Lengkap", description: err?.message || "Terjadi kesalahan.", variant: "destructive" });
        } finally {
            setIsExportingCompletePdf(false);
            setExportProgress("");
        }
    };
    // ========== END RINGKASAN ==========
    const manualMutation = useMutation({
        mutationFn: async (data: any) => {
            const isEdit = !!editingAttendance?.id;
            const url = isEdit ? `/api/admin/attendance/${editingAttendance!.id}` : "/api/admin/attendance/manual";
            const method = isEdit ? 'PUT' : 'POST';
            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
            if (!res.ok) throw new Error(await res.text() || "Gagal menyimpan data");
            const attendanceResult = await res.json();
            const targetAttId = editingAttendance?.id || attendanceResult?.id;

            // Simpan Data Lembur Manual jika diisi
            if (targetAttId && showOvertimeInput && manualOvertime.startTime) {
                const attDateStr = manualEntry.date;
                const startIso = `${attDateStr}T${manualOvertime.startTime}:00`;
                const endIso = manualOvertime.endTime ? `${attDateStr}T${manualOvertime.endTime}:00` : null;

                if (manualOvertime.id) {
                    await fetch(`/api/admin/overtimes/${manualOvertime.id}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            startTime: startIso,
                            endTime: endIso,
                            description: manualOvertime.description,
                            status: endIso ? "completed" : "ongoing"
                        })
                    });
                } else {
                    await fetch("/api/admin/overtimes/manual", {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            attendanceId: targetAttId,
                            startTime: startIso,
                            endTime: endIso,
                            description: manualOvertime.description,
                            status: endIso ? "completed" : "ongoing"
                        })
                    });
                }
            }

            return attendanceResult;
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
            await queryClient.invalidateQueries({ queryKey: ["/api/admin/overtimes"] });
            setIsManualModalOpen(false);
            setEditingAttendance(null);
            setShowOvertimeInput(false);
            setManualOvertime({ id: null, startTime: "", endTime: "", description: "" });
            toast({ title: "Berhasil", description: "Data absensi & lembur telah diperbarui." });
        },
        onError: (err: any) => {
            toast({ title: "Gagal", description: err.message, variant: "destructive" });
        }
    });

    const deleteMutation = useMutation({
        mutationFn: async (id: number) => {
            const res = await fetch(`/api/admin/attendance/${id}`, { method: 'DELETE' });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.message || "Gagal menghapus data");
            }
            return res.status === 204 ? { id } : res.json().catch(() => ({ id }));
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
            await queryClient.invalidateQueries({ queryKey: ["/api/admin/overtimes"] });
            setDeleteConfirmId(null);
            toast({ title: "Dihapus", description: "Data absensi berhasil dihapus." });
        },
        onError: (err: any) => {
            toast({ title: "Gagal", description: err.message, variant: "destructive" });
        }
    });

    const handleOpenManualModal = (existing?: Attendance) => {
        if (existing) {
            setEditingAttendance(existing);
            const toTime = (d: string | Date | null | undefined) => d ? format(new Date(d), "HH:mm") : "";
            setManualEntry({
                userId: String(existing.userId),
                date: format(new Date(existing.date), "yyyy-MM-dd"),
                checkIn: toTime(existing.checkIn),
                checkOut: toTime(existing.checkOut),
                breakStart: toTime(existing.breakStart),
                breakEnd: toTime(existing.breakEnd),
                status: existing.status || "present",
                notes: existing.notes || "",
                shift: existing.shift || "-"
            });

            // Cek apakah ada record lembur untuk absensi ini
            const ot = allOvertimes?.find(o => o.attendanceId === existing.id);
            if (ot) {
                setShowOvertimeInput(true);
                setManualOvertime({
                    id: ot.id,
                    startTime: ot.startTime ? format(new Date(ot.startTime), "HH:mm") : "",
                    endTime: ot.endTime ? format(new Date(ot.endTime), "HH:mm") : "",
                    description: ot.description || "",
                });
            } else {
                setShowOvertimeInput(false);
                setManualOvertime({ id: null, startTime: "", endTime: "", description: "" });
            }
        } else {
            setEditingAttendance(null);
            setManualEntry({
                userId: "",
                date: format(new Date(), "yyyy-MM-dd"),
                checkIn: "",
                checkOut: "",
                breakStart: "",
                breakEnd: "",
                status: "present",
                notes: "",
                shift: "-"
            });
            setShowOvertimeInput(false);
            setManualOvertime({ id: null, startTime: "", endTime: "", description: "" });
        }
        setIsManualModalOpen(true);
    };

    const buildRecapReportHtml = ({
        docTitle,
        periodStr,
        namaPt,
        singkatanPt,
        alamatPt,
        logoDataUrl,
        usersList,
        processedData,
        startDate,
        endDate,
        imageCache = {},
        isPdf = false,
        pageSplitMode = "split",
        summaryRows,
        themeColor = "#ea580c"
    }: {
        docTitle: string;
        periodStr: string;
        namaPt: string;
        singkatanPt: string;
        alamatPt: string;
        logoDataUrl: string;
        usersList: any[];
        processedData: any[];
        startDate: Date;
        endDate: Date;
        imageCache?: Record<string, string>;
        isPdf?: boolean;
        pageSplitMode?: "split" | "combine";
        summaryRows?: any[];
        themeColor?: string;
    }) => {
        const escapeHTML = (value: any): string => {
            if (value === null || value === undefined) return "";
            return String(value)
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&#039;");
        };

        const NAMA_HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
        const NAMA_BULAN = [
            "Januari", "Februari", "Maret", "April", "Mei", "Juni",
            "Juli", "Agustus", "September", "Oktober", "November", "Desember"
        ];

        const formatTanggalIndo = (date: Date): string => {
            return `${NAMA_HARI[date.getDay()]}, ${date.getDate()} ${NAMA_BULAN[date.getMonth()]} ${date.getFullYear()}`;
        };

        const formatISO = (date: Date): string => {
            const y = date.getFullYear();
            const m = String(date.getMonth() + 1).padStart(2, "0");
            const d = String(date.getDate()).padStart(2, "0");
            return `${y}-${m}-${d}`;
        };

        const formatTimeDot = (dateVal: any): string => {
            if (!dateVal) return "-";
            try {
                return format(new Date(dateVal), "HH.mm");
            } catch (_) {
                return "-";
            }
        };

        const formatJamKerjaIndo = (minutes: number): string => {
            if (minutes <= 0) return "-";
            const h = Math.floor(minutes / 60);
            const m = minutes % 60;
            if (h > 0 && m > 0) return `${h} jam ${m} menit`;
            if (h > 0) return `${h} jam 0 menit`;
            return `${m} menit`;
        };

        const normalisasiStatus = (status: string | null | undefined): string => {
            if (!status) return "HADIR";
            const s = String(status).trim().toUpperCase();
            if (s === "PRESENT") return "HADIR";
            if (s === "LATE") return "TELAT";
            if (s === "SICK") return "SAKIT";
            if (s === "PERMISSION") return "IZIN";
            if (s === "CUTI") return "CUTI";
            if (s === "ABSENT") return "ALPHA";
            return s;
        };

        const classStatus = (status: string): string => {
            switch (status) {
                case "HADIR": return "status-hadir";
                case "TELAT": return "status-telat";
                case "SAKIT": return "status-sakit";
                case "IZIN": return "status-izin";
                case "CUTI": return "status-cuti";
                case "ALPHA": return "status-alpha";
                default: return "status-lain";
            }
        };

        const allDates: Date[] = [];
        let curr = new Date(startDate);
        const end = new Date(endDate);
        curr.setHours(0, 0, 0, 0);
        end.setHours(0, 0, 0, 0);
        while (curr <= end) {
            allDates.push(new Date(curr));
            curr.setDate(curr.getDate() + 1);
        }

        const summaryByUserId = new Map<number, any>();
        if (summaryRows && summaryRows.length > 0) {
            summaryRows.forEach((sr: any) => {
                summaryByUserId.set(Number(sr.userId), sr);
            });
        }

        const uniqueUserIds = Array.from(new Set(processedData.map(r => r.userId)));
        const employeeList = (summaryRows && summaryRows.length > 0)
            ? summaryRows
                .map((sr: any) => usersList?.find(u => Number(u.id) === Number(sr.userId)))
                .filter(Boolean)
            : uniqueUserIds
                .map(uid => usersList?.find(u => u.id === uid))
                .filter(Boolean)
                .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'));

        let summarySectionHtml = "";
        if (summaryRows && summaryRows.length > 0) {
            const totalSummaryLemburHours = summaryRows.reduce((acc: number, r: any) => acc + (Number(r.totalLemburHours) || 0), 0);
            const summaryBodyRows = summaryRows.map((row: any, idx: number) => `
                <tr>
                    <td style="text-align:center;font-weight:700;color:#475569;">${idx + 1}</td>
                    <td style="text-align:left;font-weight:700;color:#0f172a;text-transform:uppercase;">${escapeHTML(row.nama)}</td>
                    <td style="text-align:center;font-weight:600;color:#475569;text-transform:uppercase;">${escapeHTML(row.dept)}</td>
                    <td style="text-align:center;font-weight:800;color:#0f172a;background:rgba(234,88,12,0.05);">${escapeHTML(row.totalHadirStr)}</td>
                    <td style="text-align:center;font-weight:800;color:#c2410c;background:#fff7ed;">${escapeHTML(row.totalLemburStr)}</td>
                </tr>
            `).join("");

            summarySectionHtml = `
                <section class="report summary-section">
                    <div class="letterhead">
                        ${logoDataUrl ? `<img src="${logoDataUrl}" class="logo-img" alt="Logo" />` : ''}
                        <div class="company-block">
                            <h1>${escapeHTML(namaPt)}</h1>
                            ${alamatPt ? `<p class="alamat">${escapeHTML(alamatPt)}</p>` : `<p class="alamat">Sistem Manajemen Kehadiran Digital</p>`}
                        </div>
                    </div>
                    <hr class="hr-thick" />
                    <hr class="hr-thin" />

                    <header class="header">
                        <div class="header-left">
                            <div class="company">${escapeHTML(singkatanPt)}</div>
                            <h1 class="title">REKAP RINGKASAN KEHADIRAN &amp; LEMBUR TENAGA KERJA</h1>
                            <p class="period">Periode ${escapeHTML(periodStr)} (${summaryRows.length} Karyawan)</p>
                        </div>
                        <div class="header-right">
                            <div class="report-number">Gabungan Ringkasan + Rincian Harian &amp; Bukti</div>
                        </div>
                    </header>

                    <table class="recap-summary-table">
                        <thead>
                            <tr>
                                <th style="width: 6%;">NO</th>
                                <th style="width: 34%;">NAMA</th>
                                <th style="width: 24%;">DEPT</th>
                                <th style="width: 18%;">TOTAL HADIR HARI KERJA</th>
                                <th style="width: 18%;">TOTAL LEMBUR (JAM)</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${summaryBodyRows}
                            <tr class="summary-total-row">
                                <td colspan="3" style="text-align:right;font-weight:800;text-transform:uppercase;">Total Keseluruhan (${summaryRows.length} Karyawan)</td>
                                <td style="text-align:center;font-weight:700;color:#475569;">Senin–Jumat Reguler</td>
                                <td style="text-align:center;font-weight:900;color:#c2410c;">${totalSummaryLemburHours} Jam</td>
                            </tr>
                        </tbody>
                    </table>
                </section>
            `;
        }

        let reportsHtml = "";

        if (employeeList.length === 0) {
            reportsHtml = `
                <div style="max-width:700px; margin:50px auto; padding:30px; background:white; border:1px solid #ddd; text-align:center;">
                    <h2>Belum ada data absensi</h2>
                    <p>Silakan masukkan data absensi untuk periode ini.</p>
                </div>
            `;
        } else {
            employeeList.forEach((emp, empIdx) => {
                const empName = (emp.fullName || '').toUpperCase();
                const empNik = emp.nik || emp.username || '';
                const summaryRow = summaryByUserId.get(Number(emp.id));
                const weekdayPresentDates = new Set<string>();
                let jumlahTelat = 0;
                let jumlahTidakAbsen = 0;
                let jumlahSakit = 0;
                let jumlahIzin = 0;
                let totalMinsEmp = 0;
                let totalOtHoursCalc = 0;
                const otDatesWithDuration = new Map<string, number>();

                let isiBaris = "";

                allDates.forEach((dateObj) => {
                    const dateIso = formatISO(dateObj);
                    const dow = dateObj.getDay();
                    const isWeekend = dow === 0 || dow === 6;

                    const dayRecords = processedData.filter(
                        r => Number(r.userId) === Number(emp.id) && safeFormatDate(r.date, "yyyy-MM-dd") === dateIso
                    );

                    const empOvertimes = (allOvertimes || []).filter(ot => {
                        if (!ot || ot.employeeApproval === 'rejected' || ot.status === 'cancelled') return false;
                        const targetUserId = ot.userId || (ot.attendance ? ot.attendance.userId : undefined);
                        if (Number(targetUserId) !== Number(emp.id)) return false;
                        const otDateStr = ot.date ? safeFormatDate(ot.date, "yyyy-MM-dd") : (ot.startTime ? safeFormatDate(ot.startTime, "yyyy-MM-dd") : "");
                        return otDateStr === dateIso;
                    });

                    let daySplHours = 0;
                    empOvertimes.forEach(ot => {
                        if (ot.startTime && ot.endTime) {
                            const otDateObj = ot.date ? new Date(ot.date) : new Date(ot.startTime);
                            const isWeekendOt = otDateObj.getDay() === 0 || otDateObj.getDay() === 6;
                            const hrs = normalizeOvertimeDuration(ot.startTime, ot.endTime, isWeekendOt, ot.breakHours);
                            if (hrs > 0) {
                                daySplHours += hrs;
                                otDatesWithDuration.set(dateIso, (otDatesWithDuration.get(dateIso) || 0) + hrs);
                            }
                        }
                    });
                    totalOtHoursCalc += daySplHours;

                    let weekendAttOtHours = 0;
                    if (isWeekend && dayRecords.length > 0) {
                        const cin = dayRecords.find(r => r.checkIn)?.checkIn;
                        const cout = [...dayRecords].reverse().find(r => r.checkOut)?.checkOut;
                        const netWeekendHrs = calculateWeekendOvertimeHours(cin, cout);
                        const existingSplHrs = otDatesWithDuration.get(dateIso) || 0;
                        if (existingSplHrs === 0 && netWeekendHrs > 0) {
                            weekendAttOtHours = netWeekendHrs;
                            totalOtHoursCalc += netWeekendHrs;
                        } else if (netWeekendHrs > existingSplHrs) {
                            weekendAttOtHours = netWeekendHrs - existingSplHrs;
                            totalOtHoursCalc += weekendAttOtHours;
                        }
                    }

                    let overtimeTextHtml = "";
                    if (empOvertimes.length > 0) {
                        overtimeTextHtml = empOvertimes.map(ot => {
                            const startStr = formatTimeDot(ot.startTime);
                            const endStr = ot.endTime ? formatTimeDot(ot.endTime) : (ot.status === 'ongoing' ? 'Berlangsung' : '-');
                            const otDateObj = ot.date ? new Date(ot.date) : (ot.startTime ? new Date(ot.startTime) : dateObj);
                            const isWeekendOt = otDateObj.getDay() === 0 || otDateObj.getDay() === 6;
                            const netOtHrs = (ot.startTime && ot.endTime)
                                ? normalizeOvertimeDuration(ot.startTime, ot.endTime, isWeekendOt, ot.breakHours)
                                : 0;
                            let durStr = "";
                            if (ot.startTime && ot.endTime) {
                                if (netOtHrs > 0) {
                                    durStr = `${netOtHrs} jam`;
                                } else {
                                    const mins = Math.round((new Date(ot.endTime).getTime() - new Date(ot.startTime).getTime()) / 60000);
                                    if (mins > 0) {
                                        const h = Math.floor(mins / 60);
                                        const m = mins % 60;
                                        durStr = h > 0 ? (m > 0 ? `${h} jam ${m} menit` : `${h} jam`) : `${m} menit`;
                                    }
                                }
                            }
                            const descStr = ot.description || ot.finalDescription || "";
                            const statusLabel = ot.status === 'completed'
                                ? (ot.isAutoCompleted ? 'Selesai Otomatis' : 'Selesai & Disetujui')
                                : (ot.employeeApproval === 'approved' ? 'Disetujui (Belum Selesai)' : 'Pending');

                            let block = `<div class="lembur-block">`;
                            block += `<div class="lembur-title">Lembur SPL: <strong>${escapeHTML(startStr)} sampai ${escapeHTML(endStr)}</strong> ${durStr ? `<span class="lembur-durasi">(${durStr})</span>` : ''}</div>`;
                            if (descStr) {
                                block += `<div class="lembur-desc">Keterangan: ${escapeHTML(descStr)}</div>`;
                            }
                            block += `<div class="lembur-status">Status Lembur: <strong>${escapeHTML(statusLabel)}</strong></div>`;
                            block += `</div>`;
                            return block;
                        }).join("");
                    }

                    if (isWeekend && weekendAttOtHours > 0) {
                        const cin = dayRecords.find(r => r.checkIn)?.checkIn;
                        const cout = [...dayRecords].reverse().find(r => r.checkOut)?.checkOut;
                        overtimeTextHtml += `
                            <div class="lembur-block">
                                <div class="lembur-title">Lembur Akhir Pekan (${daySplHours > 0 ? 'Selisih Jam Aktual' : 'Tanpa SPL'}): <strong>${escapeHTML(formatTimeDot(cin))} sampai ${escapeHTML(formatTimeDot(cout))}</strong> <span class="lembur-durasi">(+${weekendAttOtHours} jam)</span></div>
                            </div>
                        `;
                    }

                    const photoList: { url: string; label: string }[] = [];
                    dayRecords.forEach((rec, sIdx) => {
                        const sPrefix = dayRecords.length > 1 ? `S${sIdx + 1} ` : "";
                        if (rec.checkInPhoto) photoList.push({ url: rec.checkInPhoto, label: `${sPrefix}Absen Masuk` });
                        if (rec.breakStartPhoto) photoList.push({ url: rec.breakStartPhoto, label: `${sPrefix}Istirahat` });
                        if (rec.breakEndPhoto) photoList.push({ url: rec.breakEndPhoto, label: `${sPrefix}Selesai Ist` });
                        if (rec.checkOutPhoto) photoList.push({ url: rec.checkOutPhoto, label: `${sPrefix}Absen Pulang` });
                        if ((rec as any).lateReasonPhoto) photoList.push({ url: (rec as any).lateReasonPhoto, label: `${sPrefix}Bukti Telat` });
                    });

                    empOvertimes.forEach(ot => {
                        if (ot.initialProofUrl) photoList.push({ url: ot.initialProofUrl, label: "Awal Lembur" });
                        if (ot.finalProofUrl) photoList.push({ url: ot.finalProofUrl, label: "Hasil Lembur" });
                    });

                    let photoCellHtml = "";
                    if (photoList.length > 0) {
                        photoCellHtml = `<div class="photo-grid">` +
                            photoList.map(p => {
                                const rawUrl = p.url;
                                const resolved = resolveFileUrl(rawUrl);
                                const fullUrl = resolved.startsWith('http')
                                    ? resolved
                                    : `${window.location.origin}${resolved.startsWith('/') ? '' : '/'}${resolved}`;
                                const src = imageCache[rawUrl] || imageCache[resolved] || imageCache[fullUrl] || fullUrl;
                                return `
                                    <div class="photo-item">
                                        <img src="${escapeHTML(src)}" class="photo-img" alt="${escapeHTML(p.label)}" loading="eager" />
                                        <span class="photo-label">${escapeHTML(p.label)}</span>
                                    </div>
                                `;
                            }).join("") +
                            `</div>`;
                    } else {
                        photoCellHtml = `<span class="no-photo">-</span>`;
                    }

                    if (dayRecords.length === 0) {
                        if (!isWeekend) jumlahTidakAbsen++;
                        isiBaris += `
                            <tr>
                                <td class="date-column">${formatTanggalIndo(dateObj)}</td>
                                <td>
                                    <div class="${isWeekend ? 'status-lain' : 'tidak-absen'}">${isWeekend ? 'AKHIR PEKAN / LIBUR' : 'TIDAK ABSEN'}</div>
                                    ${overtimeTextHtml}
                                </td>
                                <td>${photoCellHtml}</td>
                            </tr>
                        `;
                    } else {
                        const rec = dayRecords[0];
                        const statusNorm = normalisasiStatus(rec.status);
                        const kelas = classStatus(statusNorm);

                        const hasPresent = dayRecords.some(r =>
                            (r.checkIn || r.status === "present" || r.status === "late") &&
                            !["sick", "permission", "cuti", "off", "absent"].includes(r.status || "")
                        );
                        if (!isWeekend && hasPresent) weekdayPresentDates.add(dateIso);
                        if (!isWeekend && dayRecords.some(r => normalisasiStatus(r.status) === "TELAT")) jumlahTelat++;
                        if (!isWeekend && statusNorm === "SAKIT") jumlahSakit++;
                        if (!isWeekend && statusNorm === "IZIN") jumlahIzin++;

                        const { netWorkMins } = calculateDailyTotal(dayRecords);
                        if (!isWeekend && netWorkMins > 0) {
                            totalMinsEmp += netWorkMins;
                        }
                        const jamKerjaStr = netWorkMins > 0 ? formatJamKerjaIndo(netWorkMins) : "";

                        const rDate = new Date(dateIso);
                        const today = new Date();
                        const isPastDay = new Date(rDate.getFullYear(), rDate.getMonth(), rDate.getDate()).getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
                        const missingCheckoutLabel = isPastDay ? "Tdk Absen Pulang" : "Belum Absen Pulang";
                        const missingCheckoutColor = isPastDay ? "#e11d48" : "#d97706";

                        const resolvedShift = getResolvedShiftForRow(rec);
                        const shiftBadgeHtml = resolvedShift && resolvedShift !== "-"
                            ? ` <span style="font-size:5.8pt;color:#475569;font-weight:700;">• ${escapeHTML(resolvedShift)}</span>`
                            : "";

                        let cellHtml = `
                            <td>
                                <div class="${kelas}">${escapeHTML(isWeekend && hasPresent ? 'LEMBUR AKHIR PEKAN' : statusNorm)}${shiftBadgeHtml}</div>
                        `;

                        dayRecords.forEach((sRec, sIdx) => {
                            const masuk = formatTimeDot(sRec.checkIn);
                            const pulang = formatTimeDot(sRec.checkOut);
                            const sessionPrefix = dayRecords.length > 1 ? `<span style="color:#dc2626;font-weight:800;">[Sesi ${sIdx + 1}]</span> ` : "";

                            if (masuk !== "-" || pulang !== "-") {
                                cellHtml += `
                                    <div class="jam">${sessionPrefix}Jam: <strong>${escapeHTML(masuk)} sampai </strong>${pulang !== "-" ? `<strong>${escapeHTML(pulang)}</strong>` : `<span style="color:${missingCheckoutColor};font-weight:bold;">${missingCheckoutLabel}</span>`}</div>
                                `;
                            }

                            const istirahatStart = formatTimeDot(sRec.breakStart);
                            const istirahatEnd = formatTimeDot(sRec.breakEnd);
                            if (istirahatStart !== "-" || istirahatEnd !== "-") {
                                cellHtml += `
                                    <div class="jam-istirahat">${sessionPrefix}Istirahat: <strong>${istirahatStart} sampai ${istirahatEnd}</strong></div>
                                `;
                            }

                            const sLateReason = sRec.lateReason || (sRec as any).late_reason || "";
                            if (sLateReason) {
                                cellHtml += `
                                    <div class="alasan-telat"><strong>Alasan Telat:</strong> ${escapeHTML(sLateReason)}</div>
                                `;
                            }

                            if (sRec.notes) {
                                cellHtml += `
                                    <div class="keterangan">${sessionPrefix}${escapeHTML(sRec.notes)}</div>
                                `;
                            }
                        });

                        if (jamKerjaStr && !isWeekend) {
                            cellHtml += `
                                <div class="jam-kerja">Jam kerja: <strong>${escapeHTML(jamKerjaStr)}</strong></div>
                            `;
                        }

                        if (overtimeTextHtml) {
                            cellHtml += overtimeTextHtml;
                        }

                        cellHtml += `</td>`;

                        isiBaris += `
                            <tr>
                                <td class="date-column">${formatTanggalIndo(dateObj)}</td>
                                ${cellHtml}
                                <td>${photoCellHtml}</td>
                            </tr>
                        `;
                    }
                });

                const jumlahHadirDisplay = summaryRow ? summaryRow.totalHadirHariKerja : weekdayPresentDates.size;
                const totalHours = Math.floor(totalMinsEmp / 60);
                const totalMinsRem = totalMinsEmp % 60;
                const totalJamKerjaStr = totalMinsEmp > 0 ? `${totalHours} jam ${totalMinsRem} menit` : "-";

                const totalOtHoursDisplay = summaryRow ? summaryRow.totalLemburHours : totalOtHoursCalc;
                const totalJamLemburStr = totalOtHoursDisplay > 0 ? `${totalOtHoursDisplay} Jam` : "0 Jam";

                reportsHtml += `
                    <section class="report">
                        <div class="letterhead">
                            ${logoDataUrl ? `<img src="${logoDataUrl}" class="logo-img" alt="Logo" />` : ''}
                            <div class="company-block">
                                <h1>${escapeHTML(namaPt)}</h1>
                                ${alamatPt ? `<p class="alamat">${escapeHTML(alamatPt)}</p>` : `<p class="alamat">Sistem Manajemen Kehadiran Digital</p>`}
                            </div>
                        </div>
                        <hr class="hr-thick" />
                        <hr class="hr-thin" />

                        <header class="header">
                            <div class="header-left">
                                <div class="company">${escapeHTML(singkatanPt)}</div>
                                <h1 class="title">LAPORAN KEHADIRAN TENAGA KERJA</h1>
                                <p class="period">Periode ${escapeHTML(periodStr)}</p>
                            </div>
                            <div class="header-right">
                                <h2 class="employee-name">${escapeHTML(empName)}</h2>
                                ${empNik ? `<div class="employee-nik">NIK: ${escapeHTML(empNik)}</div>` : ''}
                                <div class="report-number">No. ${empIdx + 1}</div>
                            </div>
                        </header>

                        <div class="summary">
                            <div class="summary-item">
                                <span class="summary-label">Hadir Kerja</span>
                                <span class="summary-value">${jumlahHadirDisplay} hari</span>
                            </div>
                            <div class="summary-item">
                                <span class="summary-label">Telat</span>
                                <span class="summary-value">${jumlahTelat} hari</span>
                            </div>
                            <div class="summary-item">
                                <span class="summary-label">Tidak Absen (Kerja)</span>
                                <span class="summary-value">${jumlahTidakAbsen} hari</span>
                            </div>
                            <div class="summary-item">
                                <span class="summary-label">Sakit</span>
                                <span class="summary-value">${jumlahSakit} hari</span>
                            </div>
                            <div class="summary-item">
                                <span class="summary-label">Izin</span>
                                <span class="summary-value">${jumlahIzin} hari</span>
                            </div>
                            <div class="summary-item summary-item-highlight">
                                <span class="summary-label">Total Jam Kerja</span>
                                <span class="summary-value summary-value-work">${totalJamKerjaStr}</span>
                            </div>
                            <div class="summary-item summary-item-overtime">
                                <span class="summary-label">Total Jam Lembur</span>
                                <span class="summary-value summary-value-overtime">${totalJamLemburStr}</span>
                            </div>
                        </div>

                        <table class="attendance-table">
                            <thead>
                                <tr>
                                    <th style="width: 18%;">TANGGAL</th>
                                    <th style="width: 44%;">KEHADIRAN &amp; LEMBUR</th>
                                    <th style="width: 38%;">BUKTI FOTO ( ABSEN &amp; LEMBUR )</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${isiBaris}
                            </tbody>
                        </table>
                    </section>
                `;
            });
        }

        reportsHtml = `${summarySectionHtml}${reportsHtml}`;

        return `<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHTML(docTitle)}</title>
    <style>
        @page { size: A4 landscape; margin: 6mm 10mm 6mm 10mm; }
        * { box-sizing: border-box; }
        ${isPdf ? `.pdf-recap-root { margin: 0 !important; padding: 0 !important; background: #ffffff; color: #0f172a; font-family: Arial, Helvetica, sans-serif; font-size: 6.5pt; width: 1047px !important; }` : 'html, body { margin: 0; padding: 0; }\n        body { background: #eeeeee; color: #0f172a; font-family: Arial, Helvetica, sans-serif; font-size: 7.5pt; }'}
        .report { 
            width: 100%; 
            max-width: ${isPdf ? "1047px" : "1050px"}; 
            margin: ${isPdf ? "0 0 6mm 0" : "10px auto 30px auto"}; 
            padding: ${isPdf ? "2mm 4mm 4mm 4mm" : "10px 14px"}; 
            background: #ffffff; 
            page-break-after: ${pageSplitMode === "split" ? "always" : "auto"}; 
            page-break-inside: avoid; 
            break-inside: avoid; 
            border-bottom: ${pageSplitMode === "combine" ? "3px double #94a3b8" : "none"};
            padding-bottom: ${pageSplitMode === "combine" ? (isPdf ? "16px" : "35px") : (isPdf ? "4mm" : "10px")};
        }
        .report:last-child { 
            page-break-after: auto; 
            border-bottom: none;
            padding-bottom: ${isPdf ? "6px" : "10px"};
        }
        .summary-section {
            page-break-inside: auto !important;
            break-inside: auto !important;
            page-break-after: always !important;
            break-after: page !important;
        }
        .recap-summary-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7.5pt; margin-top: 4px; }
        .recap-summary-table thead { display: table-header-group; }
        .recap-summary-table th { background: ${themeColor}; color: #ffffff; font-weight: 800; text-transform: uppercase; padding: 6px 5px; border: 1px solid rgba(0,0,0,0.15); text-align: center; font-size: 7pt; }
        .recap-summary-table td { border: 1px solid #cbd5e1; padding: 4.5px 6px; vertical-align: middle; font-size: 7pt; line-height: 1.25; }
        .recap-summary-table tbody tr { page-break-inside: avoid !important; break-inside: avoid !important; }
        .recap-summary-table tbody tr:nth-child(even) { background: #f8fafc; }
        .recap-summary-table .summary-total-row td { background: #f1f5f9 !important; border-top: 2px solid #94a3b8; }
        .letterhead { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; min-height: 36px; }
        .logo-img { height: 36px; max-width: 110px; object-fit: contain; flex-shrink: 0; }
        .company-block { text-align: right; flex-grow: 1; margin-left: 12px; }
        .company-block h1 { font-size: 15px; font-weight: bold; text-transform: uppercase; margin-bottom: 1px; letter-spacing: 0.5px; }
        .company-block .alamat { font-size: 8.5px; font-weight: normal; color: #334155; line-height: 1.2; margin-top: 1px; }
        .hr-thick { border: none; border-top: 2px solid #0f172a; margin: 3px 0 1px; }
        .hr-thin { border: none; border-top: 1px solid #cbd5e1; margin-bottom: 6px; }
        .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1.5px solid #0f172a; padding-bottom: 3px; margin-bottom: 6px; page-break-inside: avoid; }
        .header-left { text-align: left; }
        .header-right { text-align: right; }
        .company { margin-bottom: 1px; font-size: 7pt; font-weight: bold; letter-spacing: 1px; color: #475569; }
        .title { margin: 0; font-size: 9.5pt; font-weight: 800; color: #0f172a; }
        .period { margin: 1px 0 0; color: #475569; font-size: 7pt; }
        .employee-name { margin: 0 0 1px; font-size: 10.5pt; font-weight: 800; text-transform: uppercase; color: #0f172a; }
        .employee-nik { font-size: 7pt; color: #475569; margin-bottom: 1px; }
        .report-number { color: #64748b; font-size: 6.5pt; }
        .summary { display: flex; width: 100%; margin-bottom: 6px; border: 1px solid #cbd5e1; background: #f8fafc; page-break-inside: avoid; }
        .summary-item { flex: 1; padding: 2.5px 4px; border-right: 1px solid #cbd5e1; text-align: center; }
        .summary-item:last-child { border-right: none; }
        .summary-item-highlight { background: #f0fdf4; }
        .summary-item-overtime { background: #fff7ed; }
        .summary-label { display: block; margin-bottom: 1px; color: #64748b; font-size: 6pt; text-transform: uppercase; }
        .summary-value { font-size: 8pt; font-weight: bold; color: #0f172a; }
        .summary-value-work { color: #166534; font-weight: 800; }
        .summary-value-overtime { color: #c2410c; font-weight: 800; }
        .attendance-table { width: 100%; border-collapse: collapse; table-layout: fixed; page-break-inside: auto; break-inside: auto; }
        .attendance-table thead { display: table-header-group; }
        .attendance-table tbody tr { page-break-inside: avoid !important; break-inside: avoid !important; break-inside: avoid-page !important; }
        .attendance-table th { background: #f1f5f9; border: 1px solid #94a3b8; padding: 3px 4px; text-align: left; font-size: 6.8pt; font-weight: 800; text-transform: uppercase; page-break-inside: avoid; }
        .attendance-table td { border: 1px solid #cbd5e1; padding: 2px 4px; vertical-align: middle; font-size: 6.5pt; line-height: 1.2; page-break-inside: avoid !important; break-inside: avoid !important; }
        .attendance-table tbody tr:nth-child(even) { background: #f8fafc; }
        .date-column { font-weight: bold; }
        .status-hadir { color: #166534; font-weight: bold; }
        .status-telat { color: #9a3412; font-weight: bold; }
        .status-sakit { color: #1d4ed8; font-weight: bold; }
        .status-izin { color: #7c3aed; font-weight: bold; }
        .status-cuti { color: #0f766e; font-weight: bold; }
        .status-alpha { color: #991b1b; font-weight: bold; }
        .status-lain { color: #374151; font-weight: bold; }
        .tidak-absen { color: #991b1b; font-weight: bold; letter-spacing: .4px; margin-bottom: 2px; }
        .jam { color: #334155; margin-top: 1px; }
        .jam-istirahat { color: #d97706; margin-top: 1px; font-weight: 500; }
        .jam-kerja { color: #475569; margin-top: 1px; }
        .alasan-telat { color: #dc2626; margin-top: 1px; font-size: 6pt; }
        .keterangan { color: #64748b; margin-top: 1px; font-size: 6pt; }
        .lembur-block { border-top: 1px dashed #cbd5e1; margin-top: 3px; padding-top: 2px; }
        .lembur-title { color: #c2410c; font-size: 6.2pt; }
        .lembur-durasi { color: #15803d; font-weight: bold; margin-left: 2px; }
        .lembur-desc { color: #475569; font-size: 6pt; font-style: italic; }
        .lembur-status { color: #64748b; font-size: 5.8pt; }
        .photo-grid { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; page-break-inside: avoid !important; break-inside: avoid !important; }
        .photo-item { display: flex; flex-direction: column; align-items: center; border: 1px solid #cbd5e1; border-radius: 3px; padding: 2px; background: #ffffff; width: 54px; page-break-inside: avoid !important; break-inside: avoid !important; }
        .photo-img { width: 48px; height: 44px; object-fit: cover; border-radius: 2px; }
        .photo-label { font-size: 5.2pt; font-weight: bold; color: #334155; margin-top: 1.5px; text-transform: uppercase; text-align: center; line-height: 1; white-space: nowrap; }
        .no-photo { color: #94a3b8; font-size: 6.5pt; text-align: center; display: block; }
        .print-container { position: fixed; top: 15px; right: 15px; z-index: 9999; }
        .print-button { border: none; padding: 10px 18px; background: #111827; color: white; border-radius: 4px; cursor: pointer; font-size: 14px; }
        .print-button:hover { background: #374151; }
        .footer { margin-top: 8px; font-size: 7pt; color: #94a3b8; border-top: 1px dashed #cbd5e1; padding-top: 3px; text-align: center; }
        @media screen { ${isPdf ? '' : 'body { padding: 12px; } .report { box-shadow: 0 2px 10px rgba(0, 0, 0, .12); }'} }
        @media print {
            @page { size: A4 landscape; margin: 6mm 10mm 6mm 10mm; }
            body { background: white; padding: 0; margin: 0; font-size: 6.5pt; }
            .print-container, .footer { display: none !important; }
            .report { 
                width: 100% !important; 
                max-width: none !important; 
                min-height: auto !important; 
                margin: 0 0 10mm 0 !important; 
                padding: 2mm 4mm 6mm 4mm !important; 
                box-shadow: none !important; 
                page-break-after: ${pageSplitMode === "split" ? "always !important" : "auto !important"}; 
                page-break-inside: avoid !important; 
                break-inside: avoid !important; 
                border-bottom: ${pageSplitMode === "combine" ? "2px dashed #0f172a !important" : "none !important"}; 
            }
            .report:last-child { 
                border-bottom: none !important; 
                padding-bottom: 2mm !important; 
                margin-bottom: 0 !important; 
            }
            .summary-section {
                page-break-inside: auto !important;
                break-inside: auto !important;
                page-break-after: always !important;
                break-after: page !important;
            }
            .attendance-table { page-break-inside: auto !important; break-inside: auto !important; }
            .attendance-table thead { display: table-header-group !important; }
            .attendance-table tbody tr { page-break-inside: avoid !important; break-inside: avoid !important; break-inside: avoid-page !important; }
            .attendance-table th { padding: 2px 4px !important; font-size: 6.5pt !important; }
            .attendance-table td { padding: 1.5px 4px !important; font-size: 6pt !important; line-height: 1.15 !important; page-break-inside: avoid !important; break-inside: avoid !important; }
            .photo-grid { page-break-inside: avoid !important; break-inside: avoid !important; }
            .photo-item { width: 48px !important; padding: 1.5px !important; page-break-inside: avoid !important; break-inside: avoid !important; }
            .photo-img { width: 43px !important; height: 40px !important; }
            .photo-label { font-size: 4.8pt !important; }
        }
    </style>
</head>
<body>
    ${!isPdf ? `<div class="print-container"><button class="print-button" onclick="window.print()">Cetak / Simpan PDF</button></div>` : ''}
    <div id="laporan" class="pdf-recap-root">${reportsHtml}</div>
    <div class="footer">Dokumen ini dicetak secara otomatis oleh Sistem Absensi ${escapeHTML(namaPt.toUpperCase())} &mdash; ${format(new Date(), "d MMMM yyyy, HH:mm", { locale: id })} WIB</div>
    ${!isPdf ? `<script>window.onload = function() { setTimeout(function() { window.print(); }, 600); };</script>` : ''}
</body>
</html>`;
    };

    const handleExport = async () => {
        let periodStr = '';
        if (reportType === 'daily') {
            periodStr = format(targetDate, "dd MMMM yyyy", { locale: id }).toUpperCase();
        } else if (reportType === 'weekly') {
            periodStr = `${format(startDate, "dd MMM")} - ${format(endDate, "dd MMM yyyy", { locale: id })}`.toUpperCase();
        } else if (reportType === 'custom') {
            periodStr = `${format(startDate, "dd MMM yyyy", { locale: id })} - ${format(endDate, "dd MMM yyyy", { locale: id })}`.toUpperCase();
        } else {
            periodStr = format(targetDate, "MMMM yyyy", { locale: id }).toUpperCase();
        }

        const fileName = `LAPORAN ABSENSI TENAGA KERJA ${singkatanPt} - ${periodStr}.html`;
        setIsExporting(true);
        setExportProgress("Memuat logo & gambar absensi...");
        try {
            let logoDataUrl = '';
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 5000);
                const logoToUse = config?.logoUrl || '/icon-192.png';
                const logoRes = await fetch(logoToUse, { signal: controller.signal });
                clearTimeout(timeoutId);
                
                const logoBlob = await logoRes.blob();
                logoDataUrl = await new Promise<string>((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result as string);
                    reader.onerror = () => resolve('');
                    reader.readAsDataURL(logoBlob);
                });
            } catch (_) { }

            const imageCache: Record<string, string> = {};
            const uniquePhotoUrls = new Set<string>();
            processedData.forEach(r => {
                if (r.checkInPhoto) uniquePhotoUrls.add(r.checkInPhoto);
                if (r.breakStartPhoto) uniquePhotoUrls.add(r.breakStartPhoto);
                if (r.breakEndPhoto) uniquePhotoUrls.add(r.breakEndPhoto);
                if (r.checkOutPhoto) uniquePhotoUrls.add(r.checkOutPhoto);
                if ((r as any).lateReasonPhoto) uniquePhotoUrls.add((r as any).lateReasonPhoto);
            });
            (allOvertimes || []).forEach(ot => {
                if (ot.initialProofUrl) uniquePhotoUrls.add(ot.initialProofUrl);
                if (ot.finalProofUrl) uniquePhotoUrls.add(ot.finalProofUrl);
            });

const compressBlobToThumbnailBase64 = (blob: Blob, maxW = 160, maxH = 140, quality = 0.75): Promise<string> => {
    return new Promise((resolve) => {
        const img = new Image();
        const url = URL.createObjectURL(blob);
        img.onload = () => {
            URL.revokeObjectURL(url);
            let width = img.width;
            let height = img.height;
            if (width > height) {
                if (width > maxW) {
                    height = Math.round((height * maxW) / width);
                    width = maxW;
                }
            } else {
                if (height > maxH) {
                    width = Math.round((width * maxH) / height);
                    height = maxH;
                }
            }

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, width);
            canvas.height = Math.max(1, height);
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = () => resolve('');
                reader.readAsDataURL(blob);
                return;
            }

            ctx.drawImage(img, 0, 0, width, height);
            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            resolve(dataUrl);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve('');
        };
        img.src = url;
    });
};

            const urlArray = Array.from(uniquePhotoUrls);
            
            // Function to fetch single image as lightweight base64 thumbnail with retries and absolute url fallback
            const fetchSingleImageBase64 = async (rawUrl: string, retries = 2) => {
                if (!rawUrl) return;
                if (rawUrl.startsWith('data:')) {
                    imageCache[rawUrl] = rawUrl;
                    return;
                }

                const resolved = resolveFileUrl(rawUrl);
                if (!resolved) return;

                const fullUrl = resolved.startsWith('http')
                    ? resolved
                    : `${window.location.origin}${resolved.startsWith('/') ? '' : '/'}${resolved}`;

                if (imageCache[rawUrl]) return;

                for (let i = 0; i <= retries; i++) {
                    try {
                        const controller = new AbortController();
                        const timeoutId = setTimeout(() => controller.abort(), 6000);
                        const res = await fetch(fullUrl, { signal: controller.signal });
                        clearTimeout(timeoutId);

                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        const blob = await res.blob();
                        const b64 = await compressBlobToThumbnailBase64(blob, 160, 140, 0.75);
                        if (b64 && b64.startsWith('data:image')) {
                            imageCache[rawUrl] = b64;
                            imageCache[resolved] = b64;
                            imageCache[fullUrl] = b64;
                            return;
                        }
                    } catch (e) {
                        console.warn(`Preload image attempt ${i + 1} failed for ${fullUrl}:`, e);
                        if (i === retries) {
                            imageCache[rawUrl] = fullUrl;
                            imageCache[resolved] = fullUrl;
                        } else {
                            await new Promise(r => setTimeout(r, 400));
                        }
                    }
                }
            };

            // Download in chunks of 8 parallel requests to avoid overwhelming the server
            const chunkSize = 8;
            for (let i = 0; i < urlArray.length; i += chunkSize) {
                const chunk = urlArray.slice(i, i + chunkSize);
                setExportProgress(`Memuat gambar absensi (${Math.min(i + chunkSize, urlArray.length)}/${urlArray.length})...`);
                await Promise.all(chunk.map(url => fetchSingleImageBase64(url)));
            }

            setExportProgress("Menyusun berkas HTML...");
            const html = buildRecapReportHtml({
                docTitle: fileName,
                periodStr,
                namaPt,
                singkatanPt,
                alamatPt,
                logoDataUrl,
                usersList: users || [],
                processedData,
                startDate,
                endDate,
                imageCache,
                isPdf: false
            });

            const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
            const blobUrl = URL.createObjectURL(blob);
            
            const a = document.createElement('a');
            a.style.display = 'none';
            a.href = blobUrl;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            
            setTimeout(() => {
                document.body.removeChild(a);
                URL.revokeObjectURL(blobUrl);
            }, 5000);

            toast({ title: "✅ Rekap HTML Berhasil Diunduh", description: "Seluruh foto absensi & lembur telah dimuat penuh." });
        } catch (e: any) {
            toast({ title: "Gagal Export HTML", description: e.message, variant: "destructive" });
        } finally {
            setIsExporting(false);
            setExportProgress("");
        }
    };

    const fetchLogoBase64 = async (): Promise<string> => {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);
            const logoToUse = config?.logoUrl || '/icon-192.png';
            const logoRes = await fetch(logoToUse, { signal: controller.signal });
            clearTimeout(timeoutId);
            const logoBlob = await logoRes.blob();
            return await new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = () => resolve('');
                reader.readAsDataURL(logoBlob);
            });
        } catch (_) {
            return '';
        }
    };

    const compressBlobToThumbnailBase64 = (blob: Blob, maxW = 160, maxH = 140, quality = 0.75): Promise<string> => {
        return new Promise((resolve) => {
            const img = new Image();
            const url = URL.createObjectURL(blob);
            img.onload = () => {
                URL.revokeObjectURL(url);
                let width = img.width;
                let height = img.height;
                if (width > height) {
                    if (width > maxW) {
                        height = Math.round((height * maxW) / width);
                        width = maxW;
                    }
                } else {
                    if (height > maxH) {
                        width = Math.round((width * maxH) / height);
                        height = maxH;
                    }
                }

                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, width);
                canvas.height = Math.max(1, height);
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result as string);
                    reader.onerror = () => resolve('');
                    reader.readAsDataURL(blob);
                    return;
                }

                ctx.drawImage(img, 0, 0, width, height);
                const dataUrl = canvas.toDataURL('image/jpeg', quality);
                resolve(dataUrl);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve('');
            };
            img.src = url;
        });
    };

    const preloadAttendanceImages = async (
        records: Attendance[],
        onProgress?: (loaded: number, total: number) => void
    ): Promise<Record<string, string>> => {
        const imageCache: Record<string, string> = {};
        const uniquePhotoUrls = new Set<string>();
        records.forEach(r => {
            if (r.checkInPhoto) uniquePhotoUrls.add(r.checkInPhoto);
            if (r.breakStartPhoto) uniquePhotoUrls.add(r.breakStartPhoto);
            if (r.breakEndPhoto) uniquePhotoUrls.add(r.breakEndPhoto);
            if (r.checkOutPhoto) uniquePhotoUrls.add(r.checkOutPhoto);
            if ((r as any).lateReasonPhoto) uniquePhotoUrls.add((r as any).lateReasonPhoto);
        });
        (allOvertimes || []).forEach(ot => {
            if (ot.initialProofUrl) uniquePhotoUrls.add(ot.initialProofUrl);
            if (ot.finalProofUrl) uniquePhotoUrls.add(ot.finalProofUrl);
        });

        const urlArray = Array.from(uniquePhotoUrls);

        const fetchSingleImageBase64 = async (rawUrl: string, retries = 2) => {
            if (!rawUrl) return;
            if (rawUrl.startsWith('data:')) {
                imageCache[rawUrl] = rawUrl;
                return;
            }

            const resolved = resolveFileUrl(rawUrl);
            if (!resolved) return;

            const fullUrl = resolved.startsWith('http')
                ? resolved
                : `${window.location.origin}${resolved.startsWith('/') ? '' : '/'}${resolved}`;

            if (imageCache[rawUrl]) return;

            for (let i = 0; i <= retries; i++) {
                try {
                    const controller = new AbortController();
                    const timeoutId = setTimeout(() => controller.abort(), 6000);
                    const res = await fetch(fullUrl, { signal: controller.signal });
                    clearTimeout(timeoutId);

                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    const blob = await res.blob();
                    const b64 = await compressBlobToThumbnailBase64(blob, 160, 140, 0.75);
                    if (b64 && b64.startsWith('data:image')) {
                        imageCache[rawUrl] = b64;
                        imageCache[resolved] = b64;
                        imageCache[fullUrl] = b64;
                        return;
                    }
                } catch (e) {
                    console.warn(`Preload image attempt ${i + 1} failed for ${fullUrl}:`, e);
                    if (i === retries) {
                        imageCache[rawUrl] = fullUrl;
                        imageCache[resolved] = fullUrl;
                    } else {
                        await new Promise(r => setTimeout(r, 400));
                    }
                }
            }
        };

        const chunkSize = 8;
        for (let i = 0; i < urlArray.length; i += chunkSize) {
            const chunk = urlArray.slice(i, i + chunkSize);
            if (onProgress) {
                onProgress(Math.min(i + chunkSize, urlArray.length), urlArray.length);
            }
            await Promise.all(chunk.map(url => fetchSingleImageBase64(url)));
        }

        return imageCache;
    };

    const handleExportHtmlRekap = async () => {
        let periodStr = '';
        if (reportType === 'daily') {
            periodStr = format(targetDate, "dd MMMM yyyy", { locale: id }).toUpperCase();
        } else if (reportType === 'weekly') {
            periodStr = `${format(startDate, "dd MMM")} - ${format(endDate, "dd MMM yyyy", { locale: id })}`.toUpperCase();
        } else if (reportType === 'custom') {
            periodStr = `${format(startDate, "dd MMM yyyy", { locale: id })} - ${format(endDate, "dd MMM yyyy", { locale: id })}`.toUpperCase();
        } else {
            periodStr = format(targetDate, "MMMM yyyy", { locale: id }).toUpperCase();
        }

        const fileName = `LAPORAN REKAP ABSENSI TENAGA KERJA ${singkatanPt} - ${periodStr}.html`;
        setIsExporting(true);
        setExportProgress("Memuat logo & gambar absensi...");
        try {
            const logoDataUrl = await fetchLogoBase64();
            const imageCache = await preloadAttendanceImages(processedData, (loaded, total) => {
                setExportProgress(`Memuat gambar absensi (${loaded}/${total})...`);
            });

            setExportProgress("Menyusun dokumen HTML...");
            const html = buildRecapReportHtml({
                docTitle: fileName,
                periodStr,
                namaPt,
                singkatanPt,
                alamatPt,
                logoDataUrl,
                usersList: users || [],
                processedData,
                startDate,
                endDate,
                imageCache,
                isPdf: false,
                pageSplitMode
            });

            const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
            const blobUrl = URL.createObjectURL(blob);
            
            const a = document.createElement('a');
            a.style.display = 'none';
            a.href = blobUrl;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            
            setTimeout(() => {
                document.body.removeChild(a);
                URL.revokeObjectURL(blobUrl);
            }, 5000);

            toast({ title: "✅ HTML Rekap Berhasil Diunduh", description: fileName });
        } catch (e: any) {
            toast({ title: "Gagal Export HTML Rekap", description: e.message, variant: "destructive" });
        } finally {
            setIsExporting(false);
            setExportProgress("");
        }
    };

    const handleExportPdf = async () => {
        let periodStr = '';
        if (reportType === 'daily') {
            periodStr = format(targetDate, "dd MMMM yyyy", { locale: id }).toUpperCase();
        } else if (reportType === 'weekly') {
            periodStr = `${format(startDate, "dd MMM")} - ${format(endDate, "dd MMM yyyy", { locale: id })}`.toUpperCase();
        } else if (reportType === 'custom') {
            periodStr = `${format(startDate, "dd MMM yyyy", { locale: id })} - ${format(endDate, "dd MMM yyyy", { locale: id })}`.toUpperCase();
        } else {
            periodStr = format(targetDate, "MMMM yyyy", { locale: id }).toUpperCase();
        }

        const pdfFileName = `LAPORAN REKAP ABSENSI TENAGA KERJA ${singkatanPt} - ${periodStr}.pdf`;
        setIsExporting(true);
        setExportProgress("Memuat logo & gambar absensi untuk PDF...");
        try {
            const html2pdfLib = await loadHtml2Pdf();
            const logoDataUrl = await fetchLogoBase64();
            const imageCache = await preloadAttendanceImages(processedData, (loaded, total) => {
                setExportProgress(`Memuat gambar absensi (${loaded}/${total})...`);
            });

            setExportProgress("Menyusun dokumen PDF...");
            const html = buildRecapReportHtml({
                docTitle: pdfFileName,
                periodStr,
                namaPt,
                singkatanPt,
                alamatPt,
                logoDataUrl,
                usersList: users || [],
                processedData,
                startDate,
                endDate,
                imageCache,
                isPdf: true,
                pageSplitMode
            });

            const pdfBlob = await renderRecapHtmlToPdfBlob({
                html,
                pdfFileName,
                html2pdfLib,
                splitMode: pageSplitMode
            });

            triggerBlobDownload(pdfBlob, pdfFileName);
            toast({ title: "✅ PDF Berhasil Diunduh", description: pdfFileName });
        } catch (e: any) {
            toast({ title: "Gagal Export PDF", description: e.message, variant: "destructive" });
        } finally {
            setIsExporting(false);
            setExportProgress("");
        }
    };

    const handleOpenOvertimePdfModal = (empId?: string, defaultMode?: 'preview' | 'html' | 'download' | 'print') => {
        let defaultStart = format(startDate, 'yyyy-MM-dd');
        let defaultEnd = format(endDate, 'yyyy-MM-dd');
        if (activeTab === 'ringkasan') {
            defaultStart = ringkasanStartDate;
            defaultEnd = ringkasanEndDate;
        }
        setOtPdfStartDate(defaultStart);
        setOtPdfEndDate(defaultEnd);
        setOtPdfEmployeeId(empId || selectedEmployeeId || "all");
        setOtPdfSelectedEmployeeIds(selectedEmployeeIds);
        setIsOvertimePdfModalOpen(true);
    };

    const buildOvertimeRecapReportHtml = ({
        docTitle,
        periodStr,
        namaPt,
        singkatanPt,
        alamatPt,
        logoDataUrl,
        employeeData,
        isSingleEmployee,
        includePhotos,
        imageCache = {},
        onlyWithOvertime = false,
        isPdf = false,
        autoPrint = false,
    }: {
        docTitle: string;
        periodStr: string;
        namaPt: string;
        singkatanPt: string;
        alamatPt: string;
        logoDataUrl: string;
        employeeData: Array<{
            user: any;
            items: any[];
            totalHours: number;
            totalSessions: number;
        }>;
        isSingleEmployee: boolean;
        includePhotos: boolean;
        imageCache?: Record<string, string>;
        onlyWithOvertime?: boolean;
        isPdf?: boolean;
        autoPrint?: boolean;
    }) => {
        const escapeHTML = (value: any): string => {
            if (value === null || value === undefined) return "";
            return String(value)
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&#039;");
        };

        const formattedPrintDate = format(new Date(), "d MMMM yyyy, HH:mm", { locale: id });
        const formattedDateOnly = format(new Date(), "d MMMM yyyy", { locale: id });

        // Hitung Ringkasan Seluruh Karyawan (jika mode Semua Karyawan)
        let grandTotalSessions = 0;
        let grandTotalHours = 0;
        let summaryRows = "";

        if (!isSingleEmployee) {
            employeeData.forEach((empObj, idx) => {
                grandTotalSessions += empObj.totalSessions;
                grandTotalHours += empObj.totalHours;

                summaryRows += `
                    <tr>
                        <td style="text-align: center; font-weight: 700; color: #64748b;">${idx + 1}</td>
                        <td style="font-weight: 800; color: #0f172a; text-transform: uppercase;">${escapeHTML(empObj.user.fullName)}</td>
                        <td style="text-align: center; font-family: monospace; color: #475569;">${escapeHTML(empObj.user.nik || empObj.user.username || "-")}</td>
                        <td style="color: #475569; text-transform: uppercase;">${escapeHTML(empObj.user.position || empObj.user.department || "-")}</td>
                        <td style="text-align: center; font-weight: 700; color: #0284c7;">${empObj.totalSessions} Sesi</td>
                        <td style="text-align: center; font-weight: 900; color: ${empObj.totalHours > 0 ? '#b45309' : '#94a3b8'}; background: ${empObj.totalHours > 0 ? '#fffbeb' : 'transparent'};">
                            ${empObj.totalHours} Jam
                        </td>
                    </tr>
                `;
            });
        }

        // Filter daftar karyawan untuk dicetak rinciannya
        const detailedEmployees = (!isSingleEmployee && onlyWithOvertime)
            ? employeeData.filter(e => e.items.length > 0 || e.totalHours > 0)
            : employeeData;

        let detailedCardsHtml = "";

        if (detailedEmployees.length === 0) {
            detailedCardsHtml = `
                <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 24px; text-align: center; margin-top: 16px;">
                    <p style="font-weight: 800; color: #92400e; font-size: 10pt; margin: 0;">Tidak ada catatan lembur pada periode ini.</p>
                    <p style="font-size: 8pt; color: #b45309; margin: 4px 0 0 0;">Seluruh karyawan aktif tidak memiliki catatan lembur pada rentang tanggal yang dipilih.</p>
                </div>
            `;
        } else {
            detailedEmployees.forEach((empObj, empIdx) => {
                const emp = empObj.user;
                const items = empObj.items;
                const empTotalHours = empObj.totalHours;

                let rowsHtml = "";
                if (items.length === 0) {
                    rowsHtml = `
                        <tr>
                            <td colspan="${includePhotos ? 8 : 7}" style="text-align: center; padding: 18px; color: #94a3b8; font-style: italic;">
                                Tidak ada catatan lembur pada periode ini.
                            </td>
                        </tr>
                    `;
                } else {
                    items.forEach((item) => {
                        const isSpl = item.category.includes("SPL");
                        const catBadgeClass = isSpl ? "badge-spl" : "badge-weekend";
                        const statusBadgeClass = item.status === "SELESAI" ? "badge-status-selesai" : (item.status === "BERLANGSUNG" ? "badge-status-ongoing" : "badge-status-pending");

                        let photosHtml = "";
                        if (includePhotos) {
                            const p1 = item.photo1 ? (imageCache[item.photo1] || resolveFileUrl(item.photo1)) : null;
                            const p2 = item.photo2 ? (imageCache[item.photo2] || resolveFileUrl(item.photo2)) : null;

                            photosHtml = `
                                <td style="text-align: center; vertical-align: middle; padding: 5px 6px;">
                                    <div style="display: flex; align-items: center; justify-content: center; gap: 4px;">
                                        ${p1 ? `<img src="${p1}" class="ot-thumb" alt="Foto Lembur Masuk" />` : ''}
                                        ${p2 ? `<img src="${p2}" class="ot-thumb" alt="Foto Lembur Pulang" />` : ''}
                                        ${!p1 && !p2 ? `<span style="color: #cbd5e1; font-size: 8pt;">-</span>` : ''}
                                    </div>
                                </td>
                            `;
                        }

                        rowsHtml += `
                            <tr>
                                <td style="font-weight: 700; color: #0f172a; white-space: nowrap;">${escapeHTML(item.dateFormatted)}</td>
                                <td>
                                    <span class="${catBadgeClass}">${escapeHTML(item.category)}</span>
                                </td>
                                <td style="text-align: center; font-family: monospace; font-weight: 800; color: #c2410c;">${escapeHTML(item.startTime)}</td>
                                <td style="text-align: center; font-family: monospace; font-weight: 800; color: #c2410c;">${escapeHTML(item.endTime)}</td>
                                <td style="text-align: center; font-weight: 900; color: #78350f;">${escapeHTML(item.durationStr)}</td>
                                <td style="font-style: italic; color: #334155;">${escapeHTML(item.task)}</td>
                                <td style="text-align: center;">
                                    <span class="${statusBadgeClass}">${escapeHTML(item.status)}</span>
                                </td>
                                ${photosHtml}
                            </tr>
                        `;
                    });
                }

                detailedCardsHtml += `
                    <div class="employee-overtime-card">
                        <!-- Header Identitas Karyawan -->
                        <div class="emp-identity-bar">
                            <div class="emp-name-block">
                                <span class="emp-order-no">${empIdx + 1}.</span>
                                <span class="emp-full-name">${escapeHTML((emp.fullName || '').toUpperCase())}</span>
                                <span class="emp-nik">NIK: ${escapeHTML(emp.nik || emp.username || "-")}</span>
                            </div>
                            <div class="emp-dept-block">
                                DEPARTEMEN / JABATAN: <strong>${escapeHTML((emp.position || emp.department || "-").toUpperCase())}</strong>
                            </div>
                        </div>

                        <!-- Card Tabel Lembur Persis Sesuai Tampilan -->
                        <div class="ot-table-wrapper">
                            <div class="ot-card-header">
                                <div class="ot-card-header-left">
                                    <div class="ot-card-title">
                                        <span class="ot-icon">⏱</span>
                                        DAFTAR LEMBUR (AKHIR PEKAN &amp; PENUGASAN LEMBUR)
                                    </div>
                                    <div class="ot-card-desc">
                                        MENCAKUP KEHADIRAN SABTU &amp; MINGGU (OTOMATIS DIHITUNG JAM LEMBUR) SERTA PENUGASAN LEMBUR HARI KERJA
                                    </div>
                                </div>
                                <div class="ot-card-header-right">
                                    <span class="ot-hours-pill">TOTAL ${empTotalHours} JAM LEMBUR</span>
                                </div>
                            </div>

                            <table class="ot-table">
                                <thead>
                                    <tr>
                                        <th style="width: 125px; text-align: left;">TANGGAL</th>
                                        <th style="width: 175px; text-align: left;">KATEGORI LEMBUR</th>
                                        <th style="width: 65px; text-align: center;">MULAI</th>
                                        <th style="width: 65px; text-align: center;">SELESAI</th>
                                        <th style="width: 70px; text-align: center;">DURASI</th>
                                        <th style="text-align: left;">KETERANGAN / TUGAS</th>
                                        <th style="width: 80px; text-align: center;">STATUS</th>
                                        ${includePhotos ? `<th style="width: 95px; text-align: center;">BUKTI FOTO LEMBUR</th>` : ''}
                                    </tr>
                                </thead>
                                <tbody>
                                    ${rowsHtml}
                                </tbody>
                            </table>
                        </div>
                    </div>
                `;
            });
        }

        return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<title>${escapeHTML(docTitle)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 8pt;
    color: #0f172a;
    background: #ffffff;
    padding: 10mm 12mm;
    line-height: 1.35;
  }
  @page {
    size: A4 landscape;
    margin: 8mm 10mm;
  }
  @media screen {
    ${!isPdf ? `
    body {
      background: #e2e8f0;
      padding: 56px 16px 40px 16px;
    }
    .ot-report-paper {
      background: #ffffff;
      max-width: 1140px;
      margin: 0 auto;
      padding: 24px 30px;
      border-radius: 8px;
      box-shadow: 0 4px 20px rgba(15, 23, 42, 0.12);
      border: 1px solid #cbd5e1;
    }
    ` : ''}
  }
  @media print {
    body { padding: 0 !important; background: white !important; }
    .no-print { display: none !important; }
    .ot-report-paper {
      box-shadow: none !important;
      border: none !important;
      padding: 0 !important;
      margin: 0 !important;
      max-width: none !important;
      width: 100% !important;
    }
    .employee-overtime-card { page-break-inside: avoid; break-inside: avoid; }
    .summary-box { page-break-inside: avoid; break-inside: avoid; }
    .signature-section { page-break-inside: avoid; break-inside: avoid; }
  }

  /* KOP SURAT */
  .letterhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
    padding-bottom: 6px;
  }
  .logo-img {
    height: 48px;
    max-width: 140px;
    object-fit: contain;
  }
  .company-info {
    text-align: right;
    flex-grow: 1;
    margin-left: 20px;
  }
  .company-name {
    font-size: 15pt;
    font-weight: 900;
    color: #0f172a;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    margin-bottom: 2px;
  }
  .company-address {
    font-size: 8pt;
    color: #334155;
    line-height: 1.3;
  }
  .company-sub {
    font-size: 7pt;
    font-weight: 700;
    color: #64748b;
    letter-spacing: 0.8px;
    text-transform: uppercase;
    margin-top: 2px;
  }
  .divider-thick {
    border-top: 2.5px solid #0f172a;
    margin: 0;
  }
  .divider-thin {
    border-top: 1px solid #0f172a;
    margin-top: 2px;
    margin-bottom: 12px;
  }

  /* TITLE */
  .title-section {
    text-align: center;
    margin-bottom: 14px;
  }
  .title-main {
    font-size: 12.5pt;
    font-weight: 900;
    color: #0f172a;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    margin-bottom: 3px;
  }
  .title-period {
    font-size: 9pt;
    font-weight: 800;
    color: #b45309;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .title-meta {
    font-size: 7.5pt;
    color: #64748b;
    margin-top: 3px;
  }

  /* SUMMARY TABLE */
  .summary-box {
    margin-bottom: 16px;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    overflow: hidden;
    page-break-inside: avoid;
  }
  .summary-header {
    background: #f8fafc;
    padding: 7px 12px;
    border-bottom: 1px solid #e2e8f0;
    font-size: 8pt;
    font-weight: 800;
    color: #1e293b;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  .summary-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 7.5pt;
  }
  .summary-table th {
    background: #f1f5f9;
    color: #334155;
    font-weight: 800;
    padding: 6px 8px;
    border: 1px solid #cbd5e1;
    text-transform: uppercase;
    font-size: 7.2pt;
  }
  .summary-table td {
    padding: 5px 8px;
    border: 1px solid #e2e8f0;
    color: #1e293b;
  }
  .summary-total-row {
    background: #fef3c7;
    font-weight: 900;
  }
  .summary-total-row td {
    border-top: 2px solid #f59e0b;
    padding: 6px 8px;
  }

  /* EMPLOYEE CARD */
  .employee-overtime-card {
    margin-bottom: 16px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .emp-identity-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    border-bottom: none;
    border-radius: 8px 8px 0 0;
    padding: 7px 14px;
  }
  .emp-name-block {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .emp-order-no {
    font-weight: 900;
    color: #64748b;
    font-size: 9pt;
  }
  .emp-full-name {
    font-size: 10pt;
    font-weight: 900;
    color: #0f172a;
    letter-spacing: 0.3px;
  }
  .emp-nik {
    font-size: 7.5pt;
    font-family: monospace;
    color: #475569;
    background: #e2e8f0;
    padding: 2px 6px;
    border-radius: 4px;
    font-weight: 700;
  }
  .emp-dept-block {
    font-size: 7.5pt;
    color: #475569;
  }

  .ot-table-wrapper {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 0 0 8px 8px;
    overflow: hidden;
  }
  .ot-card-header {
    background: #fffbeb;
    border-bottom: 1.5px solid #fde68a;
    padding: 8px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .ot-card-header-left {
    display: flex;
    flex-direction: column;
  }
  .ot-card-title {
    font-size: 8.5pt;
    font-weight: 900;
    color: #451a03;
    display: flex;
    align-items: center;
    gap: 6px;
    letter-spacing: 0.3px;
    text-transform: uppercase;
  }
  .ot-icon {
    color: #d97706;
    font-size: 10pt;
  }
  .ot-card-desc {
    font-size: 6.8pt;
    color: #92400e;
    margin-top: 1px;
    text-transform: uppercase;
  }
  .ot-hours-pill {
    background: #fef3c7;
    border: 1px solid #fcd34d;
    color: #78350f;
    font-weight: 900;
    font-size: 7.8pt;
    padding: 3px 8px;
    border-radius: 4px;
    white-space: nowrap;
    letter-spacing: 0.3px;
  }

  /* OT TABLE */
  .ot-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 7.5pt;
  }
  .ot-table thead tr {
    background: #fef3c7;
    border-bottom: 1.5px solid #fde68a;
    color: #78350f;
    font-weight: 800;
    text-transform: uppercase;
    font-size: 7pt;
    letter-spacing: 0.4px;
  }
  .ot-table th {
    padding: 6px 8px;
    border-right: 1px solid #fef08a;
  }
  .ot-table th:last-child {
    border-right: none;
  }
  .ot-table tbody tr {
    border-bottom: 1px solid #f1f5f9;
  }
  .ot-table tbody tr:nth-child(even) {
    background-color: #fcfcfc;
  }
  .ot-table td {
    padding: 6px 8px;
    border-right: 1px solid #f8fafc;
    vertical-align: middle;
  }
  .ot-table td:last-child {
    border-right: none;
  }

  /* BADGES */
  .badge-spl {
    background: #ffedd5;
    color: #9a3412;
    border: 1px solid #fed7aa;
    padding: 2px 7px;
    border-radius: 4px;
    font-weight: 800;
    font-size: 6.8pt;
    display: inline-block;
    white-space: nowrap;
    text-transform: uppercase;
  }
  .badge-weekend {
    background: #fef3c7;
    color: #92400e;
    border: 1px solid #fcd34d;
    padding: 2px 7px;
    border-radius: 4px;
    font-weight: 800;
    font-size: 6.8pt;
    display: inline-block;
    white-space: nowrap;
    text-transform: uppercase;
  }
  .badge-status-selesai {
    background: #dcfce7;
    color: #166534;
    border: 1px solid #bbf7d0;
    padding: 2px 7px;
    border-radius: 4px;
    font-weight: 800;
    font-size: 6.8pt;
    display: inline-block;
    white-space: nowrap;
    text-transform: uppercase;
  }
  .badge-status-ongoing {
    background: #dbeafe;
    color: #1e40af;
    border: 1px solid #bfdbfe;
    padding: 2px 7px;
    border-radius: 4px;
    font-weight: 800;
    font-size: 6.8pt;
    display: inline-block;
    white-space: nowrap;
    text-transform: uppercase;
  }
  .badge-status-pending {
    background: #fef9c3;
    color: #854d0e;
    border: 1px solid #fef08a;
    padding: 2px 7px;
    border-radius: 4px;
    font-weight: 800;
    font-size: 6.8pt;
    display: inline-block;
    white-space: nowrap;
    text-transform: uppercase;
  }
  .ot-thumb {
    width: 34px;
    height: 34px;
    border-radius: 4px;
    border: 1px solid #cbd5e1;
    object-fit: cover;
    display: inline-block;
    vertical-align: middle;
  }

  /* SIGNATURES */
  .signature-section {
    margin-top: 24px;
    display: flex;
    justify-content: space-between;
    page-break-inside: avoid;
    break-inside: avoid;
    padding: 0 30px;
  }
  .sig-box {
    text-align: center;
    width: 240px;
  }
  .sig-city {
    font-size: 7.5pt;
    color: #334155;
    margin-bottom: 2px;
  }
  .sig-role {
    font-size: 8pt;
    font-weight: 700;
    color: #0f172a;
    margin-bottom: 45px;
  }
  .sig-name {
    font-size: 8.5pt;
    font-weight: 900;
    color: #0f172a;
    text-decoration: underline;
    letter-spacing: 0.5px;
    text-transform: uppercase;
  }
  .sig-sub {
    font-size: 7.5pt;
    color: #64748b;
    margin-top: 1px;
  }

  /* STICKY ACTION BAR FOR PRINT PREVIEW */
  .preview-bar {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    background: #0f172a;
    color: white;
    padding: 8px 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    z-index: 9999;
    box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
  }
  .preview-btn {
    background: #f59e0b;
    color: #0f172a;
    border: none;
    font-weight: bold;
    padding: 6px 14px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 12px;
  }
  .preview-btn:hover {
    background: #d97706;
  }
</style>
</head>
<body>
  ${!isPdf ? `
  <div class="no-print preview-bar">
    <div style="font-size: 13px; font-weight: 800; display: flex; align-items: center; gap: 8px;">
      <span style="font-size: 15px;">⏱️</span>
      <span>Pratinjau Dokumen Rekap Lembur &mdash; ${escapeHTML(singkatanPt)}</span>
    </div>
    <div style="display: flex; gap: 8px; align-items: center;">
      <button class="preview-btn" style="background: #10b981; color: white;" onclick="downloadThisHtml()" title="Unduh berkas .html mandiri">
        💾 Unduh Berkas HTML
      </button>
      <button class="preview-btn" style="background: #f59e0b; color: #0f172a;" onclick="window.print()" title="Cetak atau simpan ke PDF">
        🖨️ Cetak / Simpan PDF
      </button>
      <button class="preview-btn" style="background: #334155; color: white;" onclick="window.close()" title="Tutup pratinjau">
        ✕ Tutup
      </button>
    </div>
  </div>
  ` : ''}

  <div class="ot-report-paper">
    <div class="letterhead">
      <div class="logo-container">
        ${logoDataUrl ? `<img src="${logoDataUrl}" class="logo-img" alt="Logo" />` : `<div style="font-size: 16pt; font-weight: 900; color: #d97706;">${escapeHTML(singkatanPt)}</div>`}
      </div>
      <div class="company-info">
        <h1 class="company-name">${escapeHTML(namaPt)}</h1>
        <p class="company-address">${escapeHTML(alamatPt || "Jl. Raya Dukuh, Industri Anggadita, Karawang Timur")}</p>
        <p class="company-sub">SISTEM MANAJEMEN KEHADIRAN &amp; TENAGA KERJA DIGITAL</p>
      </div>
    </div>

    <div class="divider-thick"></div>
    <div class="divider-thin"></div>

    <div class="title-section">
      <h2 class="title-main">LAPORAN REKAPITULASI LEMBUR TENAGA KERJA</h2>
      <div class="title-period">PERIODE: ${escapeHTML(periodStr)}</div>
    </div>

    ${!isSingleEmployee ? `
    <div class="summary-box">
      <div class="summary-header">
        Ringkasan Akumulasi Lembur Seluruh Karyawan Aktif (${employeeData.length} Orang)
      </div>
      <table class="summary-table">
        <thead>
          <tr>
            <th style="width: 40px; text-align: center;">NO</th>
            <th style="text-align: left;">NAMA KARYAWAN</th>
            <th style="width: 110px; text-align: center;">NIK</th>
            <th style="width: 170px; text-align: left;">DEPARTEMEN / JABATAN</th>
            <th style="width: 100px; text-align: center;">JUMLAH SESI</th>
            <th style="width: 130px; text-align: center;">TOTAL JAM LEMBUR</th>
          </tr>
        </thead>
        <tbody>
          ${summaryRows}
        </tbody>
        <tfoot>
          <tr class="summary-total-row">
            <td colspan="4" style="text-align: right; font-weight: 800;">GRAND TOTAL LEMBUR:</td>
            <td style="text-align: center; font-weight: 800; color: #0284c7;">${grandTotalSessions} Sesi</td>
            <td style="text-align: center; font-weight: 900; color: #b45309; font-size: 8.5pt;">${grandTotalHours} Jam</td>
          </tr>
        </tfoot>
      </table>
    </div>
    ` : ''}

    ${detailedCardsHtml}
  </div>

  ${!isPdf ? `
  <script>
    function downloadThisHtml() {
      var blob = new Blob([document.documentElement.outerHTML], { type: 'text/html;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = ${JSON.stringify(docTitle + ".html")};
      document.body.appendChild(a);
      a.click();
      setTimeout(function() { document.body.removeChild(a); URL.revokeObjectURL(url); }, 2000);
    }
    ${autoPrint ? `window.onload = function() { setTimeout(function() { window.print(); }, 600); };` : ''}
  </script>
  ` : ''}
</body>
</html>`;
    };

    const handleExecuteOvertimeExport = async (mode: 'download' | 'print' | 'html' | 'preview') => {
        setIsExportingOvertimePdf(true);
        setExportProgress("Menyiapkan data rekap lembur...");
        try {
            const sDate = startOfDay(new Date(otPdfStartDate));
            const eDate = endOfDay(new Date(otPdfEndDate));
            if (sDate > eDate) {
                toast({ title: "Rentang Tanggal Tidak Valid", description: "Tanggal mulai tidak boleh melebihi tanggal akhir.", variant: "destructive" });
                setIsExportingOvertimePdf(false);
                return;
            }

            const sStr = format(sDate, "yyyy-MM-dd");
            const eStr = format(eDate, "yyyy-MM-dd");

            // 1. Ambil data absensi terbaru untuk rentang tanggal yang dipilih
            let sourceAttendance: Attendance[] = [];
            try {
                const res = await fetch(`/api/attendance?startDate=${sStr}&endDate=${eStr}`);
                if (res.ok) {
                    sourceAttendance = await res.json();
                } else {
                    sourceAttendance = (activeTab === 'ringkasan' && ringkasanAttendanceData) ? ringkasanAttendanceData : (allAttendance || []);
                }
            } catch (_) {
                sourceAttendance = (activeTab === 'ringkasan' && ringkasanAttendanceData) ? ringkasanAttendanceData : (allAttendance || []);
            }

            // 2. Filter seluruh karyawan aktif (bukan admin dan bukan resign), urut abjad
            const activeEmployees = (users || [])
                .filter(u => !isAdminUser(u))
                .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'));

            // Target karyawan: single atau semua
            const isSingleEmployee = otPdfEmployeeId !== "all";
            const targetEmployees = isSingleEmployee
                ? activeEmployees.filter(u => String(u.id) === String(otPdfEmployeeId))
                : (otPdfSelectedEmployeeIds.length > 0 ? activeEmployees.filter(u => otPdfSelectedEmployeeIds.includes(String(u.id))) : activeEmployees.filter(u => !isResignedUser(u)));

            if (targetEmployees.length === 0) {
                toast({ title: "Tidak ada karyawan", description: "Tidak ditemukan karyawan aktif untuk kriteria yang dipilih.", variant: "destructive" });
                setIsExportingOvertimePdf(false);
                return;
            }

            const isInDateRange = (dateVal: any) => {
                if (!dateVal) return false;
                const d = new Date(dateVal);
                return d >= sDate && d <= eDate;
            };

            // 3. Susun data lembur per karyawan
            const employeeData = targetEmployees.map(emp => {
                const empAtt = sourceAttendance
                    .filter(a => String(a.userId) === String(emp.id) && isInDateRange(a.date))
                    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

                const empOvertimes = (allOvertimes || []).filter(ot => {
                    if (!ot || ot.status === 'cancelled' || ot.employeeApproval === 'rejected') return false;
                    const targetUid = ot.userId || (ot.attendance?.userId);
                    if (String(targetUid) !== String(emp.id)) return false;
                    const dtStr = ot.date ? ot.date : (ot.startTime ? ot.startTime : null);
                    return isInDateRange(dtStr);
                });

                const otDates = new Set(
                    empOvertimes.map(ot => {
                        return ot.date ? safeFormatDate(ot.date, 'yyyy-MM-dd') : safeFormatDate(ot.startTime, 'yyyy-MM-dd');
                    }).filter(Boolean)
                );

                const weekendRecords = empAtt.filter(a => {
                    const day = new Date(a.date).getDay();
                    const isWeekend = day === 0 || day === 6;
                    if (!isWeekend) return false;
                    const hasClock = !!(a.checkIn || a.checkOut);
                    if (!hasClock) return false;
                    const dStr = safeFormatDate(a.date, 'yyyy-MM-dd');
                    if (dStr && otDates.has(dStr)) return false;
                    return true;
                });

                // Map Weekend Records
                const weekendItems = weekendRecords.map(w => {
                    // Kunci hitungan lembur Sabtu & Minggu: jam 08:00 - 17:00 dikurang 1 jam istirahat = 8 Jam
                    const netWeekendHours = calculateWeekendOvertimeHours(w.checkIn, w.checkOut);

                    const wDate = new Date(w.date);
                    const today = new Date();
                    const isPastDay = new Date(wDate.getFullYear(), wDate.getMonth(), wDate.getDate()).getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
                    const endLabel = w.checkOut ? safeFormatDate(w.checkOut, "HH:mm") : (w.checkIn ? (isPastDay ? "Tidak Absen Pulang" : "Belum Absen Pulang") : "-");

                    return {
                        date: w.date,
                        dateFormatted: safeFormatDate(w.date, "EEEE, d MMM yyyy", { locale: id }),
                        category: "⚡ Weekend (Sabtu/Minggu)",
                        isWeekend: true,
                        startTime: w.checkIn ? safeFormatDate(w.checkIn, "HH:mm") : "-",
                        endTime: endLabel,
                        durationHours: netWeekendHours,
                        durationStr: netWeekendHours > 0 ? `${netWeekendHours} Jam` : "-",
                        task: w.notes || "Absensi kerja akhir pekan",
                        status: "SELESAI",
                        photo1: w.checkInPhoto || null,
                        photo2: w.checkOutPhoto || null,
                    };
                });

                // Map SPL Records
                const splItems = empOvertimes.map(ot => {
                    const otDate = ot.date ? new Date(ot.date) : (ot.startTime ? new Date(ot.startTime) : null);
                    const isWeekendOt = otDate ? (otDate.getDay() === 0 || otDate.getDay() === 6) : false;
                    const otHours = normalizeOvertimeDuration(ot.startTime, ot.endTime, isWeekendOt, ot.breakHours);
                    const otDateStr = ot.date ? safeFormatDate(ot.date, "yyyy-MM-dd") : (ot.startTime ? safeFormatDate(ot.startTime, "yyyy-MM-dd") : "");
                    const matchingAtt = empAtt.find(a => safeFormatDate(a.date, 'yyyy-MM-dd') === otDateStr);

                    const isCompleted = ot.status === 'completed';
                    const isOngoing = ot.status === 'ongoing';
                    const statusLabel = isCompleted ? 'SELESAI' : (isOngoing ? 'BERLANGSUNG' : 'DISETUJUI');

                    const photo1 = ot.initialProofUrl || matchingAtt?.checkInPhoto || null;
                    const photo2 = ot.finalProofUrl || matchingAtt?.checkOutPhoto || null;

                    return {
                        date: ot.date || ot.startTime,
                        dateFormatted: ot.date ? safeFormatDate(ot.date, "EEEE, d MMM yyyy", { locale: id }) : (ot.startTime ? safeFormatDate(ot.startTime, "EEEE, d MMM yyyy", { locale: id }) : "-"),
                        category: "PENUGASAN LEMBUR (SPL)",
                        isWeekend: isWeekendOt,
                        startTime: ot.startTime ? safeFormatDate(ot.startTime, "HH:mm") : "-",
                        endTime: ot.endTime ? safeFormatDate(ot.endTime, "HH:mm") : (isOngoing ? "Berlangsung" : "-"),
                        durationHours: otHours,
                        durationStr: otHours > 0 ? `${otHours} Jam` : (isOngoing ? "Berlangsung" : "-"),
                        task: ot.description || ot.finalDescription || "Pekerjaan lembur",
                        status: statusLabel,
                        photo1,
                        photo2,
                    };
                });

                const allItems = [...weekendItems, ...splItems].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
                const totalHours = allItems.reduce((acc, it) => acc + (it.durationHours || 0), 0);

                return {
                    user: emp,
                    items: allItems,
                    totalHours,
                    totalSessions: allItems.length,
                };
            });

            // 4. Preload Foto & Logo
            setExportProgress("Memuat logo & bukti foto lembur...");
            const logoDataUrl = await fetchLogoBase64();

            let imageCache: Record<string, string> = {};
            if (otPdfIncludePhotos) {
                const loaded = await preloadAttendanceImages(sourceAttendance, (current, total) => {
                    setExportProgress(`Memuat foto bukti lembur (${current}/${total})...`);
                });
                Object.assign(imageCache, loaded);
            }

            const periodStr = `${safeFormatDate(sDate, "d MMMM yyyy", { locale: id })} - ${safeFormatDate(eDate, "d MMMM yyyy", { locale: id })}`.toUpperCase();
            const singleEmpName = isSingleEmployee ? targetEmployees[0].fullName : "";
            const baseFileName = `REKAP_LEMBUR_${singkatanPt}_${sStr}_sd_${eStr}${isSingleEmployee ? `_${(singleEmpName || '').replace(/\s+/g, '_').toUpperCase()}` : '_SEMUA_KARYAWAN'}`;
            const pdfFileName = `${baseFileName}.pdf`;
            const htmlFileName = `${baseFileName}.html`;

            const isPdfOutput = mode === "download";
            setExportProgress(isPdfOutput ? "Menyusun dokumen PDF..." : "Menyusun dokumen HTML...");
            const html = buildOvertimeRecapReportHtml({
                docTitle: baseFileName,
                periodStr,
                namaPt,
                singkatanPt,
                alamatPt,
                logoDataUrl,
                employeeData,
                isSingleEmployee,
                includePhotos: otPdfIncludePhotos,
                imageCache,
                onlyWithOvertime: otPdfOnlyWithOvertime,
                isPdf: isPdfOutput,
                autoPrint: mode === "print",
            });

            if (mode === "preview") {
                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                const blobUrl = URL.createObjectURL(blob);
                window.open(blobUrl, '_blank');
                setIsOvertimePdfModalOpen(false);
                toast({ title: "🌐 Pratinjau HTML Rekap Lembur Dibuka", description: "Dokumen HTML terbuka di tab baru browser Anda." });
            } else if (mode === "html") {
                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                const blobUrl = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.style.display = 'none';
                a.href = blobUrl;
                a.download = htmlFileName;
                document.body.appendChild(a);
                a.click();
                setTimeout(() => {
                    document.body.removeChild(a);
                    URL.revokeObjectURL(blobUrl);
                }, 5000);
                setIsOvertimePdfModalOpen(false);
                toast({ title: "✅ File HTML Rekap Lembur Berhasil Diunduh", description: htmlFileName });
            } else if (mode === "print") {
                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                const blobUrl = URL.createObjectURL(blob);
                window.open(blobUrl, '_blank');
                setIsOvertimePdfModalOpen(false);
                toast({ title: "🖨️ Pratinjau Cetak Siap", description: "Jendela cetak dokumen telah dibuka." });
            } else {
                setExportProgress("Mengonversi dokumen ke format PDF...");
                const html2pdfLib = await loadHtml2Pdf();
                const pdfBlob = await renderRecapHtmlToPdfBlob({
                    html,
                    pdfFileName,
                    html2pdfLib,
                    splitMode: "combine"
                });
                triggerBlobDownload(pdfBlob, pdfFileName);
                setIsOvertimePdfModalOpen(false);
                toast({ title: "✅ Rekap Lembur PDF Berhasil Diunduh", description: pdfFileName });
            }
        } catch (e: any) {
            toast({ title: "Gagal Cetak Rekap Lembur", description: e.message, variant: "destructive" });
        } finally {
            setIsExportingOvertimePdf(false);
            setExportProgress("");
        }
    };

    const handleBulkExport = async () => {
        const periods = buildCustomBulkPeriods(startDate, endDate);

        if (periods.length === 0) {
            toast({
                title: "Info",
                description: "Rentang tanggal tidak valid. Pastikan tanggal mulai tidak melebihi tanggal akhir.",
            });
            return;
        }

        setIsExporting(true);
        setExportProgress("Menyiapkan engine PDF & ZIP...");

        let html2pdfLib: any;
        let JSZip: any;
        try {
            html2pdfLib = await loadHtml2Pdf();
            JSZip = await loadJsZip();
        } catch (err) {
            toast({
                title: "Error",
                description: "Gagal memuat engine pembuat PDF atau ZIP.",
                variant: "destructive"
            });
            setIsExporting(false);
            setExportProgress("");
            return;
        }

        const periodLabels = periods.map(
            p => `${format(p.start, "d")}-${format(p.end, "d")} ${format(p.end, "MMM", { locale: id }).toUpperCase()}`
        ).join(", ");

        toast({
            title: "Export Rekap Harian Massal Dimulai",
            description: `Memproses ${periods.length} periode (${periodLabels}) menjadi PDF...`,
        });

        try {
            const firstStart = periods[0].start;
            const lastEnd = periods[periods.length - 1].end;

            let sourceAttendance: Attendance[] = allAttendance || [];
            if (isBefore(firstStart, startOfDay(startDate)) || isAfter(endOfDay(lastEnd), endOfDay(endDate))) {
                setExportProgress("Mengambil data absensi lengkap untuk seluruh sub-periode...");
                try {
                    const res = await fetch(
                        `/api/attendance?startDate=${format(firstStart, 'yyyy-MM-dd')}&endDate=${format(lastEnd, 'yyyy-MM-dd')}`
                    );
                    if (res.ok) {
                        sourceAttendance = await res.json();
                    }
                } catch (_) {
                    // Gunakan allAttendance yang sudah ada jika gagal fetch tambahan
                }
            }

            const allRangeRecords = sourceAttendance.filter(att => {
                if (!getUserName(att.userId)) return false;
                const name = (getUserName(att.userId) || '').toLowerCase();
                if (!name.includes(searchName.toLowerCase())) return false;
                const d = startOfDay(new Date(att.date));
                const s = startOfDay(firstStart);
                const e = endOfDay(lastEnd);
                return (isAfter(d, s) || isEqual(d, s)) && (isBefore(d, e) || isEqual(d, e));
            });

            setExportProgress("Memuat logo & mengompresi foto absensi...");
            const logoDataUrl = await fetchLogoBase64();
            const imageCache = await preloadAttendanceImages(allRangeRecords, (loaded, total) => {
                setExportProgress(`Memuat gambar absensi (${loaded}/${total})...`);
            });

            const zip = new JSZip();

            for (let i = 0; i < periods.length; i++) {
                const { start: pStart, end: pEnd } = periods[i];
                const periodStr = `${format(pStart, "dd MMM yyyy", { locale: id })} - ${format(pEnd, "dd MMM yyyy", { locale: id })}`.toUpperCase();
                const shortRange = `${format(pStart, "d")} - ${format(pEnd, "d")}`;
                const docTitle = `LAPORAN REKAP ABSENSI TENAGA KERJA ${singkatanPt} - ${periodStr}`;
                const pdfFileName = `${docTitle}.pdf`;
                const htmlFileName = `${docTitle}.html`;

                setExportProgress(`Menyusun PDF (${i + 1}/${periods.length}): ${shortRange} (${periodStr})...`);

                const periodRecords = allRangeRecords
                    .filter(row => {
                        const d = startOfDay(new Date(row.date));
                        const s = startOfDay(pStart);
                        const e = endOfDay(pEnd);
                        return (isAfter(d, s) || isEqual(d, s)) && (isBefore(d, e) || isEqual(d, e));
                    })
                    .sort((a, b) => {
                        const nameA = (getUserName(a.userId) || '').toLowerCase();
                        const nameB = (getUserName(b.userId) || '').toLowerCase();
                        if (nameA < nameB) return -1;
                        if (nameA > nameB) return 1;
                        return new Date(a.date).getTime() - new Date(b.date).getTime();
                    });

                const pdfHtml = buildRecapReportHtml({
                    docTitle,
                    periodStr,
                    namaPt,
                    singkatanPt,
                    alamatPt,
                    logoDataUrl,
                    usersList: users || [],
                    processedData: periodRecords,
                    startDate: pStart,
                    endDate: pEnd,
                    imageCache,
                    isPdf: true,
                    pageSplitMode
                });

                const printableHtml = buildRecapReportHtml({
                    docTitle,
                    periodStr,
                    namaPt,
                    singkatanPt,
                    alamatPt,
                    logoDataUrl,
                    usersList: users || [],
                    processedData: periodRecords,
                    startDate: pStart,
                    endDate: pEnd,
                    imageCache,
                    isPdf: false,
                    pageSplitMode
                });

                try {
                    const pdfBlob = await renderRecapHtmlToPdfBlob({
                        html: pdfHtml,
                        pdfFileName,
                        html2pdfLib,
                        splitMode: pageSplitMode
                    });

                    // Simpan ke dalam bundel ZIP beserta versi HTML siap cetak
                    zip.file(pdfFileName, pdfBlob);
                    zip.file(`HTML_SIAP_CETAK/${htmlFileName}`, printableHtml);
                } catch (e) {
                    console.error("Gagal membuat PDF untuk periode", periodStr, e);
                }

                await new Promise(resolve => setTimeout(resolve, 250));
            }

            setExportProgress("Mengemas seluruh PDF ke dalam 1 file ZIP...");
            const zipContent = await zip.generateAsync({ type: "blob" });
            const startStr = format(firstStart, "yyyyMMdd");
            const endStr = format(lastEnd, "yyyyMMdd");
            const zipFileName = `REKAP_ABSENSI_MASSAL_${startStr}_to_${endStr}.zip`;
            triggerBlobDownload(zipContent, zipFileName);

            toast({
                title: "✅ Export Harian Massal Selesai",
                description: `${periods.length} laporan PDF (${periodLabels}) berhasil dikemas dalam ${zipFileName}.`,
            });
        } catch (err: any) {
            console.error("Gagal melakukan export massal", err);
            toast({
                title: "Error Export Massal",
                description: err?.message || "Terjadi kesalahan saat mengekspor laporan.",
                variant: "destructive"
            });
        } finally {
            setIsExporting(false);
            setExportProgress("");
        }
    };

    return (
        <div className="w-full">
            
            <div className="space-y-6">
            {/* Header Section */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-black text-gray-900 tracking-tight">Rekap Kehadiran Tenaga Kerja</h1>
                    <p className="text-sm text-gray-500">Ekspor laporan rekap kehadiran bulanan secara lengkap untuk penggajian.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Select value={reportType} onValueChange={(val: any) => setReportType(val)}>
                        <SelectTrigger className="w-[140px] bg-white h-10 font-medium">
                            <SelectValue placeholder="Pilih Periode" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="daily">Harian</SelectItem>
                            <SelectItem value="weekly">Mingguan</SelectItem>
                            <SelectItem value="monthly">Bulanan</SelectItem>
                            <SelectItem value="custom">Rentang Khusus</SelectItem>
                        </SelectContent>
                    </Select>
                    
                    {reportType === "custom" ? (
                        <div className="flex items-center gap-2 bg-white p-1 rounded-lg border border-gray-200 h-10">
                            <Input 
                                type="date" 
                                className="h-8 text-xs border-none w-36 focus-visible:ring-0 shadow-none" 
                                value={customStartDate} 
                                onChange={(e) => setCustomStartDate(e.target.value)} 
                                                    />
                            <span className="text-gray-400 font-bold">-</span>
                            <Input 
                                type="date" 
                                className="h-8 text-xs border-none w-36 focus-visible:ring-0 shadow-none" 
                                value={customEndDate} 
                                onChange={(e) => setCustomEndDate(e.target.value)} 
                                                    />
                        </div>
                    ) : (
                        <div className="flex items-center gap-1 bg-white rounded-lg border border-gray-200 p-1 h-10">
                            <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-gray-100" onClick={handlePrev}>
                                <ChevronLeft className="h-4 w-4" />
                            </Button>
                            <div className="text-sm font-bold px-2 min-w-[180px] text-center text-gray-700">
                                {reportType === 'daily' 
                                    ? format(targetDate, "dd MMM yyyy", { locale: id })
                                    : reportType === 'weekly'
                                    ? `${format(startOfWeek(targetDate, { weekStartsOn: 1 }), "dd MMM")} - ${format(endOfWeek(targetDate, { weekStartsOn: 1 }), "dd MMM")}`
                                    : format(targetDate, "MMM yyyy", { locale: id })
                                }
                            </div>
                            <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-gray-100" onClick={handleNext}>
                                <ChevronRight className="h-4 w-4" />
                            </Button>
                        </div>
                    )}
                </div>
            </div>

            {/* TAB SELECTOR */}
            <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-3 pt-2 rounded-t-xl shadow-sm">
                <button
                    onClick={() => setActiveTab('rekap')}
                    className={`flex items-center gap-2 py-3 px-5 font-bold text-sm border-b-2 transition-all ${
                        activeTab === 'rekap'
                            ? 'border-blue-600 text-blue-600 bg-blue-50/60 rounded-t-lg'
                            : 'border-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50'
                    }`}
                >
                    <Calendar className="h-4 w-4" />
                    Laporan Detail Kehadiran & Sesi
                </button>
                <button
                    onClick={() => setActiveTab('ringkasan')}
                    className={`flex items-center gap-2 py-3 px-5 font-bold text-sm border-b-2 transition-all ${
                        activeTab === 'ringkasan'
                            ? 'border-emerald-600 text-emerald-700 bg-emerald-50/70 rounded-t-lg'
                            : 'border-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50'
                    }`}
                >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    Rekap Ringkasan Bulanan (Excel Format)
                </button>
                <button
                    onClick={() => setActiveTab('kerajinan')}
                    className={`flex items-center gap-2 py-3 px-5 font-bold text-sm border-b-2 transition-all cursor-pointer ${
                        activeTab === 'kerajinan'
                            ? 'border-indigo-600 text-indigo-700 bg-indigo-50/70 rounded-t-lg'
                            : 'border-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50'
                    }`}
                >
                    <Award className="h-4 w-4 text-indigo-600" />
                    Analisa Kerajinan Absen (Rentang &amp; Keseluruhan)
                </button>
            </div>

            {/* TAB 1: DETAIL KEHADIRAN */}
            {activeTab === 'rekap' && (
                <div className="space-y-6">
                    <div className="bg-white rounded-xl overflow-hidden mb-6">
                    <div className="flex flex-col md:flex-row items-center justify-between gap-4 border-b border-gray-100 bg-white py-4 px-6">
                        <div className="space-y-1">
                            <div className="text-lg font-bold">Laporan Kehadiran</div>
                            <p className="text-sm text-gray-500">
                                Periode: {format(startDate, "EEEE, d MMMM yyyy", { locale: id })} - {format(endDate, "EEEE, d MMMM yyyy", { locale: id })}
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                            {/* Pilih Karyawan Filter */}
                            <div className="w-full sm:w-[220px]">
                                <Select value={selectedEmployeeId} onValueChange={(v) => { setSelectedEmployeeId(v); setSelectedEmployeeIds([]); }}>
                                    <SelectTrigger className="w-full bg-white h-10 text-xs font-semibold border-gray-200">
                                        <Users className="w-3.5 h-3.5 mr-1 text-primary shrink-0" />
                                        <SelectValue placeholder="Pilih Karyawan" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all" className="font-bold">👥 Semua Karyawan</SelectItem>
                                        {(users || [])
                                            .filter(u => !isAdminUser(u))
                                            .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'))
                                            .map((emp) => (
                                                <SelectItem key={emp.id} value={String(emp.id)}>
                                                    {emp.fullName}{isResignedUser(emp) ? " [RESIGN]" : ""} ({emp.nik || emp.username || "-"})
                                                </SelectItem>
                                            ))
                                        }
                                    </SelectContent>
                                </Select>
                            </div>

                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => {
                                    if (selectedEmployeeIds.length === 0) {
                                        setSelectedEmployeeIds(activeEmployeeList.map(u => String(u.id)));
                                    }
                                    setIsEmployeeModalOpen(true);
                                }}
                                className={`gap-2 font-bold h-10 text-xs shadow-sm cursor-pointer ${
                                    selectedEmployeeIds.length > 0 && selectedEmployeeIds.length < activeEmployeeList.length
                                        ? "bg-blue-50 border-blue-400 text-blue-800 hover:bg-blue-100"
                                        : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                                }`}
                                title="Pilih beberapa karyawan atau semua karyawan kecuali tertentu"
                            >
                                <Users className="h-4 w-4 text-blue-600" />
                                {selectedEmployeeIds.length > 0 && selectedEmployeeIds.length < activeEmployeeList.length
                                    ? `Filter: ${selectedEmployeeIds.length}/${activeEmployeeList.length} Karyawan`
                                    : "Pilih Beberapa / Kecualikan"}
                            </Button>

                            <div className="relative flex-1 md:w-56">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                <Input placeholder="Cari nama..." className="pl-9 h-10 text-xs" value={searchName} onChange={(e) => setSearchName(e.target.value)} />
                            </div>
                            <Select value={pageSplitMode} onValueChange={(val: any) => setPageSplitMode(val)}>
                                <SelectTrigger className="w-[170px] bg-white h-10 font-medium">
                                    <SelectValue placeholder="Tata Letak Halaman" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="split">Pisah Per Karyawan</SelectItem>
                                    <SelectItem value="combine">Gabung Halaman</SelectItem>
                                </SelectContent>
                            </Select>
                            <Button variant="outline" className="gap-2 bg-green-50 text-green-700 border-green-200 hover:bg-green-100 h-10 font-bold" onClick={() => handleOpenManualModal()}>
                                <Plus className="h-4 w-4" /> Input Manual
                            </Button>
                            <Button variant="outline" className="gap-2 bg-cyan-50 text-cyan-800 border-cyan-300 hover:bg-cyan-100 h-10 font-bold shadow-sm cursor-pointer" onClick={() => setIsBulkImportOpen(true)}>
                                <Upload className="h-4 w-4 text-cyan-700" /> Import / Sync Fingerprint
                            </Button>
                            {bulkUndoStatus?.canUndo && (
                                <Button
                                    variant="outline"
                                    className="gap-2 bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100 h-10 font-bold shadow-sm cursor-pointer"
                                    onClick={handleUndoBulkImport}
                                    disabled={isUndoingBulkImport}
                                    title="Kembalikan data absensi ke kondisi sebelum Import Fingerprint terakhir"
                                >
                                    <RotateCcw className="h-4 w-4 text-rose-600" />
                                    {isUndoingBulkImport ? "Mengembalikan..." : "Undo Import Terakhir"}
                                </Button>
                            )}
                            {reportType === "custom" && (
                                <Button 
                                    variant="outline" 
                                    className="gap-2 bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 h-10 font-bold shadow-sm" 
                                    onClick={handleBulkExport}
                                    disabled={isExporting}
                                >
                                    <FileDown className="h-4 w-4" /> {isExporting ? "Mengekspor..." : "Export Harian Massal"}
                                </Button>
                            )}
                            <Button variant="outline" className="gap-2 h-10 font-bold shadow-sm" onClick={handleExport}>
                                <FileDown className="h-4 w-4" /> Export HTML
                            </Button>
                            <Button 
                                variant="outline" 
                                className="gap-2 bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100 h-10 font-bold shadow-sm" 
                                onClick={handleExportHtmlRekap}
                                disabled={isExporting}
                            >
                                <FileDown className="h-4 w-4" /> {isExporting ? "Mengekspor..." : "Export HTML Rekap"}
                            </Button>
                            <Button 
                                variant="outline" 
                                className="gap-2 bg-red-50 text-red-700 border-red-200 hover:bg-red-100 h-10 font-bold shadow-sm" 
                                onClick={handleExportPdf} 
                                disabled={isExporting}
                            >
                                <FileDown className="h-4 w-4" /> {isExporting ? "Mengekspor..." : "Export PDF Rekap"}
                            </Button>
                            <Button 
                                variant="outline" 
                                className="gap-2 bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100 h-10 font-bold shadow-sm cursor-pointer" 
                                onClick={() => handleOpenOvertimePdfModal(undefined, "preview")}
                                disabled={isExportingOvertimePdf}
                            >
                                <Eye className="h-4 w-4 text-amber-600" /> Preview HTML Lembur
                            </Button>
                            <Button 
                                variant="outline" 
                                className="gap-2 bg-amber-500 hover:bg-amber-600 text-white border-amber-600 h-10 font-bold shadow-sm cursor-pointer" 
                                onClick={() => handleOpenOvertimePdfModal()}
                                disabled={isExportingOvertimePdf}
                            >
                                <Clock className="h-4 w-4" /> Rekap Lembur (PDF &amp; HTML)
                            </Button>
                        </div>
                    </div>

                    {/* Banner Akumulasi Lembur & Kehadiran Karyawan Terpilih */}
                    {selectedEmployeeId !== "all" && (() => {
                        const selEmp = (users || []).find(u => String(u.id) === selectedEmployeeId);
                        const selSummary = ringkasanData.find((r: any) => String(r.userId) === selectedEmployeeId);
                        return (
                            <div className="bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 border-b border-amber-200 p-4">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center font-bold shadow-sm">
                                            <Clock className="w-5 h-5" />
                                        </div>
                                        <div>
                                            <h4 className="font-black text-slate-900 text-sm">
                                                {selEmp?.fullName} <span className="text-xs font-mono font-normal text-slate-500">({selEmp?.nik || "-"})</span>
                                            </h4>
                                            <div className="text-xs text-slate-600 flex items-center gap-2 mt-0.5">
                                                <span>Departemen: <strong>{(selEmp as any)?.position || (selEmp as any)?.department || "-"}</strong></span>
                                                <span>•</span>
                                                <span>Periode: <strong>{safeFormatDate(startDate, "d MMM yyyy")} - {safeFormatDate(endDate, "d MMM yyyy")}</strong></span>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <div className="bg-white px-3 py-1.5 rounded-lg border border-amber-200 text-center shadow-2xs">
                                            <div className="text-[10px] font-bold text-slate-500 uppercase">Hadir Hari Kerja</div>
                                            <div className="text-sm font-black text-slate-900">{selSummary?.totalHadirStr || "0 Hari"}</div>
                                        </div>
                                        <div className="bg-white px-3 py-1.5 rounded-lg border border-orange-200 text-center shadow-2xs">
                                            <div className="text-[10px] font-bold text-orange-600 uppercase">Total Lembur</div>
                                            <div className="text-sm font-black text-orange-700">{selSummary?.totalLemburStr || "0 Jam"}</div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}
                    <div className="p-0">
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left whitespace-nowrap">
                                <thead className="bg-gray-50/50 text-gray-500 font-bold uppercase text-[10px] tracking-widest border-b">
                                    <tr>
                                        <th className="px-6 py-4 cursor-pointer hover:bg-gray-100" onClick={() => toggleSort('date')}>TANGGAL <ArrowUpDown className="h-3 w-3 inline ml-1" /></th>
                                        <th className="px-6 py-4 cursor-pointer hover:bg-gray-100" onClick={() => toggleSort('name')}>NAMA TENAGA KERJA <ArrowUpDown className="h-3 w-3 inline ml-1" /></th>
                                        <th className="px-6 py-4 text-center">MASUK</th>
                                        <th className="px-6 py-4 text-center">ISTIRAHAT</th>
                                        <th className="px-6 py-4 text-center">SELESAI</th>
                                        <th className="px-6 py-4 text-center">PULANG</th>
                                        <th className="px-6 py-4">JAM KERJA</th>
                                        <th className="px-6 py-4 text-center">DURASI ISTIRAHAT</th>
                                        <th className="px-6 py-4 text-center">STATUS</th>
                                        <th className="px-6 py-4">AKSI</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {paginatedData.map((row, relativeIndex) => {
                                        const index = startIndex + relativeIndex;
                                        const { netWorkMins: sessionNetMins } = calculateDailyTotal([row]);
                                        const dateStr = safeFormatDate(row.date, "yyyy-MM-dd");
                                        const key = `${dateStr}-${row.userId}`;
                                        const prevRow = index > 0 ? processedData[index - 1] : null;
                                        const isSameDayAndUser = prevRow && safeFormatDate(prevRow.date, "yyyy-MM-dd") === dateStr && prevRow.userId === row.userId;

                                        return (
                                            <Fragment key={row.id}>
                                                <tr className="hover:bg-gray-50/30 transition-colors group">
                                                <td className="px-6 py-4 font-bold text-gray-500 text-[10px]">
                                                    {isSameDayAndUser ? <span className="ml-4 text-gray-300">↳</span> : (
                                                        <div className="flex flex-col gap-1">
                                                            <span>{safeFormatDate(row.date, "EEEE, d MMMM yyyy", { locale: id })}</span>
                                                            {(new Date(row.date).getDay() === 0 || new Date(row.date).getDay() === 6) && (
                                                                <span className="inline-block bg-orange-100 text-orange-800 text-[9px] font-extrabold px-1.5 py-0.5 rounded border border-orange-200 w-fit">
                                                                    ⚡ WEEKEND / LEMBUR
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-6 py-4 font-bold text-gray-900 capitalize">
                                                    {isSameDayAndUser ? "" : (
                                                        <div className="flex flex-col">
                                                            <span className="font-bold text-gray-900">{getUserName(row.userId)}</span>
                                                            {(() => {
                                                                const resolvedShift = getResolvedShiftForRow(row);
                                                                return resolvedShift && resolvedShift.toLowerCase().trim() !== '-' && resolvedShift.toLowerCase().trim() !== 'management' ? (
                                                                    <span className="text-[10px] font-bold text-primary uppercase tracking-tight">{resolvedShift}</span>
                                                                ) : (
                                                                    <span className="text-[10px] italic text-gray-400 font-medium uppercase tracking-tight">Belum Tercatat</span>
                                                                );
                                                            })()}
                                                            <span className="text-[10px] text-gray-400 font-medium">NIK: {users?.find(u => u.id === row.userId)?.nik || users?.find(u => u.id === row.userId)?.username}</span>
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-6 py-4 text-center font-mono font-bold text-emerald-600">
                                                    {row.checkIn ? safeFormatDate(row.checkIn, "HH:mm") : "-"}
                                                </td>
                                                <td className="px-6 py-4 text-center font-mono font-bold text-amber-600">
                                                    {row.breakStart ? safeFormatDate(row.breakStart, "HH:mm") : "-"}
                                                </td>
                                                <td className="px-6 py-4 text-center font-mono font-bold text-blue-600">
                                                    {row.breakEnd ? safeFormatDate(row.breakEnd, "HH:mm") : "-"}
                                                </td>
                                                <td className="px-6 py-4 text-center">
                                                    {row.checkOut ? (
                                                        <div className="flex flex-col items-center gap-0.5">
                                                            <span className={`font-mono font-bold ${row.notes && /lupa absen pulang/i.test(row.notes) ? 'text-gray-500' : 'text-rose-600'}`}>
                                                                {safeFormatDate(row.checkOut, "HH:mm")}
                                                            </span>
                                                            {row.notes && /lupa absen pulang/i.test(row.notes) && (
                                                                <span className="text-[8px] font-bold text-gray-400 bg-gray-100 border border-gray-200 rounded-full px-1.5 py-0.5 leading-tight">
                                                                    Lupa Absen Pulang
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : row.checkIn ? (
                                                        (() => {
                                                            const rowDate = new Date(row.date);
                                                            const today = new Date();
                                                            const isPastDay = new Date(rowDate.getFullYear(), rowDate.getMonth(), rowDate.getDate()).getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
                                                            return isPastDay ? (
                                                                <span className="text-[9px] font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-full px-2 py-0.5 leading-tight whitespace-normal text-center block">
                                                                    Tidak Absen Pulang
                                                                </span>
                                                            ) : (
                                                                <span className="text-[9px] font-bold text-amber-600 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 leading-tight whitespace-normal text-center block">
                                                                    Belum Absen Pulang
                                                                </span>
                                                            );
                                                        })()
                                                    ) : (
                                                        <span className="text-gray-300">-</span>
                                                    )}
                                                </td>
                                                <td className="px-6 py-4">
                                                    {!isSameDayAndUser && (
                                                        <div className="font-black text-gray-800">
                                                            {(dailyTotals.get(key)?.mins ?? 0) > 0 ? (
                                                                <>
                                                                    <span>{formatDuration(dailyTotals.get(key)?.mins ?? 0)}</span>
                                                                    {(new Date(row.date).getDay() === 0 || new Date(row.date).getDay() === 6) && (
                                                                        <span className="text-[9px] block text-orange-600 font-semibold">(Dihitung Lembur)</span>
                                                                    )}
                                                                </>
                                                            ) : "-"}
                                                        </div>
                                                    )}
                                                    <div className="text-[10px] text-gray-400 mt-0.5">
                                                        Sesi: {formatDuration(sessionNetMins)}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4 text-center text-xs font-medium text-gray-500">
                                                    {row.breakStart && row.breakEnd ? formatDurationFull(calculateDurationSeconds(row.breakStart, row.breakEnd)) : "-"}
                                                </td>
                                                <td className="px-6 py-4 text-center">
                                                    <span className={`px-2.5 py-1 rounded text-[10px] font-black uppercase tracking-wider
                                                        ${row.status === 'present' ? 'text-emerald-700' :
                                                            row.status === 'late' ? 'text-amber-700' :
                                                                row.status === 'sick' ? 'text-blue-700' :
                                                                    row.status === 'permission' ? 'text-purple-700' :
                                                                        row.status === 'cuti' ? 'text-teal-700' :
                                                                            'text-gray-600'}`}>
                                                        {row.status === 'present' ? 'Hadir' : row.status === 'late' ? 'Telat' : row.status === 'sick' ? 'Sakit' : row.status === 'permission' ? 'Izin' : row.status === 'cuti' ? 'Cuti' : row.status === 'absent' ? 'Alpha' : row.status}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="flex items-center gap-1">
                                                        <Button variant="ghost" size="icon" className="h-8 w-8 text-gray-400 hover:text-blue-600" onClick={() => handleOpenManualModal(row)}><Edit2 className="h-3.5 w-3.5" /></Button>
                                                        <Button variant="ghost" size="icon" className="h-8 w-8 text-gray-400 hover:text-red-600" onClick={() => setDeleteConfirmId(row.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                                                        {((row as any).checkInPhoto || (row as any).checkOutPhoto || (row as any).lateReasonPhoto) && (
                                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-blue-600" onClick={() => setSelectedPhotoRecord(row)}><Camera className="h-3.5 w-3.5" /></Button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>

                                            {/* Sub-baris Lembur jika ada data lembur yang Disetujui, Berlangsung, atau Selesai */}
                                            {(() => {
                                                const rowDateStr = safeFormatDate(row.date, "yyyy-MM-dd");
                                                const matchedOvertimes = (allOvertimes || []).filter(o => {
                                                    if (!o || o.employeeApproval === "rejected" || o.status === "cancelled") return false;
                                                    if (o.attendanceId === row.id) return true;
                                                    if (o.userId === row.userId) {
                                                        const otDateStr = o.date ? safeFormatDate(o.date, "yyyy-MM-dd") : (o.startTime ? safeFormatDate(o.startTime, "yyyy-MM-dd") : "");
                                                        return otDateStr === rowDateStr;
                                                    }
                                                    return false;
                                                });

                                                if (matchedOvertimes.length === 0) return null;

                                                // Sort descending by id to pick the newest active assignment
                                                matchedOvertimes.sort((a, b) => (b.id || 0) - (a.id || 0));

                                                return matchedOvertimes.map(ot => {
                                                    const isPendingApproval = ot.employeeApproval === "pending" || (!ot.employeeApproval && ot.status === "pending");
                                                    const isOngoing = ot.status === "ongoing";
                                                    const isApprovedNotStarted = ot.employeeApproval === "approved" && ot.status !== "completed" && ot.status !== "ongoing";
                                                    const hasFinished = ot.status === "completed";

                                                    const otStart = ot.startTime ? safeFormatDate(ot.startTime, "HH:mm") : "-";
                                                    const otEnd = hasFinished && ot.endTime ? safeFormatDate(ot.endTime, "HH:mm") : (isOngoing ? "Berlangsung" : "-");

                                                    const otDate = ot.date ? new Date(ot.date) : (ot.startTime ? new Date(ot.startTime) : null);
                                                    const isWeekendOt = otDate ? (otDate.getDay() === 0 || otDate.getDay() === 6) : false;
                                                    const otHours = normalizeOvertimeDuration(ot.startTime, ot.endTime, isWeekendOt, ot.breakHours);
                                                    const otDurationStr = (hasFinished && otHours > 0) ? `${otHours} Jam` : (isOngoing ? "Sedang Lembur" : "-");

                                                    let statusLabel = "MENUNGGU KONFIRMASI";
                                                    let statusClass = "bg-yellow-100 text-yellow-800 border-yellow-200 animate-pulse";

                                                    if (isOngoing) {
                                                        statusLabel = "SEDANG BERLANGSUNG";
                                                        statusClass = "bg-blue-100 text-blue-800 border-blue-200 animate-pulse";
                                                    } else if (isApprovedNotStarted) {
                                                        statusLabel = "DISETUJUI (BELUM MULAI)";
                                                        statusClass = "bg-orange-100 text-orange-800 border-orange-200";
                                                    } else if (ot.isAutoCompleted) {
                                                        statusLabel = "SELESAI OTOMATIS";
                                                        statusClass = "bg-amber-100 text-amber-800 border-amber-300";
                                                    } else if (hasFinished) {
                                                        statusLabel = "SELESAI";
                                                        statusClass = "bg-emerald-100 text-emerald-800 border-emerald-200";
                                                    }

                                                    let noteText = ot.description || ot.finalDescription || "Lembur pekerjaan";
                                                    if (ot.missedReason) {
                                                        noteText += ` (Alasan Melewatkan: "${ot.missedReason}")`;
                                                    }

                                                    return (
                                                        <tr key={`ot-${ot.id}`} className="bg-orange-50/60 border-b border-orange-100 hover:bg-orange-50 transition-colors">
                                                            <td className="px-6 py-3 font-bold text-orange-600 text-xs text-right">↳</td>
                                                            <td className="px-6 py-3">
                                                                <div className="flex items-center gap-2">
                                                                    <span className="bg-orange-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">⚡ LEMBUR</span>
                                                                    <span className="text-xs text-slate-700 font-semibold">{getUserName(row.userId)}</span>
                                                                </div>
                                                            </td>
                                                            <td className="px-6 py-3 text-center font-mono font-bold text-orange-700 text-xs">{otStart}</td>
                                                            <td className="px-6 py-3 text-center text-xs text-slate-300">-</td>
                                                            <td className="px-6 py-3 text-center text-xs text-slate-300">-</td>
                                                            <td className="px-6 py-3 text-center font-mono font-bold text-orange-700 text-xs">{otEnd}</td>
                                                            <td className="px-6 py-3 font-extrabold text-orange-900 text-xs">{otDurationStr}</td>
                                                            <td className="px-6 py-3 text-center text-xs text-slate-300">-</td>
                                                            <td className="px-6 py-3 text-center">
                                                                <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase border ${statusClass}`}>
                                                                    {statusLabel}
                                                                </span>
                                                            </td>
                                                            <td className="px-6 py-3">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="text-xs text-slate-600 italic truncate max-w-[140px]" title={noteText}>
                                                                        {noteText}
                                                                    </span>
                                                                    <div className="flex items-center gap-1 shrink-0">
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            className="h-7 w-7 text-amber-600 hover:text-amber-800 hover:bg-amber-100/60 cursor-pointer"
                                                                            title="Edit Jam & Detail Lembur"
                                                                            onClick={() => handleOpenEditOt(ot)}
                                                                        >
                                                                            <Edit2 className="h-3.5 w-3.5" />
                                                                        </Button>
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            className="h-7 w-7 text-rose-600 hover:text-rose-800 hover:bg-rose-100/60 cursor-pointer"
                                                                            title="Hapus Lembur"
                                                                            onClick={() => {
                                                                                if (window.confirm(`Hapus data lembur ${getUserName(ot.userId)}?`)) {
                                                                                    deleteOvertimeMutation.mutate(ot.id);
                                                                                }
                                                                            }}
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                        </Button>
                                                                    </div>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    );
                                                });
                                            })()}
                                            </Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                        {/* Pagination Controls */}
                        {totalPages > 1 && (
                            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-gray-100 bg-white px-6 py-4">
                                <div className="text-sm text-gray-500 font-medium">
                                    Menampilkan <span className="font-bold text-gray-800">{startIndex + 1}</span> - <span className="font-bold text-gray-800">{Math.min(startIndex + itemsPerPage, processedData.length)}</span> dari <span className="font-bold text-gray-800">{processedData.length}</span> baris
                                </div>
                                <div className="flex items-center gap-2">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-8 px-3 rounded-lg font-bold"
                                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                        disabled={currentPage === 1}
                                    >
                                        <ChevronLeft className="h-4 w-4 mr-1" />
                                        Sebelumnya
                                    </Button>
                                    <div className="text-sm font-bold px-3 text-gray-700 min-w-[120px] text-center">
                                        Halaman {currentPage} dari {totalPages}
                                    </div>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-8 px-3 rounded-lg font-bold"
                                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                        disabled={currentPage === totalPages}
                                    >
                                        Selanjutnya
                                        <ChevronRight className="h-4 w-4 ml-1" />
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
            )}

            {/* TAB 2: REKAP RINGKASAN BULANAN (EXCEL FORMAT) */}
            {activeTab === 'ringkasan' && (
                <div className="space-y-6">
                    {/* Control Card Ringkasan */}
                    <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100 space-y-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div>
                                <h2 className="text-lg font-black text-gray-900 tracking-tight flex items-center gap-2">
                                    <FileSpreadsheet className="h-5 w-5 text-primary" />
                                    Rekap Ringkasan Bulanan EXCEL
                                </h2>
                                <p className="text-xs text-gray-500 mt-1">
                                    Laporan ringkasan absensi kerja reguler (Senin–Jumat) &amp; jam lembur sesuai periode bulanan.
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                                {/* Date Range Picker */}
                                <div className="flex items-center gap-2 bg-gray-50 p-1.5 rounded-lg border border-gray-200">
                                    <span className="text-xs font-bold text-gray-600 px-1">Periode:</span>
                                    <Input
                                        type="date"
                                        className="h-8 text-xs border border-gray-200 bg-white rounded w-36 shadow-none"
                                        value={ringkasanStartDate}
                                        onChange={(e) => setRingkasanStartDate(e.target.value)}
                                    />
                                    <span className="text-gray-400 font-bold">-</span>
                                    <Input
                                        type="date"
                                        className="h-8 text-xs border border-gray-200 bg-white rounded w-36 shadow-none"
                                        value={ringkasanEndDate}
                                        onChange={(e) => setRingkasanEndDate(e.target.value)}
                                    />
                                </div>

                                {/* Pilih Karyawan Dropdown */}
                                <div className="flex items-center gap-2 bg-gray-50 p-1.5 rounded-lg border border-gray-200">
                                    <span className="text-xs font-bold text-gray-600 px-1">Karyawan:</span>
                                    <Select value={selectedEmployeeId} onValueChange={(v) => { setSelectedEmployeeId(v); setSelectedEmployeeIds([]); }}>
                                        <SelectTrigger className="w-[210px] h-8 text-xs bg-white border-gray-200">
                                            <SelectValue placeholder="Pilih Karyawan" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Semua Karyawan</SelectItem>
                                            {(users || [])
                                                .filter(u => !isAdminUser(u))
                                                .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'))
                                                .map((emp) => (
                                                    <SelectItem key={emp.id} value={String(emp.id)}>
                                                        {emp.fullName}{isResignedUser(emp) ? " [RESIGN]" : ""} ({emp.nik || emp.username || "-"})
                                                    </SelectItem>
                                                ))
                                            }
                                        </SelectContent>
                                    </Select>
                                </div>

                                {/* Tombol Pilih Beberapa / Kecualikan Karyawan */}
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => {
                                        if (selectedEmployeeIds.length === 0) {
                                            setSelectedEmployeeIds(activeEmployeeList.map(u => String(u.id)));
                                        }
                                        setIsEmployeeModalOpen(true);
                                    }}
                                    className={`gap-2 font-bold h-10 shadow-sm cursor-pointer ${
                                        selectedEmployeeIds.length > 0 && selectedEmployeeIds.length < activeEmployeeList.length
                                            ? "bg-blue-50 border-blue-400 text-blue-800 hover:bg-blue-100"
                                            : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
                                    }`}
                                    title="Pilih beberapa karyawan atau semua karyawan kecuali tertentu"
                                >
                                    <Users className="h-4 w-4 text-blue-600" />
                                    {selectedEmployeeIds.length > 0 && selectedEmployeeIds.length < activeEmployeeList.length
                                        ? `Filter: ${selectedEmployeeIds.length} dari ${activeEmployeeList.length} Karyawan (${activeEmployeeList.length - selectedEmployeeIds.length} Dikecualikan)`
                                        : "Pilih Beberapa / Kecualikan"}
                                </Button>

                                {/* Export HTML Rekap Button (Download) */}
                                <Button
                                    onClick={() => handleExportHtmlRingkasan('download')}
                                    disabled={isExportingHtmlRingkasan || isExportingPdfRingkasan || isExportingExcel}
                                    variant="outline"
                                    className="gap-2 bg-white hover:bg-indigo-50 border-indigo-300 text-indigo-700 font-bold h-10 shadow-sm cursor-pointer"
                                    title="Unduh berkas .html mandiri yang bisa diedit di browser kapan saja"
                                >
                                    <Download className="h-4 w-4 text-indigo-600" />
                                    {isExportingHtmlRingkasan ? "Mengekspor HTML..." : "Export HTML Rekap"}
                                </Button>

                                {/* Preview HTML Button */}
                                <Button
                                    onClick={() => handleExportHtmlRingkasan('preview')}
                                    disabled={isExportingHtmlRingkasan || isExportingPdfRingkasan || isExportingExcel}
                                    variant="outline"
                                    className="gap-2 bg-white hover:bg-sky-50 border-sky-300 text-sky-700 font-bold h-10 shadow-sm cursor-pointer"
                                    title="Buka pratinjau HTML di tab baru dengan tombol edit langsung"
                                >
                                    <Eye className="h-4 w-4 text-sky-600" />
                                    Preview HTML
                                </Button>

                                {/* Export PDF Button */}
                                <Button
                                    onClick={handleExportPdfRingkasan}
                                    disabled={isExportingPdfRingkasan || isExportingExcel}
                                    className="gap-2 bg-rose-600 hover:bg-rose-700 text-white font-bold h-10 shadow-sm"
                                >
                                    <FileDown className="h-4 w-4" />
                                    {isExportingPdfRingkasan ? "Mengekspor PDF..." : "Export PDF Rekap"}
                                </Button>

                                {/* Export Excel Button */}
                                <Button
                                    onClick={handleExportExcel}
                                    disabled={isExportingExcel || isExportingPdfRingkasan}
                                    className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-10 shadow-sm"
                                >
                                    <FileSpreadsheet className="h-4 w-4" />
                                    {isExportingExcel ? "Mengekspor Excel..." : "Export ke Excel (.xlsx)"}
                                </Button>

                                {/* Rekap Lengkap beserta Bukti Absensi & Lembur (PDF) */}
                                <Button
                                    onClick={() => handleExportCompleteRecap('pdf')}
                                    disabled={isExportingCompletePdf}
                                    className="gap-2 bg-purple-600 hover:bg-purple-700 text-white font-bold h-10 shadow-sm cursor-pointer"
                                    title="Cetak rekap lengkap harian beserta foto bukti absen masuk, pulang, istirahat, telat, dan bukti lembur"
                                >
                                    <Camera className="h-4 w-4" />
                                    {isExportingCompletePdf ? (exportProgress || "Memproses...") : "Rekap Lengkap & Bukti (PDF)"}
                                </Button>

                                {/* Rekap Lengkap beserta Bukti Absensi & Lembur (HTML) */}
                                <Button
                                    onClick={() => handleExportCompleteRecap('html')}
                                    disabled={isExportingCompletePdf}
                                    variant="outline"
                                    className="gap-2 bg-white hover:bg-purple-50 border-purple-300 text-purple-700 font-bold h-10 shadow-sm cursor-pointer"
                                    title="Unduh rekap lengkap beserta foto bukti dalam format HTML"
                                >
                                    <FileCode className="h-4 w-4 text-purple-600" />
                                    Rekap Lengkap & Bukti (HTML)
                                </Button>

                                {/* Export Overtime PDF Button */}
                                <Button
                                    onClick={() => handleOpenOvertimePdfModal()}
                                    disabled={isExportingOvertimePdf}
                                    className="gap-2 bg-amber-600 hover:bg-amber-700 text-white font-bold h-10 shadow-sm cursor-pointer"
                                >
                                    <Clock className="h-4 w-4" />
                                    Cetak Rekap Lembur (PDF)
                                </Button>

                                {/* Import / Sync Fingerprint Massal */}
                                <Button
                                    variant="outline"
                                    onClick={() => setIsBulkImportOpen(true)}
                                    className="gap-2 bg-cyan-50 hover:bg-cyan-100 border-cyan-300 text-cyan-800 font-bold h-10 shadow-sm cursor-pointer"
                                    title="Update massal data absensi dari teks / file Rekap Fingerprint"
                                >
                                    <Upload className="h-4 w-4 text-cyan-700" />
                                    Import / Sync Fingerprint
                                </Button>
                                {bulkUndoStatus?.canUndo && (
                                    <Button
                                        variant="outline"
                                        onClick={handleUndoBulkImport}
                                        disabled={isUndoingBulkImport}
                                        className="gap-2 bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-700 font-bold h-10 shadow-sm cursor-pointer"
                                        title="Kembalikan data absensi ke kondisi sebelum Import Fingerprint terakhir"
                                    >
                                        <RotateCcw className="h-4 w-4 text-rose-600" />
                                        {isUndoingBulkImport ? "Mengembalikan..." : "Undo Import Terakhir"}
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* KONDISI 1: JIKA SEMUA KARYAWAN DIPILIH */}
                    {selectedEmployeeId === "all" ? (
                        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                            {/* Header Banner Judul Rekap */}
                            <div className="bg-primary/5 border-b border-primary/20 px-6 py-4 text-center">
                                <h3 className="text-sm font-black uppercase tracking-wider text-primary">
                                    Rekap absensi tanggal {safeFormatDate(ringkasanStartDate, "d MMMM yyyy")} s/d {safeFormatDate(ringkasanEndDate, "d MMMM yyyy")} {namaPt}
                                </h3>
                                <p className="text-[11px] text-slate-500 mt-1">
                                    {isEditingRingkasan
                                        ? "✏️ Mode Edit Tabel Aktif: Anda dapat mengubah Nama, Dept, Hari Masuk, dan Jam Lembur langsung pada tabel sebelum diekspor."
                                        : "Nilai pada tabel ini yang akan langsung dicetak pada saat Anda Export PDF, Excel, maupun HTML Rekap."}
                                </p>
                                <div className="flex items-center justify-center gap-2 mt-2.5">
                                    {Object.keys(ringkasanOverrides).length > 0 && (
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => {
                                                if (window.confirm("Kembalikan semua nilai tabel ke data hitungan asli sistem?")) {
                                                    setRingkasanOverrides({});
                                                    toast({ title: "Reset Berhasil", description: "Nilai tabel dikembalikan ke data absensi asli." });
                                                }
                                            }}
                                            className="h-8 text-xs font-bold gap-1 text-slate-600 hover:text-slate-900 border-slate-300 bg-white cursor-pointer"
                                        >
                                            <RotateCcw className="h-3.5 w-3.5" />
                                            Reset Asli ({Object.keys(ringkasanOverrides).length})
                                        </Button>
                                    )}
                                    <Button
                                        size="sm"
                                        variant={isEditingRingkasan ? "default" : "outline"}
                                        onClick={() => setIsEditingRingkasan(!isEditingRingkasan)}
                                        className={`h-8 text-xs font-bold gap-1.5 shadow-sm cursor-pointer ${
                                            isEditingRingkasan
                                                ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                                : "bg-white hover:bg-slate-50 text-slate-700 border-slate-300"
                                        }`}
                                    >
                                        {isEditingRingkasan ? (
                                            <>
                                                <Check className="h-3.5 w-3.5" />
                                                Selesai Edit Tabel
                                            </>
                                        ) : (
                                            <>
                                                <Edit2 className="h-3.5 w-3.5" />
                                                Edit Nilai Tabel (Hari &amp; Jam)
                                            </>
                                        )}
                                    </Button>
                                </div>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-sm border-collapse text-left">
                                    <thead>
                                        {/* Header Styled with Application Primary Theme */}
                                        <tr className="bg-primary text-primary-foreground font-black text-xs uppercase tracking-wider">
                                            <th className="border-r border-primary-foreground/20 px-4 py-3.5 text-center w-16">
                                                NO
                                            </th>
                                            <th className="border-r border-primary-foreground/20 px-6 py-3.5 text-center">
                                                NAMA
                                            </th>
                                            <th className="border-r border-primary-foreground/20 px-6 py-3.5 text-center">
                                                DEPT
                                            </th>
                                            <th className="border-r border-primary-foreground/20 px-6 py-3.5 text-center w-48">
                                                Total Hadir<br />Hari Kerja
                                            </th>
                                            <th className="px-6 py-3.5 text-center w-48">
                                                Total Lembur<br />(Jam)
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200">
                                        {filteredDisplayRingkasanData.length === 0 ? (
                                            <tr>
                                                <td colSpan={5} className="text-center py-8 text-gray-400 border border-slate-200 italic">
                                                    Belum ada data absensi untuk periode yang dipilih.
                                                </td>
                                            </tr>
                                        ) : (
                                            filteredDisplayRingkasanData.map((row: any, i: number) => (
                                                <tr key={row.userId} className="hover:bg-slate-50 transition-colors">
                                                    <td className="border-r border-slate-200 px-4 py-2.5 text-center font-bold text-slate-700 text-xs">
                                                        {i + 1}
                                                    </td>
                                                    <td className="border-r border-slate-200 px-6 py-2.5 text-center font-bold text-slate-900 text-xs tracking-tight uppercase">
                                                        {isEditingRingkasan ? (
                                                            <Input
                                                                type="text"
                                                                value={row.nama}
                                                                onChange={(e) => {
                                                                    const val = e.target.value.toUpperCase();
                                                                    setRingkasanOverrides(prev => ({
                                                                        ...prev,
                                                                        [row.userId]: { ...prev[row.userId], nama: val }
                                                                    }));
                                                                }}
                                                                className="h-8 text-xs font-bold uppercase text-center border-slate-300"
                                                            />
                                                        ) : (
                                                            <div className="flex items-center justify-center gap-1.5">
                                                                <span>{row.nama}</span>
                                                                {row.isOverridden && (
                                                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 font-bold" title="Nilai telah diedit">EDITED</span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="border-r border-slate-200 px-6 py-2.5 text-center font-semibold text-slate-700 text-xs uppercase">
                                                        {isEditingRingkasan ? (
                                                            <Input
                                                                type="text"
                                                                value={row.dept}
                                                                onChange={(e) => {
                                                                    const val = e.target.value.toUpperCase();
                                                                    setRingkasanOverrides(prev => ({
                                                                        ...prev,
                                                                        [row.userId]: { ...prev[row.userId], dept: val }
                                                                    }));
                                                                }}
                                                                className="h-8 text-xs font-semibold uppercase text-center border-slate-300"
                                                            />
                                                        ) : (
                                                            row.dept
                                                        )}
                                                    </td>
                                                    <td className="border-r border-slate-200 px-6 py-2.5 text-center font-black text-slate-900 text-sm bg-primary/5">
                                                        {isEditingRingkasan ? (
                                                            <div className="flex items-center justify-center gap-1 max-w-[150px] mx-auto">
                                                                <Input
                                                                    type="number"
                                                                    min="0"
                                                                    value={row.totalHadirHariKerja}
                                                                    onChange={(e) => {
                                                                        const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                                                                        setRingkasanOverrides(prev => ({
                                                                            ...prev,
                                                                            [row.userId]: { ...prev[row.userId], totalHadirHariKerja: val }
                                                                        }));
                                                                    }}
                                                                    className="h-8 text-xs font-black text-center border-slate-300 w-24"
                                                                />
                                                                <span className="text-xs font-bold text-slate-600">Hari</span>
                                                            </div>
                                                        ) : (
                                                            row.totalHadirStr
                                                        )}
                                                    </td>
                                                    <td className="px-6 py-2.5 text-center font-black text-amber-700 text-sm bg-amber-50/50">
                                                        {isEditingRingkasan ? (
                                                            <div className="flex items-center justify-center gap-1 max-w-[150px] mx-auto">
                                                                <Input
                                                                    type="number"
                                                                    min="0"
                                                                    step="1"
                                                                    value={row.totalLemburHours}
                                                                    onChange={(e) => {
                                                                        const val = Math.max(0, parseFloat(e.target.value) || 0);
                                                                        setRingkasanOverrides(prev => ({
                                                                            ...prev,
                                                                            [row.userId]: { ...prev[row.userId], totalLemburHours: val }
                                                                        }));
                                                                    }}
                                                                    className="h-8 text-xs font-black text-center border-slate-300 w-24 text-amber-800"
                                                                />
                                                                <span className="text-xs font-bold text-amber-800">Jam</span>
                                                            </div>
                                                        ) : (
                                                            row.totalLemburStr
                                                        )}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ) : (
                        /* KONDISI 2: JIKA 1 KARYAWAN SPESIFIK DIPILIH */
                        (() => {
                            const selectedEmp = (users || []).find(u => String(u.id) === selectedEmployeeId);
                            const summaryItem = displayRingkasanData.find((r: any) => String(r.userId) === selectedEmployeeId) || {
                                nama: (selectedEmp?.fullName || '').toUpperCase(),
                                dept: ((selectedEmp as any)?.position || (selectedEmp as any)?.department || '-').toUpperCase(),
                                totalHadirHariKerja: 0,
                                totalHadirStr: "0 Hari",
                                totalLemburHours: 0,
                                totalLemburStr: "0 Jam",
                            };

                            const rs = new Date(ringkasanStartDate);
                            rs.setHours(0, 0, 0, 0);
                            const re = new Date(ringkasanEndDate);
                            re.setHours(23, 59, 59, 999);

                            const isInDateRange = (dateVal: any) => {
                                if (!dateVal) return false;
                                const d = new Date(dateVal);
                                return d >= rs && d <= re;
                            };

                            // Riwayat absensi karyawan terpilih
                            const currentAttSource = ringkasanAttendanceData || allAttendance || [];
                            const empAtt = currentAttSource
                                .filter(a => String(a.userId) === selectedEmployeeId && isInDateRange(a.date))
                                .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

                            // Tabel 1: Absensi Biasa (Senin - Jumat)
                            const regularRecords = empAtt.filter(a => {
                                const day = new Date(a.date).getDay();
                                return day >= 1 && day <= 5;
                            });

                            // Tabel 2: Riwayat Lembur
                            // B. Overtime assignments (SPL) dalam rentang tanggal
                            const empOvertimes = (allOvertimes || []).filter(ot => {
                                if (!ot || ot.employeeApproval === 'rejected' || ot.status === 'cancelled') return false;
                                const targetUid = ot.userId || (ot.attendance?.userId);
                                if (String(targetUid) !== selectedEmployeeId) return false;
                                const dtStr = ot.date ? ot.date : (ot.startTime ? ot.startTime : null);
                                return isInDateRange(dtStr);
                            });

                            const otDates = new Set(
                                empOvertimes.map(ot => {
                                    return ot.date ? safeFormatDate(ot.date, 'yyyy-MM-dd') : safeFormatDate(ot.startTime, 'yyyy-MM-dd');
                                }).filter(Boolean)
                            );

                            // A. Weekend attendance: hanya yang ada jam masuk/pulang nyata,
                            // dan abaikan jika tanggal tersebut sudah tercatat di penugasan SPL agar tidak dobel baris
                            const weekendRecords = empAtt.filter(a => {
                                const day = new Date(a.date).getDay();
                                const isWeekend = day === 0 || day === 6;
                                if (!isWeekend) return false;
                                const hasClock = !!(a.checkIn || a.checkOut);
                                if (!hasClock) return false;
                                const dStr = safeFormatDate(a.date, 'yyyy-MM-dd');
                                if (dStr && otDates.has(dStr)) return false;
                                return true;
                            });

                            return (
                                <div className="space-y-6">
                                    {/* 1. KARTU INFORMASI KARYAWAN SESUAI PERMINTAAN */}
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                        <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center justify-between">
                                            <div>
                                                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Nama Karyawan</p>
                                                <p className="text-lg font-black text-gray-900 mt-1 uppercase">{selectedEmp?.fullName || "-"}</p>
                                                <p className="text-[11px] font-semibold text-primary font-mono mt-0.5">
                                                    NIK: {selectedEmp?.nik || selectedEmp?.username || "-"} | Divisi: {summaryItem.dept}
                                                </p>
                                            </div>
                                            <div className="h-11 w-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-bold">
                                                <Users className="h-5 w-5" />
                                            </div>
                                        </div>

                                        <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center justify-between">
                                            <div>
                                                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Hari Kerja (Senin–Jumat)</p>
                                                <p className="text-2xl font-black text-gray-900 mt-1">
                                                    {summaryItem.totalHadirStr}
                                                </p>
                                                <p className="text-[11px] text-gray-400 mt-0.5">Senin s/d Jumat Sesuai Shift</p>
                                            </div>
                                            <div className="h-11 w-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                                                <Calendar className="h-5 w-5" />
                                            </div>
                                        </div>

                                        <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center justify-between">
                                            <div>
                                                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total Jam Lembur</p>
                                                <p className="text-2xl font-black text-amber-600 mt-1">
                                                    {summaryItem.totalLemburStr}
                                                </p>
                                                <p className="text-[11px] text-gray-400 mt-0.5">Sabtu, Minggu &amp; Penugasan Lembur</p>
                                            </div>
                                            <div className="h-11 w-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                                                <Clock className="h-5 w-5" />
                                            </div>
                                        </div>
                                    </div>

                                    {/* 2. TABEL REKAP RINGKASAN SATU KARYAWAN (WARNA TEMA APLIKASI) */}
                                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                                        <table className="w-full text-sm border-collapse text-left">
                                            <thead>
                                                <tr className="bg-primary text-primary-foreground font-black text-xs uppercase tracking-wider">
                                                    <th className="border-r border-primary-foreground/20 px-6 py-3 text-center">NAMA</th>
                                                    <th className="border-r border-primary-foreground/20 px-6 py-3 text-center">DEPT</th>
                                                    <th className="border-r border-primary-foreground/20 px-6 py-3 text-center w-52">
                                                        Total Hadir Hari Kerja
                                                    </th>
                                                    <th className="px-6 py-3 text-center w-52">
                                                        Total Lembur (Jam)
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                <tr className="font-bold text-slate-900 bg-white">
                                                    <td className="border-r border-slate-200 px-6 py-3.5 text-center uppercase tracking-tight">
                                                        {summaryItem.nama}
                                                    </td>
                                                    <td className="border-r border-slate-200 px-6 py-3.5 text-center uppercase text-slate-700">
                                                        {summaryItem.dept}
                                                    </td>
                                                    <td className="border-r border-slate-200 px-6 py-3.5 text-center font-black text-base text-primary bg-primary/5">
                                                        {summaryItem.totalHadirStr}
                                                    </td>
                                                    <td className="px-6 py-3.5 text-center font-black text-base text-amber-700 bg-amber-50/50">
                                                        {summaryItem.totalLemburStr}
                                                    </td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* 3. TABEL A: RINCIAN ABSENSI BIASA (SENIN - JUMAT) */}
                                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden space-y-0">
                                        <div className="bg-slate-50 border-b border-slate-200 px-6 py-3.5 flex items-center justify-between">
                                            <div>
                                                <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
                                                    <Calendar className="h-4 w-4 text-primary" />
                                                    Daftar Absen Biasa (Hari Kerja Reguler Senin s/d Jumat)
                                                </h3>
                                                <p className="text-[11px] text-gray-500 mt-0.5">
                                                    Total {regularRecords.length} sesi absensi hari kerja reguler tercatat
                                                </p>
                                            </div>
                                            <span className="text-xs font-black px-2.5 py-1 rounded bg-primary/10 text-primary">
                                                {summaryItem.totalHadirHariKerja} Hari Masuk
                                            </span>
                                        </div>

                                        <div className="overflow-x-auto">
                                            <table className="w-full text-xs text-left whitespace-nowrap">
                                                <thead className="bg-primary/5 text-slate-700 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                                                    <tr>
                                                        <th className="px-4 py-3">TANGGAL</th>
                                                        <th className="px-4 py-3">SHIFT</th>
                                                        <th className="px-4 py-3 text-center">MASUK</th>
                                                        <th className="px-4 py-3 text-center">ISTIRAHAT</th>
                                                        <th className="px-4 py-3 text-center">SELESAI</th>
                                                        <th className="px-4 py-3 text-center">PULANG</th>
                                                        <th className="px-4 py-3 text-center">JAM KERJA</th>
                                                        <th className="px-4 py-3 text-center">STATUS</th>
                                                        <th className="px-4 py-3 text-center">BUKTI FOTO ABSEN &amp; TELAT</th>
                                                        <th className="px-4 py-3 text-center">AKSI</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {regularRecords.length === 0 ? (
                                                        <tr>
                                                            <td colSpan={10} className="text-center py-6 text-gray-400 italic">
                                                                Tidak ada catatan absensi biasa pada periode ini.
                                                            </td>
                                                        </tr>
                                                    ) : (
                                                        regularRecords.map((r: any) => {
                                                            const { netWorkMins } = calculateDailyTotal([r]);
                                                            return (
                                                                <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                                                                    <td className="px-4 py-3 font-bold text-slate-800">
                                                                        {safeFormatDate(r.date, "EEEE, d MMM yyyy", { locale: id })}
                                                                    </td>
                                                                    <td className="px-4 py-3 font-semibold text-primary">
                                                                        {(() => {
                                                                            const resolved = getResolvedShiftForRow(r);
                                                                            return resolved && resolved !== '-' ? resolved : "Reguler";
                                                                        })()}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-center font-mono font-bold text-emerald-600">
                                                                        {r.checkIn ? safeFormatDate(r.checkIn, "HH:mm") : "-"}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-center font-mono text-amber-600">
                                                                        {r.breakStart ? safeFormatDate(r.breakStart, "HH:mm") : "-"}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-center font-mono text-blue-600">
                                                                        {r.breakEnd ? safeFormatDate(r.breakEnd, "HH:mm") : "-"}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-center font-mono font-bold text-rose-600">
                                                                        {r.checkOut ? safeFormatDate(r.checkOut, "HH:mm") : (
                                                                            r.checkIn ? (
                                                                                (() => {
                                                                                    const rDate = new Date(r.date);
                                                                                    const today = new Date();
                                                                                    const isPast = new Date(rDate.getFullYear(), rDate.getMonth(), rDate.getDate()).getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
                                                                                    return isPast ? (
                                                                                        <span className="text-[9px] font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-full px-2 py-0.5 whitespace-nowrap">Tidak Absen Pulang</span>
                                                                                    ) : (
                                                                                        <span className="text-[9px] font-bold text-amber-600 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 whitespace-nowrap">Belum Absen Pulang</span>
                                                                                    );
                                                                                })()
                                                                            ) : "-"
                                                                        )}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-center font-bold text-slate-800">
                                                                        {netWorkMins > 0 ? formatDuration(netWorkMins) : "-"}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-center">
                                                                        <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                                                            r.status === 'present' ? 'bg-emerald-100 text-emerald-800' :
                                                                            r.status === 'late' ? 'bg-amber-100 text-amber-800' :
                                                                            r.status === 'sick' ? 'bg-blue-100 text-blue-800' :
                                                                            r.status === 'permission' ? 'bg-purple-100 text-purple-800' :
                                                                            'bg-gray-100 text-gray-700'
                                                                        }`}>
                                                                            {r.status === 'present' ? 'Hadir' : r.status === 'late' ? 'Telat' : r.status}
                                                                        </span>
                                                                    </td>
                                                                    <td className="px-4 py-3 text-center">
                                                                        <div className="flex items-center justify-center gap-1.5">
                                                                            {r.checkInPhoto && (
                                                                                <button onClick={() => setSelectedPhotoRecord(r)} title="Foto Masuk" className="relative group">
                                                                                    <img src={resolveFileUrl(r.checkInPhoto)} className="w-8 h-8 rounded border object-cover hover:scale-110 transition-transform" />
                                                                                    <span className="text-[8px] block font-bold text-gray-400">Masuk</span>
                                                                                </button>
                                                                            )}
                                                                            {r.breakStartPhoto && (
                                                                                <button onClick={() => setSelectedPhotoRecord(r)} title="Foto Istirahat" className="relative group">
                                                                                    <img src={resolveFileUrl(r.breakStartPhoto)} className="w-8 h-8 rounded border object-cover hover:scale-110 transition-transform" />
                                                                                    <span className="text-[8px] block font-bold text-gray-400">Ist</span>
                                                                                </button>
                                                                            )}
                                                                            {r.checkOutPhoto && (
                                                                                <button onClick={() => setSelectedPhotoRecord(r)} title="Foto Pulang" className="relative group">
                                                                                    <img src={resolveFileUrl(r.checkOutPhoto)} className="w-8 h-8 rounded border object-cover hover:scale-110 transition-transform" />
                                                                                    <span className="text-[8px] block font-bold text-gray-400">Pulang</span>
                                                                                </button>
                                                                            )}
                                                                            {r.lateReasonPhoto && (
                                                                                <button onClick={() => setSelectedPhotoRecord(r)} title="Bukti Telat" className="relative group">
                                                                                    <img src={resolveFileUrl(r.lateReasonPhoto)} className="w-8 h-8 rounded border border-rose-300 object-cover hover:scale-110 transition-transform" />
                                                                                    <span className="text-[8px] block font-bold text-rose-600">Telat</span>
                                                                                </button>
                                                                            )}
                                                                            {!r.checkInPhoto && !r.checkOutPhoto && !r.lateReasonPhoto && (
                                                                                <span className="text-gray-300 text-xs">-</span>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td className="px-4 py-3 text-center">
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            className="h-7 w-7 text-blue-600 hover:text-blue-800 hover:bg-blue-50 cursor-pointer"
                                                                            title="Edit Jam Masuk / Istirahat / Pulang & Status"
                                                                            onClick={() => handleOpenManualModal(r)}
                                                                        >
                                                                            <Edit2 className="h-3.5 w-3.5" />
                                                                        </Button>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>

                                    {/* 4. TABEL B: RINCIAN LEMBUR (WEEKEND & HARI KERJA) */}
                                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden space-y-0">
                                        <div className="bg-amber-50/60 border-b border-amber-200 px-6 py-3.5 flex items-center justify-between">
                                            <div>
                                                <h3 className="font-black text-amber-950 text-sm flex items-center gap-2">
                                                    <Clock className="h-4 w-4 text-amber-600" />
                                                    Daftar Lembur (Akhir Pekan &amp; Penugasan Lembur)
                                                </h3>
                                                <p className="text-[11px] text-amber-800/80 mt-0.5">
                                                    Mencakup kehadiran Sabtu &amp; Minggu (otomatis dihitung jam lembur) serta penugasan lembur hari kerja
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() => handleOpenOvertimePdfModal(selectedEmployeeId, "preview")}
                                                    disabled={isExportingOvertimePdf}
                                                    className="h-8 text-xs font-bold gap-1.5 bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100 cursor-pointer shadow-sm"
                                                >
                                                    <Eye className="w-3.5 h-3.5 text-amber-600" />
                                                    Preview HTML Lembur
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() => handleOpenOvertimePdfModal(selectedEmployeeId)}
                                                    disabled={isExportingOvertimePdf}
                                                    className="h-8 text-xs font-bold gap-1.5 bg-amber-600 text-white hover:bg-amber-700 cursor-pointer border-amber-600 shadow-sm"
                                                >
                                                    <Printer className="w-3.5 h-3.5" />
                                                    Cetak Rekap Lembur (PDF)
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() => setLocation(`/admin/overtime-management?userId=${selectedEmployeeId}`)}
                                                    className="h-8 text-xs font-bold gap-1.5 bg-white border-amber-300 text-amber-900 hover:bg-amber-100/60 cursor-pointer"
                                                >
                                                    <Edit2 className="w-3.5 h-3.5 text-amber-600" />
                                                    Kelola &amp; Edit Lembur
                                                </Button>
                                                <span className="text-xs font-black px-2.5 py-1.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                                                    Total {summaryItem.totalLemburHours} Jam Lembur
                                                </span>
                                            </div>
                                        </div>

                                        <div className="overflow-x-auto">
                                            <table className="w-full text-xs text-left whitespace-nowrap">
                                                <thead className="bg-amber-50 text-amber-900 font-bold uppercase tracking-wider text-[10px] border-b border-amber-200">
                                                    <tr>
                                                        <th className="px-4 py-3">TANGGAL</th>
                                                        <th className="px-4 py-3">KATEGORI LEMBUR</th>
                                                        <th className="px-4 py-3 text-center">MULAI</th>
                                                        <th className="px-4 py-3 text-center">SELESAI</th>
                                                        <th className="px-4 py-3 text-center">DURASI</th>
                                                        <th className="px-4 py-3">KETERANGAN / TUGAS</th>
                                                        <th className="px-4 py-3 text-center">STATUS</th>
                                                        <th className="px-4 py-3 text-center">BUKTI FOTO LEMBUR</th>
                                                        <th className="px-4 py-3 text-center">AKSI</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {weekendRecords.length === 0 && empOvertimes.length === 0 ? (
                                                        <tr>
                                                            <td colSpan={9} className="text-center py-6 text-gray-400 italic">
                                                                Tidak ada catatan lembur pada periode ini.
                                                            </td>
                                                        </tr>
                                                    ) : (
                                                        <>
                                                            {/* Baris Lembur dari Kehadiran Weekend (Sabtu/Minggu) */}
                                                            {weekendRecords.map((w: any) => {
                                                                // Kunci hitungan lembur Sabtu & Minggu: jam 08:00 - 17:00 dikurang 1 jam istirahat = 8 Jam
                                                                const netWeekendHours = calculateWeekendOvertimeHours(w.checkIn, w.checkOut);

                                                                return (
                                                                    <tr key={`weekend-${w.id}`} className="bg-amber-50/20 hover:bg-amber-50/40 transition-colors">
                                                                        <td className="px-4 py-3 font-bold text-slate-800">
                                                                            {safeFormatDate(w.date, "EEEE, d MMM yyyy", { locale: id })}
                                                                        </td>
                                                                        <td className="px-4 py-3">
                                                                            <span className="bg-amber-100 text-amber-800 text-[10px] font-extrabold px-2 py-0.5 rounded border border-amber-300">
                                                                                ⚡ Weekend (Sabtu/Minggu)
                                                                            </span>
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center font-mono font-bold text-amber-700">
                                                                            {w.checkIn ? safeFormatDate(w.checkIn, "HH:mm") : "-"}
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center font-mono font-bold text-amber-700">
                                                                            {w.checkOut ? safeFormatDate(w.checkOut, "HH:mm") : (
                                                                                w.checkIn ? (
                                                                                    (() => {
                                                                                        const wDate = new Date(w.date);
                                                                                        const today = new Date();
                                                                                        const isPast = new Date(wDate.getFullYear(), wDate.getMonth(), wDate.getDate()).getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
                                                                                        return isPast ? (
                                                                                            <span className="text-[9px] font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-full px-2 py-0.5 whitespace-nowrap">Tidak Absen Pulang</span>
                                                                                        ) : (
                                                                                            <span className="text-[9px] font-bold text-amber-600 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 whitespace-nowrap">Belum Absen Pulang</span>
                                                                                        );
                                                                                    })()
                                                                                ) : "-"
                                                                            )}
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center font-black text-amber-900">
                                                                            {netWeekendHours > 0 ? `${netWeekendHours} Jam` : "-"}
                                                                        </td>
                                                                        <td className="px-4 py-3 text-slate-600 italic">
                                                                            {w.notes || "Absensi kerja akhir pekan"}
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center">
                                                                            <span className="bg-emerald-100 text-emerald-800 text-[10px] font-extrabold px-2 py-0.5 rounded">
                                                                                Selesai
                                                                            </span>
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center">
                                                                            <div className="flex items-center justify-center gap-1.5">
                                                                                {w.checkInPhoto && (
                                                                                    <button onClick={() => setSelectedPhotoRecord(w)} title="Foto Masuk Weekend">
                                                                                        <img src={resolveFileUrl(w.checkInPhoto)} className="w-8 h-8 rounded border object-cover hover:scale-110 transition-transform" />
                                                                                    </button>
                                                                                )}
                                                                                {w.checkOutPhoto && (
                                                                                    <button onClick={() => setSelectedPhotoRecord(w)} title="Foto Pulang Weekend">
                                                                                        <img src={resolveFileUrl(w.checkOutPhoto)} className="w-8 h-8 rounded border object-cover hover:scale-110 transition-transform" />
                                                                                    </button>
                                                                                )}
                                                                                {!w.checkInPhoto && !w.checkOutPhoto && (
                                                                                    <span className="text-gray-300">-</span>
                                                                                )}
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center">
                                                                            <div className="flex items-center justify-center gap-1.5">
                                                                                <Button
                                                                                    size="sm"
                                                                                    variant="outline"
                                                                                    onClick={() => handleOpenManualModal(w)}
                                                                                    className="h-7 w-7 p-0 rounded-lg text-blue-600 border-blue-200 hover:bg-blue-50 cursor-pointer"
                                                                                    title="Edit Absen Weekend"
                                                                                >
                                                                                    <Edit2 className="w-3.5 h-3.5" />
                                                                                </Button>
                                                                                <Button
                                                                                    size="sm"
                                                                                    variant="outline"
                                                                                    onClick={() => setDeleteConfirmId(w.id)}
                                                                                    className="h-7 w-7 p-0 rounded-lg text-rose-600 border-rose-200 hover:bg-rose-50 cursor-pointer"
                                                                                    title="Hapus Absen Weekend"
                                                                                >
                                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                                </Button>
                                                                            </div>
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            })}

                                                            {/* Baris Lembur dari Penugasan Lembur (Overtime Record) */}
                                                            {empOvertimes.map((ot: any) => {
                                                                const otDate = ot.date ? new Date(ot.date) : (ot.startTime ? new Date(ot.startTime) : null);
                                                                const isWeekendOt = otDate ? (otDate.getDay() === 0 || otDate.getDay() === 6) : false;
                                                                const otHours = normalizeOvertimeDuration(ot.startTime, ot.endTime, isWeekendOt, ot.breakHours);
                                                                const otDateStr = ot.date ? safeFormatDate(ot.date, "yyyy-MM-dd") : (ot.startTime ? safeFormatDate(ot.startTime, "yyyy-MM-dd") : "");
                                                                const matchingAtt = empAtt.find(a => safeFormatDate(a.date, 'yyyy-MM-dd') === otDateStr);
                                                                const photo1 = ot.initialProofUrl || matchingAtt?.checkInPhoto;
                                                                const photo2 = ot.finalProofUrl || matchingAtt?.checkOutPhoto;

                                                                return (
                                                                    <tr key={`ot-${ot.id}`} className="hover:bg-amber-50/30 transition-colors">
                                                                        <td className="px-4 py-3 font-bold text-slate-800">
                                                                            {ot.date ? safeFormatDate(ot.date, "EEEE, d MMM yyyy", { locale: id }) : (ot.startTime ? safeFormatDate(ot.startTime, "EEEE, d MMM yyyy", { locale: id }) : "-")}
                                                                        </td>
                                                                        <td className="px-4 py-3">
                                                                            <span className="bg-orange-100 text-orange-800 text-[10px] font-extrabold px-2 py-0.5 rounded border border-orange-200">
                                                                                Penugasan Lembur (SPL)
                                                                            </span>
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center font-mono font-bold text-orange-700">
                                                                            {ot.startTime ? safeFormatDate(ot.startTime, "HH:mm") : "-"}
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center font-mono font-bold text-orange-700">
                                                                            {ot.endTime ? safeFormatDate(ot.endTime, "HH:mm") : (ot.status === 'ongoing' ? 'Berlangsung' : '-')}
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center font-black text-orange-900">
                                                                            {otHours > 0 ? `${otHours} Jam` : "-"}
                                                                        </td>
                                                                        <td className="px-4 py-3 text-slate-600 italic">
                                                                            {ot.description || ot.finalDescription || "Pekerjaan lembur"}
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center">
                                                                            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded border ${
                                                                                ot.status === 'completed' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' :
                                                                                ot.status === 'ongoing' ? 'bg-blue-100 text-blue-800 border-blue-200 animate-pulse' :
                                                                                'bg-yellow-100 text-yellow-800 border-yellow-200'
                                                                            }`}>
                                                                                {ot.status === 'completed' ? 'Selesai' : ot.status === 'ongoing' ? 'Berlangsung' : 'Disetujui'}
                                                                            </span>
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center">
                                                                            <div className="flex items-center justify-center gap-1.5">
                                                                                {photo1 && (
                                                                                    <a href={resolveFileUrl(photo1)} target="_blank" rel="noopener noreferrer" title="Bukti Awal / Masuk Lembur">
                                                                                        <img src={resolveFileUrl(photo1)} className="w-8 h-8 rounded border object-cover hover:scale-110 transition-transform" />
                                                                                    </a>
                                                                                )}
                                                                                {photo2 && (
                                                                                    <a href={resolveFileUrl(photo2)} target="_blank" rel="noopener noreferrer" title="Bukti Selesai / Pulang Lembur">
                                                                                        <img src={resolveFileUrl(photo2)} className="w-8 h-8 rounded border border-emerald-300 object-cover hover:scale-110 transition-transform" />
                                                                                    </a>
                                                                                )}
                                                                                {!photo1 && !photo2 && (
                                                                                    <span className="text-gray-300">-</span>
                                                                                )}
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-4 py-3 text-center">
                                                                            <div className="flex items-center justify-center gap-1.5">
                                                                                <Button
                                                                                    size="sm"
                                                                                    variant="outline"
                                                                                    onClick={() => handleOpenEditOt(ot)}
                                                                                    className="h-7 w-7 p-0 rounded-lg text-amber-600 border-amber-200 hover:bg-amber-50 cursor-pointer"
                                                                                    title="Edit Jam & Detail Lembur"
                                                                                >
                                                                                    <Edit2 className="w-3.5 h-3.5" />
                                                                                </Button>
                                                                                <Button
                                                                                    size="sm"
                                                                                    variant="outline"
                                                                                    onClick={() => {
                                                                                        if (confirm("Hapus penugasan lembur ini?")) {
                                                                                            deleteOvertimeMutation.mutate(ot.id);
                                                                                        }
                                                                                    }}
                                                                                    className="h-7 w-7 p-0 rounded-lg text-rose-600 border-rose-200 hover:bg-rose-50 cursor-pointer"
                                                                                    title="Hapus Lembur"
                                                                                >
                                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                                </Button>
                                                                            </div>
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </>
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()
                    )}
                </div>
            )}

            {/* TAB 3: ANALISA KERAJINAN ABSEN PER KARYAWAN (RENTANG TERTENTU & KESELURUHAN HARI) */}
            {activeTab === 'kerajinan' && (
                <AttendanceDiligenceTab
                    isActive={activeTab === 'kerajinan'}
                    users={users}
                    allResignations={allResignations}
                    config={config}
                    namaPt={namaPt}
                    isAdminUser={isAdminUser}
                    isResignedUser={isResignedUser}
                    onOpenBulkImport={() => setIsBulkImportOpen(true)}
                    bulkUndoStatus={bulkUndoStatus}
                    onUndoBulkImport={handleUndoBulkImport}
                    isUndoingBulkImport={isUndoingBulkImport}
                />
            )}
        </div>

            <Dialog open={!!selectedPhotoRecord} onOpenChange={(open) => !open && setSelectedPhotoRecord(null)}>
                <DialogContent className="sm:max-w-md bg-white rounded-xl p-6 overflow-y-auto max-h-[90vh]">
                    <DialogHeader>
                        <DialogTitle className="text-xl font-black text-blue-600 uppercase">Bukti Foto Absensi</DialogTitle>
                    </DialogHeader>
                    {selectedPhotoRecord && (
                        <div className="space-y-4 mt-2">
                            {[
                                { photo: 'checkInPhoto', label: 'Check-In Masuk' },
                                { photo: 'breakStartPhoto', label: 'Istirahat' },
                                { photo: 'breakEndPhoto', label: 'Selesai Istirahat' },
                                { photo: 'checkOutPhoto', label: 'Check-Out Pulang' },
                                { photo: 'lateReasonPhoto', label: 'Bukti Keterlambatan' }
                            ].map(({ photo, label }) => {
                                const url = (selectedPhotoRecord as any)[photo];
                                if (!url) return null;
                                return (
                                    <div key={photo} className="space-y-2">
                                        <p className="text-[10px] font-black uppercase text-gray-400">{label}</p>
                                        <div className="aspect-[4/5] bg-gray-100 rounded-xl overflow-hidden border">
                                            <img src={(url.startsWith('data:') || url.startsWith('http') || url.startsWith('/api/') || url.startsWith('/uploads/')) ? url : (url.length > 20 && !url.includes('/') ? `/api/gdrive-img/${url}` : `/uploads/${url}`)} className="w-full h-full object-cover" />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            <Dialog open={isManualModalOpen} onOpenChange={setIsManualModalOpen}>
                <DialogContent className="sm:max-w-lg bg-white rounded-xl p-6 overflow-y-auto max-h-[90vh]">
                    <DialogHeader>
                        <DialogTitle>{editingAttendance ? "Edit Data" : "Input Manual"}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <Select value={manualEntry.userId} onValueChange={(v) => setManualEntry(prev => ({ ...prev, userId: v }))} disabled={!!editingAttendance}>
                            <SelectTrigger className="rounded-xl"><SelectValue placeholder="Pilih tenaga kerja..." /></SelectTrigger>
                            <SelectContent>{users?.filter(u => u.role === 'employee').map(u => (<SelectItem key={u.id} value={String(u.id)}>{u.fullName}</SelectItem>))}</SelectContent>
                        </Select>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-2"><Label>Tanggal</Label><Input type="date" value={manualEntry.date} onChange={(e) => setManualEntry(prev => ({ ...prev, date: e.target.value }))} disabled={!!editingAttendance} /></div>
                            <div className="space-y-2"><Label>Shift</Label>
                                <Select value={manualEntry.shift} onValueChange={(v) => setManualEntry(prev => ({ ...prev, shift: v }))}>
                                    <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="-">Belum Tercatat (Default)</SelectItem>
                                        {allShifts && allShifts.length > 0 ? (
                                            allShifts.map((s) => (
                                                <SelectItem key={s.id} value={s.name}>
                                                    {s.name} ({s.checkInTime} - {s.checkOutTime})
                                                </SelectItem>
                                            ))
                                        ) : (
                                            <>
                                                <SelectItem value="Shift 1">Shift 1 (07:00 - 17:00)</SelectItem>
                                                <SelectItem value="Shift 2 (Middle)">Shift 2 (Middle) (11:00 - 21:00)</SelectItem>
                                                <SelectItem value="Shift 3">Shift 3 (13:00 - 23:00)</SelectItem>
                                                <SelectItem value="Long Shift">Long Shift (07:00 - 23:00)</SelectItem>
                                                <SelectItem value="Kasir Long Shift">Kasir Long Shift (11:00 - 23:00)</SelectItem>
                                            </>
                                        )}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1">
                                <Label className="text-[11px] text-slate-700 font-semibold block">Masuk (24 Jam)</Label>
                                <TimePicker24h
                                    value={manualEntry.checkIn}
                                    onChange={(val) => setManualEntry(prev => ({ ...prev, checkIn: val }))}
                                    placeholder="Masuk (07:00)"
                                />
                            </div>
                            <div className="space-y-1">
                                <Label className="text-[11px] text-slate-700 font-semibold block">Pulang (24 Jam)</Label>
                                <TimePicker24h
                                    value={manualEntry.checkOut}
                                    onChange={(val) => setManualEntry(prev => ({ ...prev, checkOut: val }))}
                                    placeholder="Pulang (17:00)"
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1">
                                <Label className="text-[11px] text-slate-700 font-semibold block">Mulai Istirahat (24 Jam)</Label>
                                <TimePicker24h
                                    value={manualEntry.breakStart}
                                    onChange={(val) => setManualEntry(prev => ({ ...prev, breakStart: val }))}
                                    placeholder="Mulai Istirahat (12:00)"
                                />
                            </div>
                            <div className="space-y-1">
                                <Label className="text-[11px] text-slate-700 font-semibold block">Selesai Istirahat (24 Jam)</Label>
                                <TimePicker24h
                                    value={manualEntry.breakEnd}
                                    onChange={(val) => setManualEntry(prev => ({ ...prev, breakEnd: val }))}
                                    placeholder="Selesai Istirahat (13:00)"
                                />
                            </div>
                        </div>
                        <Select value={manualEntry.status} onValueChange={(v) => setManualEntry(prev => ({ ...prev, status: v }))}>
                            <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="present">Hadir</SelectItem><SelectItem value="late">Telat</SelectItem><SelectItem value="sick">Sakit</SelectItem><SelectItem value="permission">Izin</SelectItem><SelectItem value="cuti">Cuti</SelectItem><SelectItem value="absent">Alpha</SelectItem>
                            </SelectContent>
                        </Select>
                        <Textarea placeholder="Catatan..." value={manualEntry.notes} onChange={(e) => setManualEntry(prev => ({ ...prev, notes: e.target.value }))} />

                        {/* FITUR TAMBAHKAN LEMBUR MANUAL */}
                        <div className="pt-2 border-t space-y-3">
                            <Button
                                type="button"
                                variant="outline"
                                className="w-full border-orange-400 text-orange-700 hover:bg-orange-50 font-bold rounded-xl text-xs gap-1.5 h-10"
                                onClick={() => setShowOvertimeInput(!showOvertimeInput)}
                            >
                                ⚡ {showOvertimeInput ? "Sembunyikan Form Lembur" : "Tambahkan Lembur Manual"}
                            </Button>

                            {showOvertimeInput && (
                                <div className="p-3.5 bg-orange-50/80 border border-orange-200 rounded-xl space-y-3">
                                    <p className="text-xs font-extrabold text-orange-900 uppercase tracking-wide">Input Data Lembur Manual</p>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                            <Label className="text-[11px] text-slate-700 font-semibold block">Mulai Lembur (24 Jam)</Label>
                                            <TimePicker24h
                                                value={manualOvertime.startTime}
                                                onChange={(val) => setManualOvertime(prev => ({ ...prev, startTime: val }))}
                                                placeholder="17:00"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label className="text-[11px] text-slate-700 font-semibold block">Selesai Lembur (24 Jam)</Label>
                                            <TimePicker24h
                                                value={manualOvertime.endTime}
                                                onChange={(val) => setManualOvertime(prev => ({ ...prev, endTime: val }))}
                                                placeholder="20:00"
                                            />
                                        </div>
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[11px] text-slate-700 font-semibold">Deskripsi Pekerjaan Lembur</Label>
                                        <Textarea
                                            value={manualOvertime.description}
                                            onChange={(e) => setManualOvertime(prev => ({ ...prev, description: e.target.value }))}
                                            placeholder="Contoh: Overtime perbaikan instalasi mesin..."
                                            className="bg-white text-xs h-16 rounded-lg"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                    <Button className="w-full bg-primary hover:bg-primary/90 text-white rounded-xl h-11 font-bold" onClick={() => manualMutation.mutate({ ...manualEntry, userId: parseInt(manualEntry.userId) })} disabled={manualMutation.isPending || !manualEntry.userId}>Simpan Data Absen &amp; Lembur</Button>
                </DialogContent>
            </Dialog>

            <Dialog open={deleteConfirmId !== null} onOpenChange={(open) => !open && setDeleteConfirmId(null)}>
                <DialogContent className="sm:max-w-xs bg-white rounded-xl p-6">
                    <DialogHeader><DialogTitle className="text-red-600">Hapus Data?</DialogTitle></DialogHeader>
                    <div className="flex gap-3 pt-4">
                        <Button variant="outline" className="flex-1" onClick={() => setDeleteConfirmId(null)}>Batal</Button>
                        <Button className="flex-1 bg-red-600 text-white" onClick={() => deleteConfirmId && deleteMutation.mutate(deleteConfirmId)}>Hapus</Button>
                    </div>
                </DialogContent>
            </Dialog>

            {isExporting && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[99999] flex flex-col items-center justify-center text-white p-4">
                    <div className="bg-white text-gray-900 rounded-2xl p-6 shadow-2xl max-w-sm w-full text-center space-y-4">
                        <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-600 border-t-transparent mx-auto"></div>
                        <div>
                            <h3 className="font-bold text-lg text-gray-900">Mengekspor Laporan PDF</h3>
                            <p className="text-xs text-gray-500 mt-1">{exportProgress || "Harap tunggu sebentar..."}</p>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Edit Lembur Khusus di Rekap Absen */}
            <Dialog open={!!editOvertimeItem} onOpenChange={(open) => !open && setEditOvertimeItem(null)}>
                <DialogContent className="sm:max-w-md bg-white rounded-2xl p-6">
                    <DialogHeader>
                        <DialogTitle className="text-base font-bold text-gray-900 flex items-center gap-2">
                            <Clock className="w-4 h-4 text-orange-600" />
                            Edit Jam Lembur &amp; Penugasan
                        </DialogTitle>
                        <DialogDescription className="text-xs text-gray-500">
                            Sesuaikan jam lembur, tanggal pelaksanaan, atau uraian pekerjaan lembur karyawan.
                        </DialogDescription>
                    </DialogHeader>

                    {editOvertimeItem && (
                        <div className="space-y-4 py-2">
                            {/* Tanggal Lembur */}
                            <div className="space-y-1.5">
                                <Label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                                    <Calendar className="w-3.5 h-3.5 text-primary" /> Tanggal Lembur
                                </Label>
                                <Input
                                    type="date"
                                    value={editOtDate}
                                    onChange={(e) => setEditOtDate(e.target.value)}
                                    className="h-10 rounded-xl text-xs border-gray-200"
                                />
                            </div>

                            {/* Jam Mulai & Selesai Lembur */}
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-gray-700 flex items-center gap-1">
                                        <Clock className="w-3.5 h-3.5 text-emerald-600" /> Jam Mulai
                                    </Label>
                                    <TimePicker24h
                                        value={editOtStartTime}
                                        onChange={setEditOtStartTime}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-gray-700 flex items-center gap-1">
                                        <Clock className="w-3.5 h-3.5 text-orange-600" /> Jam Selesai
                                    </Label>
                                    <TimePicker24h
                                        value={editOtEndTime}
                                        onChange={setEditOtEndTime}
                                    />
                                </div>
                            </div>

                            {/* Uraian Tugas / Instruksi Lembur */}
                            <div className="space-y-1.5">
                                <Label className="text-xs font-bold text-gray-700">Instruksi / Uraian Tugas</Label>
                                <Textarea
                                    rows={2}
                                    value={editOtDescription}
                                    onChange={(e) => setEditOtDescription(e.target.value)}
                                    placeholder="Contoh: Setting dies, trial project, atau delivery urgent..."
                                    className="rounded-xl text-xs border-gray-200 resize-none"
                                />
                            </div>

                            {/* Status Pelaksanaan & Persetujuan Karyawan */}
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-gray-700">Status Pelaksanaan</Label>
                                    <Select value={editOtStatus} onValueChange={setEditOtStatus}>
                                        <SelectTrigger className="h-9 rounded-xl text-xs border-gray-200">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="completed">Selesai (Completed)</SelectItem>
                                            <SelectItem value="ongoing">Sedang Berlangsung</SelectItem>
                                            <SelectItem value="pending">Menunggu Konfirmasi</SelectItem>
                                            <SelectItem value="cancelled">Dibatalkan</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-gray-700">Respon Karyawan</Label>
                                    <Select value={editOtApproval} onValueChange={setEditOtApproval}>
                                        <SelectTrigger className="h-9 rounded-xl text-xs border-gray-200">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="approved">Disetujui</SelectItem>
                                            <SelectItem value="pending">Belum Merespon</SelectItem>
                                            <SelectItem value="rejected">Izin Tidak Lembur</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-2 border-t">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditOvertimeItem(null)}
                            className="rounded-xl text-xs"
                        >
                            Batal
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            disabled={editOvertimeMutation.isPending}
                            onClick={() => editOvertimeMutation.mutate()}
                            className="rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-white"
                        >
                            {editOvertimeMutation.isPending ? "Menyimpan..." : "Simpan Perubahan Lembur"}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Modal Cetak Rekap Lembur (PDF) */}
            <Dialog open={isOvertimePdfModalOpen} onOpenChange={setIsOvertimePdfModalOpen}>
                <DialogContent className="sm:max-w-lg bg-white rounded-2xl p-6 shadow-2xl">
                    <DialogHeader>
                        <DialogTitle className="text-base font-black text-gray-900 flex items-center gap-2">
                            <Clock className="w-5 h-5 text-amber-600" />
                            Cetak Rekapitulasi Lembur (PDF)
                        </DialogTitle>
                        <DialogDescription className="text-xs text-gray-500">
                            Cetak laporan lembur akhir pekan dan penugasan lembur (SPL) dalam format PDF rapi, dikelompokkan per nama karyawan.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-2 text-xs">
                        {/* Rentang Tanggal */}
                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-amber-600" /> Rentang Tanggal Lembur
                            </Label>
                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <span className="text-[10px] text-gray-500 font-medium">Dari Tanggal:</span>
                                    <Input
                                        type="date"
                                        value={otPdfStartDate}
                                        onChange={(e) => setOtPdfStartDate(e.target.value)}
                                        className="h-9 rounded-lg text-xs border-gray-200 mt-1"
                                    />
                                </div>
                                <div>
                                    <span className="text-[10px] text-gray-500 font-medium">Sampai Tanggal:</span>
                                    <Input
                                        type="date"
                                        value={otPdfEndDate}
                                        onChange={(e) => setOtPdfEndDate(e.target.value)}
                                        className="h-9 rounded-lg text-xs border-gray-200 mt-1"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Target Karyawan */}
                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5 text-amber-600" /> Target Karyawan
                            </Label>
                            <Select value={otPdfEmployeeId} onValueChange={setOtPdfEmployeeId}>
                                <SelectTrigger className="w-full h-9 rounded-lg text-xs bg-white border-gray-200 font-semibold text-gray-800">
                                    <SelectValue placeholder="Pilih Karyawan" />
                                </SelectTrigger>
                                <SelectContent className="max-h-[260px]">
                                    <SelectItem value="all" className="font-bold text-amber-800">
                                        👥 Semua Karyawan Aktif ({activeEmployeeList.length} Orang)
                                    </SelectItem>
                                    {allSelectableEmployees.map((emp) => (
                                        <SelectItem key={emp.id} value={String(emp.id)}>
                                            {emp.fullName}{isResignedUser(emp) ? " [RESIGN]" : ""} ({emp.nik || emp.username || "-"})
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            {otPdfEmployeeId === "all" && (
                                <div className="mt-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                        <span className="text-[11px] font-bold text-slate-700">
                                            Pilih Beberapa / Kecualikan ({otPdfSelectedEmployeeIds.length === 0 ? activeEmployeeList.length : otPdfSelectedEmployeeIds.length}/{activeEmployeeList.length} terpilih):
                                        </span>
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => setOtPdfSelectedEmployeeIds(activeEmployeeList.map(u => String(u.id)))}
                                                className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800 hover:bg-emerald-200 cursor-pointer"
                                            >
                                                ✓ Semua
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setOtPdfSelectedEmployeeIds([])}
                                                className="px-2 py-0.5 text-[10px] font-bold rounded bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer"
                                            >
                                                Reset
                                            </button>
                                        </div>
                                    </div>
                                    <Input
                                        type="text"
                                        placeholder="Cari nama karyawan untuk pilih / kecualikan..."
                                        value={otPdfFilterSearch}
                                        onChange={(e) => setOtPdfFilterSearch(e.target.value)}
                                        className="h-7 text-[11px] bg-white border-slate-200"
                                    />
                                    <div className="max-h-36 overflow-y-auto space-y-1 pr-1 divide-y divide-slate-100 bg-white p-1.5 rounded border border-slate-200">
                                        {allSelectableEmployees
                                            .filter(emp => (emp.fullName || '').toLowerCase().includes(otPdfFilterSearch.toLowerCase()) || (emp.nik || '').toLowerCase().includes(otPdfFilterSearch.toLowerCase()))
                                            .map(emp => {
                                                const idStr = String(emp.id);
                                                const effectiveSelected = otPdfSelectedEmployeeIds.length === 0
                                                    ? !isResignedUser(emp)
                                                    : otPdfSelectedEmployeeIds.includes(idStr);
                                                return (
                                                    <label key={emp.id} className="flex items-center justify-between py-1 px-1.5 hover:bg-amber-50/50 rounded cursor-pointer text-[11px]">
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                type="checkbox"
                                                                checked={effectiveSelected}
                                                                onChange={(e) => {
                                                                    const currentList = otPdfSelectedEmployeeIds.length === 0
                                                                        ? activeEmployeeList.map(u => String(u.id))
                                                                        : otPdfSelectedEmployeeIds;
                                                                    if (e.target.checked) {
                                                                        setOtPdfSelectedEmployeeIds(Array.from(new Set([...currentList, idStr])));
                                                                    } else {
                                                                        const next = currentList.filter(x => x !== idStr);
                                                                        setOtPdfSelectedEmployeeIds(next.length > 0 ? next : [idStr]);
                                                                    }
                                                                }}
                                                                className="rounded border-slate-300 text-amber-600 h-3.5 w-3.5"
                                                            />
                                                            <span className={`font-bold uppercase ${effectiveSelected ? 'text-slate-800' : 'text-slate-400 line-through'}`}>
                                                                {emp.fullName} {isResignedUser(emp) && <span className="ml-1 px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 text-[9px] font-extrabold no-underline">RESIGN</span>}
                                                            </span>
                                                        </div>
                                                        <span className="text-[9px] text-slate-400 font-mono">
                                                            {emp.nik || emp.username || "-"}
                                                        </span>
                                                    </label>
                                                );
                                            })}
                                    </div>
                                    <p className="text-[10px] text-slate-500">
                                        💡 Hilangkan centang pada karyawan yang ingin <strong>dikecualikan</strong>, atau centang hanya karyawan tertentu.
                                    </p>
                                </div>
                            )}
                            <p className="text-[10px] text-emerald-700 font-medium mt-1 flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                Hanya karyawan aktif (karyawan resign otomatis dikecualikan), urut abjad (A–Z).
                            </p>
                        </div>

                        {/* Opsi Tampilan PDF */}
                        <div className="space-y-2 pt-2 border-t border-gray-100">
                            <Label className="text-xs font-bold text-gray-700">Pengaturan Tampilan PDF</Label>
                            <div className="space-y-2">
                                <label className="flex items-center gap-2 cursor-pointer text-xs text-gray-700 font-medium hover:text-gray-900">
                                    <input
                                        type="checkbox"
                                        checked={otPdfIncludePhotos}
                                        onChange={(e) => setOtPdfIncludePhotos(e.target.checked)}
                                        className="rounded border-gray-300 text-amber-600 focus:ring-amber-500 h-4 w-4"
                                    />
                                    <span>Sertakan foto bukti lembur di kolom dokumen PDF</span>
                                </label>

                                {otPdfEmployeeId === "all" && (
                                    <label className="flex items-center gap-2 cursor-pointer text-xs text-gray-700 font-medium hover:text-gray-900">
                                        <input
                                            type="checkbox"
                                            checked={otPdfOnlyWithOvertime}
                                            onChange={(e) => setOtPdfOnlyWithOvertime(e.target.checked)}
                                            className="rounded border-gray-300 text-amber-600 focus:ring-amber-500 h-4 w-4"
                                        />
                                        <span>Hanya tampilkan rincian tabel untuk karyawan yang memiliki jam lembur</span>
                                    </label>
                                )}
                            </div>
                        </div>
                    </div>

                    <DialogFooter className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-3 border-t">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setIsOvertimePdfModalOpen(false)}
                            className="rounded-xl text-xs self-start sm:self-auto"
                        >
                            Batal
                        </Button>
                        <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isExportingOvertimePdf}
                                onClick={() => handleExecuteOvertimeExport("preview")}
                                className="rounded-xl text-xs font-bold bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 gap-1.5 cursor-pointer shadow-sm"
                                title="Buka pratinjau dokumen HTML di tab baru browser"
                            >
                                <Eye className="w-3.5 h-3.5 text-blue-600" />
                                Pratinjau HTML
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isExportingOvertimePdf}
                                onClick={() => handleExecuteOvertimeExport("html")}
                                className="rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100 gap-1.5 cursor-pointer shadow-sm"
                                title="Unduh berkas .html mandiri lengkap dengan foto"
                            >
                                <FileCode className="w-3.5 h-3.5 text-emerald-600" />
                                Download HTML
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isExportingOvertimePdf}
                                onClick={() => handleExecuteOvertimeExport("print")}
                                className="rounded-xl text-xs font-bold border-amber-300 text-amber-900 hover:bg-amber-50 gap-1.5 cursor-pointer"
                                title="Buka jendela cetak printer browser"
                            >
                                <Printer className="w-3.5 h-3.5 text-amber-600" />
                                Cetak Langsung
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                disabled={isExportingOvertimePdf}
                                onClick={() => handleExecuteOvertimeExport("download")}
                                className="rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 shadow-sm cursor-pointer"
                                title="Unduh langsung sebagai berkas PDF"
                            >
                                <FileDown className="w-3.5 h-3.5" />
                                {isExportingOvertimePdf ? "Memproses..." : "Download PDF"}
                            </Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Modal Pilih Beberapa / Kecualikan Karyawan (Tab Rekap Ringkasan) */}
            <Dialog open={isEmployeeModalOpen} onOpenChange={setIsEmployeeModalOpen}>
                <DialogContent className="sm:max-w-lg bg-white rounded-2xl p-6 shadow-2xl">
                    <DialogHeader>
                        <DialogTitle className="text-base font-black text-gray-900 flex items-center gap-2">
                            <Users className="w-5 h-5 text-blue-600" />
                            Pilih Beberapa / Kecualikan Karyawan
                        </DialogTitle>
                        <DialogDescription className="text-xs text-gray-500">
                            Anda dapat memilih beberapa karyawan tertentu, atau memilih semua karyawan kecuali nama yang tidak dicentang.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-3 py-2 text-xs">
                        {/* Quick Action Buttons */}
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <span className="font-bold text-slate-700">
                                Terpilih: <strong className="text-blue-600">{selectedEmployeeIds.length}</strong> dari <strong>{allSelectableEmployees.length}</strong> Karyawan (Aktif: {activeEmployeeList.length})
                            </span>
                            <div className="flex items-center gap-1.5">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        setSelectedEmployeeIds(activeEmployeeList.map(u => String(u.id)));
                                        setSelectedEmployeeId("all");
                                    }}
                                    className="h-7 px-2.5 text-[11px] font-bold bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 cursor-pointer"
                                >
                                    ✓ Semua Aktif
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        setSelectedEmployeeIds(allSelectableEmployees.map(u => String(u.id)));
                                        setSelectedEmployeeId("all");
                                    }}
                                    className="h-7 px-2.5 text-[11px] font-bold bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 cursor-pointer"
                                >
                                    + Termasuk Resign
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        const allIds = activeEmployeeList.map(u => String(u.id));
                                        const inverted = allIds.filter(id => !selectedEmployeeIds.includes(id));
                                        setSelectedEmployeeIds(inverted);
                                        setSelectedEmployeeId("all");
                                    }}
                                    className="h-7 px-2.5 text-[11px] font-bold bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 cursor-pointer"
                                >
                                    ⇄ Balik Pilihan
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        setSelectedEmployeeIds([]);
                                        setSelectedEmployeeId("all");
                                    }}
                                    className="h-7 px-2.5 text-[11px] font-bold bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 cursor-pointer"
                                >
                                    ✕ Kosongkan
                                </Button>
                            </div>
                        </div>

                        {/* Search Input */}
                        <Input
                            type="text"
                            placeholder="Cari nama karyawan, NIK, atau divisi..."
                            value={employeeFilterSearch}
                            onChange={(e) => setEmployeeFilterSearch(e.target.value)}
                            className="h-9 text-xs border-slate-200"
                        />

                        {/* Employee Checkbox List */}
                        <div className="max-h-[300px] overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl p-2 bg-white">
                            {allSelectableEmployees
                                .filter(emp => {
                                    const q = employeeFilterSearch.toLowerCase();
                                    return (
                                        (emp.fullName || '').toLowerCase().includes(q) ||
                                        (emp.nik || '').toLowerCase().includes(q) ||
                                        ((emp as any).position || (emp as any).department || '').toLowerCase().includes(q)
                                    );
                                })
                                .map((emp, idx) => {
                                    const idStr = String(emp.id);
                                    const isChecked = selectedEmployeeIds.includes(idStr);
                                    const dept = ((emp as any).position || (emp as any).department || '-').toUpperCase();
                                    return (
                                        <label
                                            key={emp.id}
                                            className={`flex items-center justify-between py-2 px-2.5 rounded-lg cursor-pointer transition-colors ${
                                                isChecked ? "hover:bg-blue-50/50" : "bg-slate-50/60 opacity-60 hover:opacity-90"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <input
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    onChange={(e) => {
                                                        setSelectedEmployeeId("all");
                                                        if (e.target.checked) {
                                                            setSelectedEmployeeIds(prev => Array.from(new Set([...prev, idStr])));
                                                        } else {
                                                            setSelectedEmployeeIds(prev => prev.filter(x => x !== idStr));
                                                        }
                                                    }}
                                                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                />
                                                <div>
                                                    <p className={`font-bold text-xs uppercase ${isChecked ? "text-slate-900" : "line-through text-slate-400"}`}>
                                                        {idx + 1}. {emp.fullName} {isResignedUser(emp) && <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-extrabold no-underline">RESIGN</span>}
                                                    </p>
                                                    <p className="text-[10px] text-slate-500">
                                                        NIK: {emp.nik || emp.username || "-"} &bull; {dept}
                                                    </p>
                                                </div>
                                            </div>
                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                                isChecked ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-700"
                                            }`}>
                                                {isChecked ? "Ikut Rekap" : "Dikecualikan"}
                                            </span>
                                        </label>
                                    );
                                })}
                        </div>

                        {selectedEmployeeIds.length > 0 && selectedEmployeeIds.length < activeEmployeeList.length && (
                            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900">
                                <strong>Dikecualikan ({activeEmployeeList.length - selectedEmployeeIds.length} orang):</strong>{" "}
                                {activeEmployeeList
                                    .filter(u => !selectedEmployeeIds.includes(String(u.id)))
                                    .map(u => u.fullName)
                                    .join(", ")}
                            </div>
                        )}
                    </div>

                    <DialogFooter className="flex items-center justify-between gap-2 pt-2 border-t">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                setSelectedEmployeeIds([]);
                                setSelectedEmployeeId("all");
                                setIsEmployeeModalOpen(false);
                            }}
                            className="rounded-xl text-xs font-bold cursor-pointer"
                        >
                            Reset (Tampilkan Semua)
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            onClick={() => setIsEmployeeModalOpen(false)}
                            className="rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                        >
                            Terapkan Filter ({selectedEmployeeIds.length === 0 ? activeEmployeeList.length : selectedEmployeeIds.length} Karyawan)
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* MODAL IMPORT / SYNC MASSAL ABSENSI FINGERPRINT */}
            <Dialog open={isBulkImportOpen} onOpenChange={setIsBulkImportOpen}>
                <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-cyan-900">
                            <Upload className="w-5 h-5 text-cyan-600" />
                            Import &amp; Update Massal Absensi (Fingerprint)
                        </DialogTitle>
                        <DialogDescription>
                            Upload file <strong>Rekap absensi karyawan fingerprint</strong> atau tempel (paste) isinya di bawah ini untuk melengkapi/memperbarui data absensi di database sekaligus.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <div className="space-y-0.5">
                                <Label className="text-xs font-bold text-slate-700">1. Upload File Teks Fingerprint (Opsional)</Label>
                                <p className="text-[11px] text-slate-500">Atau langsung copy-paste isi file ke kotak teks di bawah.</p>
                            </div>
                            <input
                                type="file"
                                accept=".txt,text/plain,*"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    const reader = new FileReader();
                                    reader.onload = (ev) => {
                                        setBulkImportText(String(ev.target?.result || ""));
                                    };
                                    reader.readAsText(file);
                                }}
                                className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-cyan-600 file:text-white hover:file:bg-cyan-700 cursor-pointer"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-slate-700">2. Isi Data Teks Fingerprint</Label>
                            <Textarea
                                value={bulkImportText}
                                onChange={(e) => setBulkImportText(e.target.value)}
                                rows={7}
                                placeholder={"Contoh format:\n1. ADE WAHYUDIN — QC STAMPING\nTanggal\tJam / Keterangan\nRabu, 21 Okt 2026\t04.55 - 14.33\nSenin, 2 Nov 2026\tSAKIT"}
                                className="font-mono text-xs"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-slate-700">3. Mode Update Database</Label>
                            <div className="grid grid-cols-1 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setBulkImportMode("insert_only")}
                                    className={`text-left p-3 rounded-xl border text-xs transition-all cursor-pointer ${
                                        bulkImportMode === "insert_only"
                                            ? "bg-emerald-50 border-emerald-500 text-emerald-950 ring-1 ring-emerald-500"
                                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                    }`}
                                >
                                    <div className="font-extrabold">🛡️ Hanya Tambahkan Tanggal yang Belum Ada Absensi (Default &amp; Paling Aman)</div>
                                    <div className="text-[11px] opacity-85 mt-0.5">Hanya mengisi tanggal yang benar-benar belum ada data absensi (misal tgl 10 &amp; tgl 12 sudah ada, maka hanya tgl 11 yang ditambahkan; tgl 10 &amp; tgl 12 tetap utuh dan tidak ditimpa sama sekali).</div>
                                </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setBulkImportMode("fill_missing")}
                                    className={`text-left p-3 rounded-xl border text-xs transition-all cursor-pointer ${
                                        bulkImportMode === "fill_missing"
                                            ? "bg-cyan-50 border-cyan-500 text-cyan-950 ring-1 ring-cyan-500"
                                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                    }`}
                                >
                                    <div className="font-extrabold">✅ Lengkapi yang Kosong &amp; Belum Pulang</div>
                                    <div className="text-[11px] opacity-80 mt-0.5">Mengisi tanggal yang masih kosong dan melengkapi jam pulang yang belum terisi. Data lengkap tidak ditimpa.</div>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setBulkImportMode("overwrite_all")}
                                    className={`text-left p-3 rounded-xl border text-xs transition-all cursor-pointer ${
                                        bulkImportMode === "overwrite_all"
                                            ? "bg-amber-50 border-amber-500 text-amber-950 ring-1 ring-amber-500"
                                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                    }`}
                                >
                                    <div className="font-extrabold">🔄 Timpa Semua Sesuai Fingerprint</div>
                                    <div className="text-[11px] opacity-80 mt-0.5">Menyamakan jam masuk, jam pulang, dan status (Hadir/Sakit/Izin/Cuti) seluruh tanggal dengan data Fingerprint (foto lama tetap aman).</div>
                                </button>
                            </div>
                        </div>

                        {bulkImportText.trim() && (
                            <div className="space-y-2 border-t pt-3">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                                        {parsedBulkImport.matchedEmployeesCount} Karyawan Cocok
                                    </span>
                                    <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 font-bold">
                                        {parsedBulkImport.items.length} Baris Siap Import
                                    </span>
                                    {parsedBulkImport.skippedNonAttendance > 0 && (
                                        <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-semibold">
                                            {parsedBulkImport.skippedNonAttendance} Baris Non-Hadir (Resign/Belum Joint) Dilewati
                                        </span>
                                    )}
                                </div>

                                {parsedBulkImport.unmatchedNames.length > 0 && (
                                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800">
                                        <strong>Nama tidak ditemukan di sistem ({parsedBulkImport.unmatchedNames.length}):</strong>{" "}
                                        {parsedBulkImport.unmatchedNames.join(", ")}
                                    </div>
                                )}

                                {parsedBulkImport.items.length > 0 && (
                                    <div className="max-h-48 overflow-y-auto border rounded-xl">
                                        <table className="w-full text-[11px] text-left">
                                            <thead className="bg-slate-100 sticky top-0 font-bold text-slate-700">
                                                <tr>
                                                    <th className="px-3 py-2">Karyawan</th>
                                                    <th className="px-3 py-2">Tanggal</th>
                                                    <th className="px-3 py-2">Status</th>
                                                    <th className="px-3 py-2">Masuk</th>
                                                    <th className="px-3 py-2">Pulang</th>
                                                    <th className="px-3 py-2">Sumber Teks</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y">
                                                {parsedBulkImport.items.slice(0, 150).map((it, idx) => (
                                                    <tr key={idx} className="hover:bg-slate-50">
                                                        <td className="px-3 py-1.5 font-bold">{it.empName}</td>
                                                        <td className="px-3 py-1.5 font-mono">{it.date}</td>
                                                        <td className="px-3 py-1.5 uppercase font-semibold">{it.status}</td>
                                                        <td className="px-3 py-1.5 font-mono">{it.checkIn || "-"}</td>
                                                        <td className="px-3 py-1.5 font-mono">{it.checkOut || "-"}</td>
                                                        <td className="px-3 py-1.5 text-slate-500">{it.rawVal}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                        {parsedBulkImport.items.length > 150 && (
                                            <div className="text-center py-1.5 text-[10px] text-slate-500 bg-slate-50 border-t">
                                                Menampilkan 150 dari {parsedBulkImport.items.length} baris (semua baris tetap akan diproses).
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    <DialogFooter className="gap-2 pt-2 border-t flex flex-wrap sm:justify-between">
                        <div>
                            {bulkUndoStatus?.canUndo && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={handleUndoBulkImport}
                                    disabled={isUndoingBulkImport || isBulkImporting}
                                    className="bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-700 font-bold gap-1.5 cursor-pointer"
                                >
                                    <RotateCcw className="w-4 h-4" />
                                    {isUndoingBulkImport ? "Mengembalikan..." : `Undo Import Terakhir (${(bulkUndoStatus.inserted || 0) + (bulkUndoStatus.updated || 0)} data)`}
                                </Button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <Button type="button" variant="outline" onClick={() => setIsBulkImportOpen(false)} disabled={isBulkImporting}>
                                Batal
                            </Button>
                            <Button
                                type="button"
                                onClick={handleExecuteBulkImport}
                                disabled={isBulkImporting || parsedBulkImport.items.length === 0}
                                className="bg-cyan-600 hover:bg-cyan-700 text-white font-bold gap-2 cursor-pointer"
                            >
                                <Upload className="w-4 h-4" />
                                {isBulkImporting ? "Menyimpan ke Database..." : `Terapkan ${parsedBulkImport.items.length} Data ke Database`}
                            </Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
