import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { useAttendance } from "@/hooks/use-attendance";
import { CompanyHeader } from "@/components/CompanyHeader";
import { DigitalClock } from "@/components/DigitalClock";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, User, Camera, MapPin, Coffee, LogOut, X, Check, RefreshCw, SwitchCamera, Zap, ChevronRight, Stethoscope, Umbrella, FileText, Timer, Bell, Info, AlertTriangle, Download, Play, CheckCircle2, Clock, Upload, XCircle, Eye, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { format } from "date-fns";
import { id } from "date-fns/locale";
import { motion } from "framer-motion";
import { useState, useRef, useEffect, useCallback } from "react";
import { useToast } from "@/hooks/use-toast";
import { CameraModal } from "@/components/CameraModal";
import { LateReasonModal } from "@/components/LateReasonModal";
import { WorkTimer } from "@/components/WorkTimer";
import { toTitleCase } from "@/lib/utils";

// Helper: resolve photo URL — handles both local uploads and Google Drive File IDs
function getPhotoUrl(value: string | null | undefined): string {
    if (!value) return '';
    // Base64 data URI or full path
    if (value.startsWith('data:')) return value;
    if (value.startsWith('http')) {
        if (value.includes('drive.google.com/file/d/')) {
            const id = value.split('/d/')[1].split('/')[0];
            return `/api/gdrive-img/${id}`;
        }
        return value;
    }
    if (value.startsWith('/api/')) return value;
    if (value.startsWith('/uploads/')) return value;
    // Google Drive File ID: no dots, no slashes, length > 20 — use server proxy to avoid CORS/auth issues
    if (!value.includes('/') && !value.includes('.') && value.length > 20) {
        return `/api/gdrive-img/${value}`;
    }
    // Local file
    return `/uploads/${value}`;
}

function LiveOvertimeTimer({ startTime }: { startTime: string | Date }) {
    const [elapsed, setElapsed] = useState("00:00:00");

    useEffect(() => {
        const updateTimer = () => {
            const start = new Date(startTime).getTime();
            const now = new Date().getTime();
            const diffMs = Math.max(0, now - start);
            const hours = Math.floor(diffMs / 3600000);
            const minutes = Math.floor((diffMs % 3600000) / 60000);
            const seconds = Math.floor((diffMs % 60000) / 1000);
            setElapsed(
                `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
            );
        };
        updateTimer();
        const interval = setInterval(updateTimer, 1000);
        return () => clearInterval(interval);
    }, [startTime]);

    return (
        <div className="bg-gradient-to-r from-orange-900 to-amber-900 text-orange-200 border border-orange-700/50 p-4 rounded-3xl text-center space-y-1 shadow-lg shadow-orange-950/20 my-2">
            <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-orange-300">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-400 animate-ping" />
                Waktu Lembur Sedang Berjalan (Live Timer)
            </div>
            <div className="text-3xl font-black tracking-wider font-mono text-white">
                {elapsed}
            </div>
        </div>
    );
}

function checkIsOvertimePast(splDateVal: any, endTimeVal: any): boolean {
    if (!splDateVal && !endTimeVal) return false;
    try {
        const now = new Date().getTime();

        if (endTimeVal) {
            if (endTimeVal instanceof Date) {
                return now > endTimeVal.getTime();
            }
            if (typeof endTimeVal === "string" && (endTimeVal.includes("T") || endTimeVal.includes("Z"))) {
                const endObj = new Date(endTimeVal);
                if (!isNaN(endObj.getTime())) {
                    return now > endObj.getTime();
                }
            }
        }

        let dateStr = "";
        if (typeof splDateVal === "string") {
            dateStr = splDateVal.split("T")[0];
        } else if (splDateVal instanceof Date) {
            dateStr = splDateVal.toISOString().split("T")[0];
        } else {
            return false;
        }

        let endHhMm = "23:59";
        if (typeof endTimeVal === "string" && endTimeVal.length === 5 && endTimeVal.includes(":")) {
            endHhMm = endTimeVal;
        } else if (typeof endTimeVal === "string" && endTimeVal.includes("T")) {
            const dateParsed = new Date(endTimeVal);
            if (!isNaN(dateParsed.getTime())) {
                endHhMm = `${String(dateParsed.getHours()).padStart(2, '0')}:${String(dateParsed.getMinutes()).padStart(2, '0')}`;
            }
        }

        const [yr, mo, dy] = dateStr.split("-").map(Number);
        const [hh, mm] = endHhMm.split(":").map(Number);

        if (!yr || !mo || !dy || isNaN(hh) || isNaN(mm)) return false;

        const endDateTime = new Date(yr, mo - 1, dy, hh, mm, 59);
        return now > endDateTime.getTime();
    } catch (err) {
        return false;
    }
}

function checkIsBeforeStartTime(splDateVal: any, startTimeVal: any): boolean {
    if (!startTimeVal) return false;
    try {
        const now = new Date().getTime();

        if (startTimeVal instanceof Date) {
            return now < (startTimeVal.getTime() - 60000);
        }
        if (typeof startTimeVal === "string" && (startTimeVal.includes("T") || startTimeVal.includes("Z"))) {
            const startObj = new Date(startTimeVal);
            if (!isNaN(startObj.getTime())) {
                return now < (startObj.getTime() - 60000);
            }
        }

        let dateStr = "";
        if (typeof splDateVal === "string") {
            dateStr = splDateVal.split("T")[0];
        } else if (splDateVal instanceof Date) {
            dateStr = splDateVal.toISOString().split("T")[0];
        } else {
            const currentDate = new Date();
            dateStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
        }

        let startHhMm = "00:00";
        if (typeof startTimeVal === "string" && startTimeVal.length === 5 && startTimeVal.includes(":")) {
            startHhMm = startTimeVal;
        }

        const [yr, mo, dy] = dateStr.split("-").map(Number);
        const [hh, mm] = startHhMm.split(":").map(Number);

        if (!yr || !mo || !dy || isNaN(hh) || isNaN(mm)) return false;

        const startDateTime = new Date(yr, mo - 1, dy, hh, mm, 0);
        return now < (startDateTime.getTime() - 60000);
    } catch (err) {
        return false;
    }
}

// Helper component for Shift Selection Modal
function ShiftModal({
    open,
    shifts,
    isLoading,
    userShift,
    isWeekend,
    onSelect,
    onClose
}: {
    open: boolean,
    shifts: any[],
    isLoading?: boolean,
    userShift?: string | null,
    isWeekend?: boolean,
    onSelect: (shiftId: number, name: string) => void,
    onClose: () => void
}) {
    return (
        <Dialog open={open} onOpenChange={(val) => !val && onClose()}>
            <DialogContent className="rounded-2xl max-w-xs md:max-w-md bg-white shadow-xl">
                <DialogHeader>
                    <DialogTitle className="text-center text-xl">Pilih Shift Kerja</DialogTitle>
                    <DialogDescription className="text-center">
                        Silakan pilih shift Anda hari ini untuk mulai absensi.
                    </DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-1 gap-3 py-4">
                    {isLoading ? (
                        <div className="text-center py-8 text-slate-400">
                            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                            Memuat daftar shift...
                        </div>
                    ) : shifts.length === 0 ? (
                        <div className="text-center py-8 text-slate-400">
                            <p className="font-bold text-red-500 mb-2">Belum ada shift</p>
                            <p className="text-sm">Silakan hubungi Admin untuk mengatur jadwal shift.</p>
                        </div>
                    ) : (
                        <>
                            {isWeekend && (
                                <Button
                                    key="weekend-overtime"
                                    variant="default"
                                    className="h-16 justify-between px-6 text-base bg-orange-600 hover:bg-orange-700 text-white transition-all group mb-1 shadow-md shadow-orange-200"
                                    onClick={() => onSelect(-98, userShift && userShift !== '-' ? userShift : 'Lembur (Weekend)')}
                                >
                                    <div className="flex flex-col items-start text-left">
                                        <span className="font-bold">Lembur / Akhir Pekan</span>
                                        <span className="text-[11px] opacity-90">{userShift && userShift !== '-' ? userShift : 'Sabtu / Minggu'}</span>
                                    </div>
                                    <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center group-hover:bg-white/30 transition-colors">
                                        <Check className="w-4 h-4 text-white" />
                                    </div>
                                </Button>
                            )}
                            {false && userShift && (
                                <Button
                                    key="previous"
                                    variant="default"
                                    className="h-16 justify-between px-6 text-base bg-primary hover:bg-primary/90 text-white transition-all group mb-2 shadow-md shadow-primary/20"
                                    onClick={() => {
                                        // Attempt to find the previous shift in the list
                                        const prevShift = shifts.find(s => s.name?.toLowerCase() === userShift.toLowerCase());
                                        if (prevShift) {
                                            onSelect(prevShift.id, prevShift.name);
                                        } else {
                                            // Fallback if shift was deleted/modified by Admin
                                            onSelect(-99, userShift);
                                        }
                                    }}
                                >
                                    <div className="flex flex-col items-start text-left">
                                        <span className="font-bold">Ikuti Shift Sebelumnya</span>
                                        <span className="text-xs font-white/90 font-mono opacity-90">{userShift}</span>
                                    </div>
                                    <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center group-hover:bg-white/30 transition-colors">
                                        <Check className="w-4 h-4 text-white" />
                                    </div>
                                </Button>
                            )}
                            {shifts.map(s => (
                                <Button
                                    key={s.id}
                                    variant="outline"
                                    className="h-16 justify-between px-6 text-base border-2 hover:border-primary hover:bg-primary/5 transition-all group"
                                    onClick={() => onSelect(s.id, s.name)}
                                >
                                    <div className="flex flex-col items-start text-left">
                                        <span className="font-bold text-slate-900">{s.name}</span>

                                        {s.description && (
                                            <span className="text-[9px] text-primary font-medium leading-tight">{s.description}</span>
                                        )}
                                    </div>
                                    <div className="w-8 h-8 rounded-full bg-slate-100 group-hover:bg-primary/10 flex items-center justify-center">
                                        <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-primary" />
                                    </div>
                                </Button>
                            ))}
                        </>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}

export default function EmployeeDashboard() {
    const { user } = useAuth();
    const { today, activeSession, todaySessions, sessionCount, completedSessions, isLoadingToday, clockIn, clockOut, breakStart, breakEnd, permit, resume, isPending } = useAttendance();
    const { toast } = useToast();
 
    const { data: employeeDocs } = useQuery<{
        mutations: any[];
        warningLetters: any[];
        resignations: any[];
    }>({
        queryKey: ["/api/employee/documents"],
    });

    const { data: config } = useQuery<any>({
        queryKey: ["/api/config"],
    });

    const [currentNotification, setCurrentNotification] = useState<{
        id: number;
        type: "mutasi" | "promosi" | "demosi" | "warningLetter" | "resignation";
        title: string;
        date: string;
        notes: string;
        documentUrl: string | null;
        raw: any;
    } | null>(null);

    useEffect(() => {
        if (!employeeDocs) return;
        const cutoff = new Date("2026-06-10T04:00:00.000Z");

        // Load dismissed notifications from localStorage
        let dismissed: Record<string, number[]> = {
            mutations: [],
            warningLetters: [],
            resignations: []
        };
        try {
            const saved = localStorage.getItem("dismissed_employee_docs");
            if (saved) dismissed = JSON.parse(saved);
        } catch (_) {}

        // Find first undismissed mutation
        const newMutation = (employeeDocs?.mutations || []).find(m => {
            const isFuture = m.createdAt ? new Date(m.createdAt) > cutoff : false;
            const isDismissed = dismissed.mutations?.includes(m.id);
            return isFuture && !isDismissed;
        });
        if (newMutation) {
            setCurrentNotification({
                id: newMutation.id,
                type: newMutation.type,
                title: newMutation.type === 'promosi' ? 'Promosi Jabatan' : newMutation.type === 'demosi' ? 'Demosi Jabatan' : 'Mutasi Cabang',
                date: safeFormatDate(newMutation.createdAt, "d MMMM yyyy", { locale: id }),
                notes: newMutation.notes || "",
                documentUrl: newMutation.documentUrl,
                raw: newMutation
            });
            return;
        }

        // Find first undismissed warning letter (SP)
        const newSP = (employeeDocs?.warningLetters || []).find(sp => {
            const isFuture = sp.createdAt ? new Date(sp.createdAt) > cutoff : false;
            const isDismissed = dismissed.warningLetters?.includes(sp.id);
            return isFuture && !isDismissed;
        });
        if (newSP) {
            setCurrentNotification({
                id: newSP.id,
                type: 'warningLetter',
                title: `Surat Peringatan (${newSP.type})`,
                date: safeFormatDate(newSP.createdAt, "d MMMM yyyy", { locale: id }),
                notes: newSP.notes || "",
                documentUrl: newSP.documentUrl,
                raw: newSP
            });
            return;
        }

        // Find first undismissed resignation (PHK/layoff)
        const newResign = (employeeDocs?.resignations || []).find(r => {
            const isFuture = r.createdAt ? new Date(r.createdAt) > cutoff : false;
            const isDismissed = dismissed.resignations?.includes(r.id);
            return isFuture && !isDismissed;
        });
        if (newResign) {
            setCurrentNotification({
                id: newResign.id,
                type: 'resignation',
                title: 'Pemberitahuan Pemutusan Hubungan Kerja (Resign/PHK)',
                date: safeFormatDate(newResign.createdAt, "d MMMM yyyy", { locale: id }),
                notes: newResign.reason || "",
                documentUrl: newResign.documentUrl,
                raw: newResign
            });
            return;
        }

        setCurrentNotification(null);
    }, [employeeDocs]);

    const handleDismissNotification = () => {
        if (!currentNotification) return;

        let dismissed: Record<string, number[]> = {
            mutations: [],
            warningLetters: [],
            resignations: []
        };
        try {
            const saved = localStorage.getItem("dismissed_employee_docs");
            if (saved) dismissed = JSON.parse(saved);
        } catch (_) {}

        const key = currentNotification.type === 'warningLetter' ? 'warningLetters' :
                    currentNotification.type === 'resignation' ? 'resignations' : 'mutations';

        if (!dismissed[key]) dismissed[key] = [];
        if (!dismissed[key].includes(currentNotification.id)) {
            dismissed[key].push(currentNotification.id);
        }

        localStorage.setItem("dismissed_employee_docs", JSON.stringify(dismissed));
        setCurrentNotification(null);
    };

    const [permitOpen, setPermitOpen] = useState(false);
    const [permitNote, setPermitNote] = useState("");
    const [permitType, setPermitType] = useState<"sick" | "permission" | "off">("permission");
    const [isCameraOpen, setIsCameraOpen] = useState(false);
    const permitFileInputRef = useRef<HTMLInputElement>(null);

    // Shift Selection State
    const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
    const [isOffDayOpen, setIsOffDayOpen] = useState(false);
    const [selectedShiftId, setSelectedShiftId] = useState<number | null>(null);

    // Safe date formatting helper to prevent uncaught RangeError crash & timezone shift
    const safeFormatDate = (dateVal: any, formatStr: string, options?: any) => {
        if (!dateVal) return "-";
        try {
            let d: Date;
            if (typeof dateVal === "string" && dateVal.length === 10 && dateVal.includes("-")) {
                const [y, m, day] = dateVal.split("-").map(Number);
                d = new Date(y, m - 1, day, 12, 0, 0);
            } else {
                d = new Date(dateVal);
            }
            if (isNaN(d.getTime())) return "-";
            return format(d, formatStr, { locale: id, ...options });
        } catch (_) {
            return "-";
        }
    };

    // Overtime State & Queries
    const { data: activeOvertimeToday, refetch: refetchOvertimeToday } = useQuery<any>({
        queryKey: ["/api/attendance/overtime/today"],
        refetchInterval: 3000,
    });

    const { data: pendingForgottenData, refetch: refetchPendingForgotten } = useQuery<any>({
        queryKey: ["/api/attendance/pending-forgotten-checkout"],
    });
    const [forgottenCheckoutHour, setForgottenCheckoutHour] = useState("17");
    const [forgottenCheckoutMin, setForgottenCheckoutMin] = useState("00");
    const [isSubmittingForgottenCheckout, setIsSubmittingForgottenCheckout] = useState(false);
    const [isForgottenCheckoutModalOpen, setIsForgottenCheckoutModalOpen] = useState(false);
    const [pendingShiftAfterForgotten, setPendingShiftAfterForgotten] = useState<{ isLate: boolean; expectedTime: string } | null>(null);

    useEffect(() => {
        const defTime = pendingForgottenData?.pendingCheckout?.defaultCheckOutTime;
        if (defTime && typeof defTime === "string" && defTime.includes(":")) {
            const [hh, mm] = defTime.split(":");
            if (hh) setForgottenCheckoutHour(hh.padStart(2, "0"));
            if (mm) setForgottenCheckoutMin(mm.padStart(2, "0"));
        }
    }, [pendingForgottenData?.pendingCheckout?.defaultCheckOutTime]);

    const handleSubmitForgottenCheckout = async (e: React.FormEvent) => {
        e.preventDefault();
        const pendingId = pendingForgottenData?.pendingCheckout?.id;
        if (!pendingId) return;
        const checkOutTime = `${forgottenCheckoutHour}:${forgottenCheckoutMin}`;
        try {
            setIsSubmittingForgottenCheckout(true);
            const res = await fetch("/api/attendance/resolve-forgotten-checkout", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ attendanceId: pendingId, checkOutTime })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.message || "Gagal menyimpan jam pulang");
            toast({ title: "Jam Pulang Tersimpan!", description: data.message || "Silakan lanjutkan absensi hari ini." });
            setIsForgottenCheckoutModalOpen(false);
            await refetchPendingForgotten();
            if (pendingShiftAfterForgotten) {
                const nextStep = pendingShiftAfterForgotten;
                setPendingShiftAfterForgotten(null);
                if (nextStep.isLate) {
                    setExpectedLateTime(nextStep.expectedTime);
                    setIsLateReasonModalOpen(true);
                } else {
                    setIsCameraOpen(true);
                }
            }
            queryClient.invalidateQueries({ queryKey: ["/api/attendance/today"] });
            queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
        } catch (err: any) {
            toast({ title: "Gagal", description: err.message, variant: "destructive" });
        } finally {
            setIsSubmittingForgottenCheckout(false);
        }
    };

    const { data: pendingMissedData, refetch: refetchPendingMissed } = useQuery<any>({
        queryKey: ["/api/attendance/overtime/pending-missed"],
    });

    const [missedReasonText, setMissedReasonText] = useState("");
    const [isSubmittingMissedReason, setIsSubmittingMissedReason] = useState(false);

    const handleSubmitMissedReason = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!pendingMissedData?.pendingMissed?.id || !missedReasonText.trim()) return;

        try {
            setIsSubmittingMissedReason(true);
            const res = await fetch("/api/attendance/overtime/submit-missed-reason", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    overtimeId: pendingMissedData.pendingMissed.id,
                    missedReason: missedReasonText.trim()
                })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || "Gagal menyimpan alasan");
            }
            toast({ title: "Berhasil!", description: "Keterangan melewatkan lembur telah disimpan." });
            setMissedReasonText("");
            refetchPendingMissed();
        } catch (err: any) {
            toast({ title: "Gagal", description: err.message, variant: "destructive" });
        } finally {
            setIsSubmittingMissedReason(false);
        }
    };

    const { data: mySplList } = useQuery<any[]>({
        queryKey: ["/api/employee/overtimes/my-spl"],
        refetchInterval: 3000,
    });

    const [isSplNoticeModalOpen, setIsSplNoticeModalOpen] = useState(false);
    const [isRejectSplModalOpen, setIsRejectSplModalOpen] = useState(false);
    const [isViewSplModalOpen, setIsViewSplModalOpen] = useState(false);
    const [viewDocumentUrl, setViewDocumentUrl] = useState<string | null>(null);
    const [docZoomScale, setDocZoomScale] = useState(100);
    const [isStartOvertimeConfirmOpen, setIsStartOvertimeConfirmOpen] = useState(false);
    const [isStartOvertimeCameraOpen, setIsStartOvertimeCameraOpen] = useState(false);
    const [isEndOvertimeCameraOpen, setIsEndOvertimeCameraOpen] = useState(false);
    const [rejectReasonText, setRejectReasonText] = useState("");
    const [isSubmittingOvertime, setIsSubmittingOvertime] = useState(false);

    // States for Approve Overtime (SPL) with Proof Photo & Description
    const [isApproveSplModalOpen, setIsApproveSplModalOpen] = useState(false);
    const [isApproveSplCameraOpen, setIsApproveSplCameraOpen] = useState(false);
    const [approveSplDescription, setApproveSplDescription] = useState("");
    const [approveSplPhoto, setApproveSplPhoto] = useState<string | null>(null);
    const [isSubmittingApproveSpl, setIsSubmittingApproveSpl] = useState(false);
    const approveSplFileInputRef = useRef<HTMLInputElement>(null);

    const handleApproveSplFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const formData = new FormData();
            formData.append("photo", file);
            const res = await fetch("/api/upload-direct", {
                method: "POST",
                body: formData,
            });
            if (!res.ok) throw new Error("Gagal mengunggah foto");
            const data = await res.json();
            setApproveSplPhoto(data.url);
        } catch (err: any) {
            toast({ title: "Gagal Mengunggah Foto", description: err.message, variant: "destructive" });
        }
    };

    const handleConfirmApproveSpl = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!activeOvertimeToday) return;

        try {
            setIsSubmittingApproveSpl(true);
            const res = await fetch("/api/attendance/overtime/respond", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    overtimeId: activeOvertimeToday.id,
                    action: "approve",
                    initialProofUrl: approveSplPhoto || null,
                    description: approveSplDescription
                })
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.message || "Gagal menyetujui lembur");
            }
            setIsApproveSplModalOpen(false);
            setApproveSplPhoto(null);
            setApproveSplDescription("");
            refetchOvertimeToday();
            toast({ title: "Penugasan Lembur Disetujui!", description: "Status lembur telah disetujui." });
        } catch (err: any) {
            toast({ title: "Gagal", description: err.message, variant: "destructive" });
        } finally {
            setIsSubmittingApproveSpl(false);
        }
    };

    const handleDirectApproveSpl = async (splItem?: any) => {
        const targetOt = splItem || activeOvertimeToday;
        if (!targetOt) return;

        try {
            setIsSubmittingApproveSpl(true);
            const res = await fetch("/api/attendance/overtime/respond", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    overtimeId: targetOt.id,
                    action: "approve"
                })
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.message || "Gagal menyetujui lembur");
            }
            setIsSplNoticeModalOpen(false);
            setIsApproveSplModalOpen(false);
            queryClient.setQueryData(["/api/attendance/overtime/today"], (old: any) => {
                if (!old) return old;
                return { ...old, employeeApproval: "approved", status: "pending" };
            });
            queryClient.setQueryData(["/api/employee/overtimes/my-spl"], (old: any[] | undefined) => {
                if (!Array.isArray(old)) return old;
                return old.map((ot: any) => ot.id === targetOt.id ? { ...ot, employeeApproval: "approved", status: "pending" } : ot);
            });
            queryClient.invalidateQueries({ queryKey: ["/api/attendance/overtime/today"] });
            queryClient.invalidateQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            await queryClient.refetchQueries({ queryKey: ["/api/attendance/overtime/today"] });
            await queryClient.refetchQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            await refetchOvertimeToday();
            toast({ title: "Penugasan Lembur Disetujui!", description: "Status lembur telah disetujui. Klik 'Mulai Lembur Sekarang' saat Anda akan memulai lembur." });
        } catch (err: any) {
            toast({ title: "Gagal", description: err.message, variant: "destructive" });
        } finally {
            setIsSubmittingApproveSpl(false);
        }
    };

    // Form States for Mulai Lembur & Selesai Lembur Reports
    const [isStartOvertimeReportOpen, setIsStartOvertimeReportOpen] = useState(false);
    const [startOvertimePhoto, setStartOvertimePhoto] = useState<string | null>(null);
    const [startOvertimeNotes, setStartOvertimeNotes] = useState("");
    const startOvertimeFileInputRef = useRef<HTMLInputElement>(null);

    const [isEndOvertimeReportOpen, setIsEndOvertimeReportOpen] = useState(false);
    const [endOvertimePhoto, setEndOvertimePhoto] = useState<string | null>(null);
    const [endOvertimeNotes, setEndOvertimeNotes] = useState("");
    const endOvertimeFileInputRef = useRef<HTMLInputElement>(null);

    const handleStartOvertimeFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const formData = new FormData();
            formData.append("photo", file);
            const res = await fetch("/api/upload-direct", { method: "POST", body: formData });
            if (!res.ok) throw new Error("Gagal unggah foto");
            const data = await res.json();
            setStartOvertimePhoto(data.url);
        } catch (err: any) {
            toast({ title: "Gagal Unggah Foto", description: err.message, variant: "destructive" });
        }
    };

    const handleEndOvertimeFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const formData = new FormData();
            formData.append("photo", file);
            const res = await fetch("/api/upload-direct", { method: "POST", body: formData });
            if (!res.ok) throw new Error("Gagal unggah foto");
            const data = await res.json();
            setEndOvertimePhoto(data.url);
        } catch (err: any) {
            toast({ title: "Gagal Unggah Foto", description: err.message, variant: "destructive" });
        }
    };

    const handleStartOvertimeSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!startOvertimePhoto) {
            toast({ title: "Foto Awal Lembur Wajib!", description: "Silakan ambil foto bukti awal lembur menggunakan Kamera Live terlebih dahulu.", variant: "destructive" });
            return;
        }
        try {
            setIsSubmittingOvertime(true);
            const formData = new FormData();
            if (startOvertimePhoto) {
                if (startOvertimePhoto.startsWith("data:")) {
                    const photoFile = dataURLtoFile(startOvertimePhoto, `overtime_start_${Date.now()}.jpg`);
                    formData.append("initialProofPhoto", photoFile);
                } else {
                    formData.append("initialProofUrl", startOvertimePhoto);
                }
            }
            if (startOvertimeNotes) {
                formData.append("description", startOvertimeNotes);
            }
            const res = await fetch("/api/attendance/overtime/start", {
                method: "POST",
                body: formData
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || "Gagal mulai lembur");
            }
            setIsStartOvertimeReportOpen(false);
            const nowIso = new Date().toISOString();
            queryClient.setQueryData(["/api/attendance/overtime/today"], (old: any) => {
                if (!old) return { status: "ongoing", startTime: nowIso, employeeApproval: "approved" };
                return { ...old, status: "ongoing", startTime: nowIso, employeeApproval: "approved" };
            });
            queryClient.setQueryData(["/api/employee/overtimes/my-spl"], (old: any[] | undefined) => {
                if (!Array.isArray(old)) return old;
                return old.map((ot: any) => (ot.status !== 'completed' && ot.status !== 'cancelled') ? { ...ot, status: "ongoing", startTime: nowIso, employeeApproval: "approved" } : ot);
            });
            toast({ title: "Laporan Awal Lembur Terkirim!", description: "Sesi lembur Anda telah berjalan." });
            queryClient.invalidateQueries({ queryKey: ["/api/attendance/overtime/today"] });
            queryClient.invalidateQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            await queryClient.refetchQueries({ queryKey: ["/api/attendance/overtime/today"] });
            await queryClient.refetchQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            await refetchOvertimeToday();
        } catch (err: any) {
            toast({ title: "Gagal Mulai Lembur", description: err.message, variant: "destructive" });
        } finally {
            setIsSubmittingOvertime(false);
        }
    };

    const handleEndOvertimeSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!endOvertimePhoto) {
            toast({ title: "Foto Hasil Lembur Wajib!", description: "Silakan ambil foto bukti hasil lembur menggunakan Kamera Live terlebih dahulu.", variant: "destructive" });
            return;
        }
        try {
            setIsSubmittingOvertime(true);
            const formData = new FormData();
            if (endOvertimePhoto) {
                if (endOvertimePhoto.startsWith("data:")) {
                    const photoFile = dataURLtoFile(endOvertimePhoto, `overtime_end_${Date.now()}.jpg`);
                    formData.append("finalProofPhoto", photoFile);
                } else {
                    formData.append("finalProofUrl", endOvertimePhoto);
                }
            }
            if (endOvertimeNotes) {
                formData.append("finalDescription", endOvertimeNotes);
            }
            const res = await fetch("/api/attendance/overtime/end", {
                method: "POST",
                body: formData
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || "Gagal mengakhiri lembur");
            }
            setIsEndOvertimeReportOpen(false);
            const nowIso = new Date().toISOString();
            queryClient.setQueryData(["/api/attendance/overtime/today"], (old: any) => {
                if (!old) return old;
                return { ...old, status: "completed", endTime: nowIso };
            });
            queryClient.setQueryData(["/api/employee/overtimes/my-spl"], (old: any[] | undefined) => {
                if (!Array.isArray(old)) return old;
                return old.map((ot: any) => ot.status === 'ongoing' ? { ...ot, status: "completed", endTime: nowIso } : ot);
            });
            toast({ title: "Laporan Selesai Lembur Terkirim!", description: "Sesi lembur Anda telah diakhiri dan diperbarui di daftar admin." });
            queryClient.invalidateQueries({ queryKey: ["/api/attendance/overtime/today"] });
            queryClient.invalidateQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            await queryClient.refetchQueries({ queryKey: ["/api/attendance/overtime/today"] });
            await queryClient.refetchQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            refetchOvertimeToday();
        } catch (err: any) {
            toast({ title: "Gagal Mengakhiri Lembur", description: err.message, variant: "destructive" });
        } finally {
            setIsSubmittingOvertime(false);
        }
    };

    const dataURLtoFile = (dataurl: string, filename: string): File => {
        const arr = dataurl.split(',');
        const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
        const bstr = atob(arr[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) {
            u8arr[n] = bstr.charCodeAt(n);
        }
        return new File([u8arr], filename, { type: mime });
    };

    const handleStartOvertimeCaptured = async (photoDataUrl: string, caption?: string) => {
        try {
            setIsSubmittingOvertime(true);
            const formData = new FormData();
            if (photoDataUrl) {
                const photoFile = dataURLtoFile(photoDataUrl, `overtime_start_${Date.now()}.jpg`);
                formData.append("initialProofPhoto", photoFile);
            }
            if (caption || startOvertimeNotes) {
                formData.append("description", caption || startOvertimeNotes);
            }
            const res = await fetch("/api/attendance/overtime/start", {
                method: "POST",
                body: formData
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || "Gagal mulai lembur");
            }
            setIsStartOvertimeCameraOpen(false);
            const nowIso = new Date().toISOString();
            queryClient.setQueryData(["/api/attendance/overtime/today"], (old: any) => {
                if (!old) return { status: "ongoing", startTime: nowIso, employeeApproval: "approved" };
                return { ...old, status: "ongoing", startTime: nowIso, employeeApproval: "approved" };
            });
            queryClient.setQueryData(["/api/employee/overtimes/my-spl"], (old: any[] | undefined) => {
                if (!Array.isArray(old)) return old;
                return old.map((ot: any) => (ot.status !== 'completed' && ot.status !== 'cancelled') ? { ...ot, status: "ongoing", startTime: nowIso, employeeApproval: "approved" } : ot);
            });
            toast({ title: "Laporan Awal Lembur Terkirim!", description: "Sesi lembur Anda telah berjalan." });
            queryClient.invalidateQueries({ queryKey: ["/api/attendance/overtime/today"] });
            queryClient.invalidateQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            await queryClient.refetchQueries({ queryKey: ["/api/attendance/overtime/today"] });
            await queryClient.refetchQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            await refetchOvertimeToday();
        } catch (err: any) {
            toast({ title: "Gagal Mulai Lembur", description: err.message, variant: "destructive" });
        } finally {
            setIsSubmittingOvertime(false);
        }
    };

    const handleEndOvertimeCaptured = async (photoDataUrl: string, caption?: string) => {
        try {
            setIsSubmittingOvertime(true);
            const formData = new FormData();
            if (photoDataUrl) {
                const photoFile = dataURLtoFile(photoDataUrl, `overtime_end_${Date.now()}.jpg`);
                formData.append("finalProofPhoto", photoFile);
            }
            if (caption || endOvertimeNotes) {
                formData.append("finalDescription", caption || endOvertimeNotes);
            }
            const res = await fetch("/api/attendance/overtime/end", {
                method: "POST",
                body: formData
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || "Gagal mengakhiri lembur");
            }
            setIsEndOvertimeCameraOpen(false);
            const nowIso = new Date().toISOString();
            queryClient.setQueryData(["/api/attendance/overtime/today"], (old: any) => {
                if (!old) return old;
                return { ...old, status: "completed", endTime: nowIso };
            });
            queryClient.setQueryData(["/api/employee/overtimes/my-spl"], (old: any[] | undefined) => {
                if (!Array.isArray(old)) return old;
                return old.map((ot: any) => ot.status === 'ongoing' ? { ...ot, status: "completed", endTime: nowIso } : ot);
            });
            toast({ title: "Laporan Selesai Lembur Terkirim!", description: "Sesi lembur Anda telah diakhiri dan diperbarui di daftar admin." });
            queryClient.invalidateQueries({ queryKey: ["/api/attendance/overtime/today"] });
            queryClient.invalidateQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            await queryClient.refetchQueries({ queryKey: ["/api/attendance/overtime/today"] });
            await queryClient.refetchQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            refetchOvertimeToday();
        } catch (err: any) {
            toast({ title: "Gagal Mengakhiri Lembur", description: err.message, variant: "destructive" });
        } finally {
            setIsSubmittingOvertime(false);
        }
    };

    const handleSaveMissedOvertime = async (overtimeId: number) => {
        try {
            const res = await fetch("/api/attendance/overtime/respond", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    overtimeId: overtimeId,
                    action: "mark_missed",
                    missedReason: "Batas waktu lembur terlewat oleh karyawan"
                })
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.message || "Gagal menyimpan riwayat lembur");
            }
            setIsSplNoticeModalOpen(false);
            queryClient.invalidateQueries({ queryKey: ["/api/attendance/overtime/today"] });
            queryClient.invalidateQueries({ queryKey: ["/api/employee/overtimes/my-spl"] });
            await refetchOvertimeToday();
            toast({
                title: "Tersimpan ke Riwayat Lembur",
                description: "Data penugasan lembur yang terlewat telah disimpan di riwayat lembur."
            });
        } catch (err: any) {
            toast({ title: "Gagal", description: err.message, variant: "destructive" });
        }
    };

    const lastOpenedOvertimeIdRef = useRef<number | null>(null);

    useEffect(() => {
        if (
            activeOvertimeToday &&
            typeof activeOvertimeToday === "object" &&
            !Array.isArray(activeOvertimeToday) &&
            activeOvertimeToday.id &&
            (activeOvertimeToday.employeeApproval === "pending" || !activeOvertimeToday.employeeApproval) &&
            activeOvertimeToday.employeeApproval !== "approved" &&
            activeOvertimeToday.employeeApproval !== "rejected"
        ) {
            setIsSplNoticeModalOpen(true);
        }
    }, [activeOvertimeToday]);



    // Generic Confirm Dialog (replaces native window.confirm to avoid PWA blank screen)
    const [confirmDialog, setConfirmDialog] = useState<{
        open: boolean;
        title: string;
        description: string;
        confirmLabel: string;
        confirmClass?: string;
        onConfirm: () => void;
    } | null>(null);

    const { data: backendShiftList, isLoading: isShiftsLoading } = useQuery<any[]>({
        queryKey: ["/api/shifts"],
    });

    // Default shift when none configured in DB
    const DEFAULT_SHIFT = { id: -1, name: "Shift Reguler", checkInTime: "08:00", checkOutTime: "17:00" };

    const hasDBShifts = !!(backendShiftList && backendShiftList.length > 0);
    const shiftList = hasDBShifts ? backendShiftList : [DEFAULT_SHIFT];

    // Push Notifications State
    const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unavailable'>(
        typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unavailable'
    );
    const [isSubscribing, setIsSubscribing] = useState(false);

    const subscribeToPush = async () => {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
            toast({ title: "Tidak Didukung", description: "Browser Anda tidak mendukung Web Push.", variant: "destructive" });
            return;
        }

        try {
            setIsSubscribing(true);
            const permission = await Notification.requestPermission();
            setPushPermission(permission);

            if (permission === 'granted') {
                const reg = await navigator.serviceWorker.register('/sw.js');

                // Fetch public key
                const keyRes = await fetch('/api/push/public-key');
                if (!keyRes.ok) throw new Error("Gagal mengambil kunci Notifikasi dari server");
                const { publicKey } = await keyRes.json();

                // Convert VAPID key
                const urlBase64ToUint8Array = (base64String: string) => {
                    const padding = '='.repeat((4 - base64String.length % 4) % 4);
                    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
                    const rawData = window.atob(base64);
                    const outputArray = new Uint8Array(rawData.length);
                    for (let i = 0; i < rawData.length; ++i) {
                        outputArray[i] = rawData.charCodeAt(i);
                    }
                    return outputArray;
                };

                const subscription = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(publicKey)
                });

                const saveRes = await fetch('/api/push/subscribe', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(subscription)
                });

                if (saveRes.ok) {
                    toast({ title: "Notifikasi Aktif!", description: "Anda akan menerima pengumuman dari Admin." });
                }
            } else {
                toast({ title: "Izin Ditolak", description: "Anda telah menolak izin notifikasi.", variant: "destructive" });
            }
        } catch (err: any) {
            console.error("Push Error", err);
            toast({ title: "Gagal Mengaktifkan Notifikasi", description: err.message, variant: "destructive" });
        } finally {
            setIsSubscribing(false);
        }
    };

    const [activeAction, setActiveAction] = useState<{
        fn: (data: any) => Promise<any>,
        successTitle: string,
        type: 'attendance' | 'permit'
    } | null>(null);

    const [isLateReasonModalOpen, setIsLateReasonModalOpen] = useState(false);
    const [expectedLateTime, setExpectedLateTime] = useState<string>("07:00");
    const [lateReasonData, setLateReasonData] = useState<{ reason: string, photo?: string } | null>(null);

    const [locationAddress, setLocationAddress] = useState<string>("");
    const [processingLocation, setProcessingLocation] = useState(false);
    const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);

    // ... (Keep existing getCoordinates logic)
    const lastLocationFetch = useRef<number>(0);
    const lastFetchResult = useRef<{ lat: number, lng: number, address: string, isFakeGps: boolean } | null>(null);

    const getCoordinates = async (force = false): Promise<{ lat: number, lng: number, address: string, isFakeGps: boolean }> => {
        const now = Date.now();
        // If we have a location fetched in the last 5 mins, reuse it unless forced
        if (!force && lastFetchResult.current && (now - lastLocationFetch.current < 300000)) {
            return lastFetchResult.current;
        }

        if (!navigator.geolocation) {
            throw new Error("Geolocation is not supported by your browser");
        }

        setProcessingLocation(true);
        try {
            const position = await new Promise<GeolocationPosition>((resolve, reject) => {
                navigator.geolocation.getCurrentPosition(resolve, reject, {
                    enableHighAccuracy: true,
                    timeout: 20000,
                    maximumAge: 0
                });
            });

            const { latitude, longitude } = position.coords;
            let address = `${latitude},${longitude}`;

            try {
                const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`);
                const data = await res.json();
                if (data && data.display_name) {
                    address = data.display_name;
                }
            } catch (e) {
                console.error("Reverse geocoding failed", e);
            }

            // Detection for Mock GPS (Best effort for Web)
            // 1. Check for 'mocked' property (Android/Chrome non-standard)
            // 2. Check for exactly 0 or 1 accuracy (standard in many mock apps)
            const isFakeGps = (position as any).mocked === true || position.coords.accuracy === 0 || position.coords.accuracy === 1;

            const result = { lat: latitude, lng: longitude, address, isFakeGps };
            setLocationAddress(address);
            lastLocationFetch.current = Date.now();
            lastFetchResult.current = result;
            return result;
        } catch (err: any) {
            if (err.code === 1) { // PERMISSION_DENIED
                const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
                if (isIOS) {
                    throw new Error("Akses lokasi ditolak. Buka Pengaturan iPhone -> Privasi -> Layanan Lokasi (Aktifkan), lalu pastikan Browser memiliki izin.");
                } else {
                    throw new Error("Akses lokasi ditolak. Silakan aktifkan izin lokasi di pengaturan browser atau HP Anda.");
                }
            } else if (err.code === 3) { // TIMEOUT
                throw new Error("Gagal mengambil lokasi (Timeout). Pastikan Anda berada di area terbuka dan koneksi internet stabil.");
            }
            throw err;
        } finally {
            setProcessingLocation(false);
        }
    };

    const handleError = (err: any) => {
        console.error(err);
        toast({
            title: "Gagal",
            description: err.message || "Terjadi kesalahan",
            variant: "destructive"
        });
    };

    const isWeekendWorkday = () => {
        const effective = new Date();
        if (effective.getHours() * 60 + effective.getMinutes() < 210) {
            effective.setDate(effective.getDate() - 1);
        }
        const dow = effective.getDay();
        return dow === 0 || dow === 6;
    };

    const startAttendanceFlow = async (actionFn: (data: any) => Promise<any>, successTitle: string, isClockIn = false) => {
        const shiftEnabled = config?.features?.shift !== false;
        const useDefaultShift = !hasDBShifts || !shiftEnabled;
        const weekendNow = isWeekendWorkday();
        const assignedShift = user?.shift && user.shift.trim() !== '' && user.shift.trim() !== '-' ? user.shift.trim() : null;

        if (isClockIn && sessionCount === 0 && weekendNow && assignedShift && !useDefaultShift) {
            const matched = shiftList?.find(s => s.name?.toLowerCase().trim() === assignedShift.toLowerCase());
            const chosenId = matched ? matched.id : -98;
            const chosenName = matched ? matched.name : assignedShift;
            setSelectedShiftId(chosenId);
            const wrappedClockIn = async (data: any) => actionFn({ ...data, shiftId: chosenId, shift: chosenName });
            setActiveAction({ fn: wrappedClockIn, successTitle, type: 'attendance' });
            if (pendingForgottenData?.pendingCheckout) {
                setPendingShiftAfterForgotten({ isLate: false, expectedTime: matched?.checkInTime || "08:00" });
                setIsForgottenCheckoutModalOpen(true);
                return;
            }
            setIsCameraOpen(true);
            return;
        }

        if (isClockIn && sessionCount === 0 && !useDefaultShift) {
            setActiveAction({ fn: actionFn, successTitle, type: 'attendance' });
            setIsShiftModalOpen(true);
            return;
        }

        let finalActionFn = actionFn;
        if (isClockIn) {
            if (useDefaultShift) {
                finalActionFn = async (data: any) => actionFn({ ...data, shiftId: DEFAULT_SHIFT.id, shift: DEFAULT_SHIFT.name });
            } else if (sessionCount > 0) {
                const initialShiftId = todaySessions && todaySessions.length > 0 ? (todaySessions[0] as any).shiftId : null;
                const initialShift = todaySessions && todaySessions.length > 0 ? (todaySessions[0] as any).shift : '-';
                finalActionFn = async (data: any) => actionFn({ ...data, shiftId: initialShiftId, shift: initialShift });
            }
        }

        setActiveAction({ fn: finalActionFn, successTitle, type: 'attendance' });

        if (isClockIn && useDefaultShift && sessionCount === 0) {
            setSelectedShiftId(DEFAULT_SHIFT.id);
            const now = new Date();
            const [sHour, sMinute] = DEFAULT_SHIFT.checkInTime.split(':').map(Number);
            let diff = (now.getHours() * 60 + now.getMinutes()) - (sHour * 60 + sMinute);
            if (diff > 12 * 60) diff -= 24 * 60;
            else if (diff < -12 * 60) diff += 24 * 60;
            const isLate = diff > 0;
            if (isLate) {
                setExpectedLateTime(DEFAULT_SHIFT.checkInTime);
                setIsLateReasonModalOpen(true);
                return;
            }
        }

        setIsCameraOpen(true);
    };

    const handleShiftSelect = (shiftId: number, shiftName: string) => {
        setSelectedShiftId(shiftId);
        setIsShiftModalOpen(false);

        const shiftData = shiftId === -99 ? { id: -99, name: shiftName, checkInTime: '00:00', checkOutTime: '00:00' } : shiftList?.find(s => s.id === shiftId);
        if (!shiftData) return;

        const now = new Date();
        const hour = now.getHours();
        const minute = now.getMinutes();
        const timeInMinutes = hour * 60 + minute;

        const [sHour, sMinute] = (shiftData?.checkInTime || "07:00").split(':').map(Number);
        let thresholdMinutes = sHour * 60 + sMinute;

        if (shiftId < 0 || !shiftData) {
            const sn = shiftName?.toLowerCase() || '';
            if (sn.includes('middle') || sn === 'shift 2') thresholdMinutes = 11 * 60; // 11:00
            else if (sn.includes('kasir long')) thresholdMinutes = 11 * 60; // 11:00
            else if (sn === 'shift 3') thresholdMinutes = 13 * 60; // 13:00
            else if (sn === 'shift 1' || sn.includes('long')) thresholdMinutes = 7 * 60; // 07:00
        }

        let diff = timeInMinutes - thresholdMinutes;
        if (diff > 12 * 60) diff -= 24 * 60;
        else if (diff < -12 * 60) diff += 24 * 60;
        const isLate = isWeekendWorkday() ? false : diff > 0;

        const wrappedClockIn = async (data: any) => {
            return clockIn({ ...data, shiftId, shift: shiftName });
        };

        if (activeAction) {
            setActiveAction({ ...activeAction, fn: wrappedClockIn });
        }

        if (pendingForgottenData?.pendingCheckout) {
            setPendingShiftAfterForgotten({ isLate, expectedTime: shiftData?.checkInTime || "07:00" });
            setIsForgottenCheckoutModalOpen(true);
            return;
        }

        if (isLate) {
            setExpectedLateTime(shiftData?.checkInTime || "07:00");
            setIsLateReasonModalOpen(true);
        } else {
            setIsCameraOpen(true);
        }
    };

    const handleLateReasonSubmit = (reason: string, photo?: string) => {
        setLateReasonData({ reason, photo });
        setIsLateReasonModalOpen(false);
        setIsCameraOpen(true);
    };

    const startPermitFlow = () => {
        setPermitOpen(true);
    };

    const handlePermitCameraTrigger = () => {
        setPermitOpen(false);
        setActiveAction({
            fn: async (data: any) => {
                return permit({
                    type: permitType,
                    notes: permitNote,
                    checkInPhoto: data?.checkInPhoto,
                    location: data?.location
                });
            },
            successTitle: permitType === "off" ? "Off Day Tercatat" : "Izin Diajukan",
            type: 'permit'
        });

        if (permitType === "off") {
            const offAction = async () => {
                const { address } = await getCoordinates(false);
                await permit({
                    type: 'off',
                    notes: permitNote || "Libur Bekerja",
                    checkInPhoto: null,
                    location: address
                });
            };

            toast({ title: "Memproses...", description: "Mencatat absensi libur anda." });
            offAction().then(() => {
                toast({ title: "Off Day Tercatat", description: "Selamat beristirahat!", className: "bg-primary/50 text-white" });
                setActiveAction(null);
            }).catch(err => {
                handleError(err);
                setActiveAction(null);
            });
        } else {
            setIsCameraOpen(true);
        }
    }

    const handlePermitUploadTrigger = () => {
        // Trigger file input to pick from gallery
        permitFileInputRef.current?.click();
    };

    const handlePermitFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setPermitOpen(false);
        toast({ title: "Memproses...", description: "Mengupload foto dan mencatat izin..." });
        try {
            const { address } = await getCoordinates(false);
            // Convert file to base64
            const base64 = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
            await permit({
                type: permitType,
                notes: permitNote,
                checkInPhoto: base64,
                location: address
            });
            toast({ title: "Berhasil", description: `${permitType === 'sick' ? 'Sakit' : 'Izin'} berhasil dicatat dengan foto.`, className: "bg-primary/50 text-white" });
        } catch (err) {
            handleError(err);
        } finally {
            // Reset file input
            if (permitFileInputRef.current) permitFileInputRef.current.value = "";
        }
    };

    const handlePhotoCaptured = async (photoData: string) => {
        if (!activeAction) return;

        try {
            const { address, isFakeGps } = await getCoordinates(false);
            const payload: any = {
                location: address,
                checkInPhoto: photoData,
                isFakeGps: isFakeGps
            };

            if (lateReasonData) {
                payload.lateReason = lateReasonData.reason;
                payload.lateReasonPhoto = lateReasonData.photo;
            }

            await activeAction.fn(payload);

            toast({
                title: activeAction.successTitle,
                description: `Lokasi: ${address}`,
                className: "bg-primary/50 text-white"
            });

            // Only close on success
            setIsCameraOpen(false);
            setActiveAction(null);
            // Clear shift selection after success
            setSelectedShiftId(null);
            setLateReasonData(null);

        } catch (err: any) {
            handleError(err);
            // Re-throw so the modal knows it failed
            throw err;
        }
    };

    // Clock Out Logic for Early Leave Check
    const handleClockOutClick = () => {
        const attDateStr = today?.date ? String(today.date).split("T")[0] : "";
        const attDow = attDateStr ? new Date(`${attDateStr}T12:00:00`).getDay() : -1;
        if (isWeekendWorkday() || attDow === 0 || attDow === 6) {
            startAttendanceFlow(clockOut, "Hati-hati di jalan");
            return;
        }
        // Logic: if current time < shift end time, warn user
        // We need to know shift end time. 
        // User prompt says: "jika tenaga kerja pulang sebelum jam nya beri peringatan... dan beri pilihan IZIN"
        // Since we don't track shift info in 'today' object fully (we just added it to schema), we might need to rely on assumptions or fetch it.
        // Let's assume standard 8 hours from clockIn or fixed times based on shift name if we can get it.
        // BUT 'today' object in 'useAttendance' might not have 'shift' field yet on frontend type.
        // We should check shared/schema.ts updates are reflected in frontend types (Drizzle types are inferred usually).

        // Let's assume we can access today.shift or infer it.
        // If we can't get it easily, we will just prompt "Apakah anda yakin pulang sekarang?" -> "Izin Pulang Cepat" or "Pulang Biasa".
        // But prompt asks specific warning. 

        // Since I just added 'shift' to schema, 'today' SHOULD have it if I refetched.
        // Let's check time.

        const now = new Date();
        const hour = now.getHours();
        const minute = now.getMinutes();
        const timeInMinutes = hour * 60 + minute;

        let isEarly = false;
        const currentShiftId = (today as any)?.shiftId;
        const currentShift = shiftList?.find((s: any) => s.id === currentShiftId) || (today as any);

        if (currentShift?.checkOutTime && currentShift?.name !== 'Shift 2 (Pramuniaga)') {
            const [eHour, eMinute] = currentShift.checkOutTime.split(':').map(Number);
            const endMinutes = eHour * 60 + eMinute;
            if (timeInMinutes < endMinutes) isEarly = true;
        } else if (currentShift?.name === 'Shift 2 (Pramuniaga)' || (today as any)?.shift === 'Shift 2 (Pramuniaga)') {
            // Flexible Shift 2 (Pramuniaga): 9 hours total from checkIn
            if (today?.checkIn) {
                const checkInDate = new Date(today.checkIn);
                const diffMs = now.getTime() - checkInDate.getTime();
                const diffHours = diffMs / (1000 * 60 * 60);
                if (diffHours < 9) isEarly = true;
            }
        } else {
            const sName = currentShift?.shift || currentShift?.name || '';
            if (sName === 'Shift 1' && hour < 17) isEarly = true;
            else if (sName === 'Shift 2 (Kasir)' && hour < 23) isEarly = true;
            else if (sName === 'Shift 3' && hour < 23) isEarly = true;
            else if (sName?.toLowerCase() === 'longshift' && hour < 23) isEarly = true;
        }

        if (isEarly) {
            setConfirmDialog({
                open: true,
                title: "Belum Waktunya Pulang",
                description: "Anda mau pulang lebih awal dari jadwal shift. Apakah Anda ingin mengajukan Izin Pulang Cepat?",
                confirmLabel: "Ajukan Izin",
                confirmClass: "bg-primary hover:bg-primary/90 text-white",
                onConfirm: () => {
                    setPermitType('permission');
                    setPermitNote("Pulang Cepat (Early Leave)");
                    setPermitOpen(true);
                }
            });
            return;
        }

        startAttendanceFlow(clockOut, "Hati-hati di jalan");
    };

    const isLoading = isPending || processingLocation;

    const hasCheckedIn = !!today?.checkIn;
    const hasCheckedOut = !!today?.checkOut;
    const isBreak = !!today?.breakStart && !today?.breakEnd;
    const hasBreakEnded = !!today?.breakEnd;
    const isBreakFeatureActive = config?.features?.break !== false;

    const getStatusText = () => {
        if (!today) return "Belum Absen";
        if (!today.checkIn) return "Belum Absen";   // record ada tapi belum check-in
        if (today.status === 'absent') return "Belum Absen";
        if (today.status === 'sick') return "Sakit";
        if (today.status === 'permission') return "Izin";
        if (today.status === 'off') return "Libur";
        if (today.status === 'late') return "Telat";
        if (today.status === 'present') return "Hadir";
        if (today.checkOut) return "Absensi Selesai";
        if (isBreak) return "Sedang Istirahat";
        if (hasBreakEnded) return "Waktunya Pulang";
        return "Sedang Bekerja";
    };

    const handleResumeWork = () => {
        setConfirmDialog({
            open: true,
            title: "Lanjut Bekerja?",
            description: "Sistem akan membuka sesi absen masuk baru untuk hari ini.",
            confirmLabel: "Ya, Lanjut Kerja",
            confirmClass: "bg-blue-600 hover:bg-blue-700 text-white",
            onConfirm: async () => {
                try {
                    await resume();
                    toast({ title: "Selamat Bekerja Kembali", description: "Sesi Anda telah diaktifkan kembali." });
                } catch (err: any) {
                    handleError(err);
                }
            }
        });
    };

    const renderMainButton = () => {
        // --- PERMIT / SICK / OFF STATE ---
        if (today?.status === 'sick' || today?.status === 'permission' || today?.status === 'off') {
            const permitLabel = today.status === 'sick' ? 'Sakit' : today.status === 'off' ? 'Libur' : 'Izin';
            const permitColor = today.status === 'sick' ? 'blue' : today.status === 'off' ? 'gray' : 'purple';
            return (
                <div className="flex flex-col gap-3 w-full">
                    {/* Info card */}
                    <div className={`rounded-2xl p-4 bg-${permitColor}-50 border border-${permitColor}-200 flex items-start gap-3`}>
                        <span className={`text-${permitColor}-500 mt-0.5`}>
                            {today.status === 'sick' ? <Stethoscope className="w-6 h-6" /> : today.status === 'off' ? <Umbrella className="w-6 h-6" /> : <FileText className="w-6 h-6" />}
                        </span>
                        <div>
                            <p className={`text-xs font-bold text-${permitColor}-700 uppercase tracking-wide`}>
                                Status: {permitLabel}
                            </p>
                            <p className={`text-sm text-${permitColor}-600 font-medium mt-0.5`}>
                                {today.notes || `Absensi ${permitLabel} hari ini sudah tercatat.`}
                            </p>
                        </div>
                    </div>
                </div>
            );
        }

        // --- SESSION COMPLETE (normal clock-out) ---
        if (today?.checkOut) {
            return (
                <Button
                    disabled
                    className="w-full h-14 font-bold rounded-xl shadow-md bg-gray-100 text-gray-500 border border-gray-200 text-base"
                >
                    <CheckCircle2 className="mr-2 h-5 w-5 text-emerald-500" />
                    Sudah Absen Pulang Hari Ini
                </Button>
            );
        }

        // --- NOT YET CLOCKED IN ---
        if (!hasCheckedIn) {
            return (
                <Button
                    onClick={() => startAttendanceFlow(clockIn, "Berhasil Absen Masuk", true)}
                    disabled={isLoading}
                    className="w-full h-14 rounded-xl bg-gradient-to-r from-primary to-primary/90 hover:from-primary hover:to-primary/80 text-white font-bold shadow-primary/20 shadow-lg text-lg"
                >
                    {isLoading ? <Loader2 className="animate-spin mr-2" /> : (
                        <>
                            <Camera className="mr-2 h-5 w-5" />
                            Absen Masuk
                        </>
                    )}
                </Button>
            );
        }

        // --- IN PROGRESS: waiting for break start or clock out (if break feature active & not on break & not break ended) ---
        if (isBreakFeatureActive && !isBreak && !hasBreakEnded) {
            return (
                <div className="flex flex-col gap-3 w-full">
                    <Button
                        onClick={() => startAttendanceFlow(breakStart, "Selamat Istirahat")}
                        disabled={isLoading}
                        className="w-full h-14 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white font-semibold shadow-blue-200 shadow-lg text-lg"
                    >
                        {isLoading ? <Loader2 className="animate-spin mr-2" /> : (
                            <>
                                <Coffee className="mr-2 h-5 w-5" />
                                Mulai Istirahat
                            </>
                        )}
                    </Button>
                    <Button
                        onClick={handleClockOutClick}
                        disabled={isLoading}
                        className="w-full h-14 rounded-xl bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-600 hover:to-rose-700 text-white font-bold shadow-red-200 shadow-lg text-lg"
                    >
                        {isLoading ? <Loader2 className="animate-spin mr-2" /> : (
                            <>
                                <LogOut className="mr-2 h-5 w-5" />
                                Absen Pulang
                            </>
                        )}
                    </Button>
                </div>
            );
        }

        // --- IN BREAK: waiting for break end ---
        if (isBreakFeatureActive && isBreak && !hasBreakEnded) {
            return (
                <Button
                    onClick={() => startAttendanceFlow(breakEnd, "Selamat Bekerja Kembali")}
                    disabled={isLoading}
                    className="w-full h-14 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-semibold shadow-emerald-200 shadow-lg text-lg"
                >
                    {isLoading ? <Loader2 className="animate-spin mr-2" /> : (
                        <>
                            <Camera className="mr-2 h-5 w-5" />
                            Selesai Istirahat
                        </>
                    )}
                </Button>
            );
        }

        // --- READY TO CLOCK OUT (If break feature is active and break has ended, or break feature is inactive) ---
        if (hasCheckedIn && (!isBreakFeatureActive || hasBreakEnded) && !hasCheckedOut) {
            return (
                <Button
                    onClick={handleClockOutClick}
                    disabled={isLoading}
                    className="w-full h-14 rounded-xl bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-600 hover:to-rose-700 text-white font-bold shadow-red-200 shadow-lg text-lg"
                >
                    {isLoading ? <Loader2 className="animate-spin mr-2" /> : (
                        <>
                            <LogOut className="mr-2 h-5 w-5" />
                            Absen Pulang
                        </>
                    )}
                </Button>
            );
        }
    };

    // Fetch location when camera opens or on mount per user request
    useEffect(() => {
        getCoordinates().catch(console.error);
    }, []);

    useEffect(() => {
        if (isCameraOpen) {
            getCoordinates().catch(console.error);
        }
    }, [isCameraOpen]);

    return (
        <div className="min-h-screen bg-gray-50 pb-24">
            {/* Late Reason Modal */}
            <LateReasonModal
                isOpen={isLateReasonModalOpen}
                onClose={() => setIsLateReasonModalOpen(false)}
                onSubmit={handleLateReasonSubmit}
                expectedTime={expectedLateTime}
            />

            {/* Camera Modal */}
            <CameraModal
                open={isCameraOpen}
                onCapture={handlePhotoCaptured}
                onClose={() => setIsCameraOpen(false)}
                locationAddress={locationAddress}
            />

            {/* Camera Modal - Mulai Lembur */}
            <CameraModal
                open={isStartOvertimeCameraOpen}
                onCapture={(photoDataUrl) => {
                    setStartOvertimePhoto(photoDataUrl);
                    setIsStartOvertimeCameraOpen(false);
                    handleStartOvertimeCaptured(photoDataUrl);
                }}
                onClose={() => setIsStartOvertimeCameraOpen(false)}
                locationAddress={locationAddress}
                allowCaption={false}
            />

            {/* Camera Modal - Selesai Lembur */}
            <CameraModal
                open={isEndOvertimeCameraOpen}
                onCapture={(photoDataUrl) => {
                    setEndOvertimePhoto(photoDataUrl);
                    setIsEndOvertimeCameraOpen(false);
                    handleEndOvertimeCaptured(photoDataUrl);
                }}
                onClose={() => setIsEndOvertimeCameraOpen(false)}
                locationAddress={locationAddress}
                allowCaption={false}
            />

            {/* Alert Confirmation - Mulai Lembur */}
            <AlertDialog open={isStartOvertimeConfirmOpen} onOpenChange={setIsStartOvertimeConfirmOpen}>
                <AlertDialogContent className="rounded-3xl max-w-sm md:max-w-md bg-white p-6 shadow-2xl">
                    <AlertDialogHeader>
                        <div className="mx-auto w-12 h-12 rounded-full bg-orange-100 flex items-center justify-center mb-2">
                            <Clock className="w-6 h-6 text-orange-600" />
                        </div>
                        <AlertDialogTitle className="text-center text-lg font-black text-gray-900">
                            Konfirmasi Mulai Lembur
                        </AlertDialogTitle>
                        <AlertDialogDescription className="text-center text-xs text-gray-600">
                            Apakah Anda yakin ingin memulai lembur sekarang pukul <strong className="text-orange-700 font-bold">{format(new Date(), "HH:mm")} WIB</strong>?
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="grid grid-cols-2 gap-3 pt-2">
                        <AlertDialogCancel className="h-11 rounded-xl text-xs font-semibold border-gray-200">
                            Batal
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setIsStartOvertimeConfirmOpen(false);
                                setIsStartOvertimeCameraOpen(true);
                            }}
                            className="h-11 rounded-xl text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white shadow-md shadow-orange-200"
                        >
                            Ya, Mulai Sekarang
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Shift Modal added back */}
            <ShiftModal
                open={isShiftModalOpen}
                shifts={shiftList || []}
                isLoading={isShiftsLoading}
                userShift={user?.shift}
                isWeekend={isWeekendWorkday()}
                onSelect={handleShiftSelect}
                onClose={() => setIsShiftModalOpen(false)}
            />

            <CompanyHeader />

            <main className="px-4 -mt-8 max-w-lg mx-auto space-y-6">

                {/* Push Notification Banner */}
                {pushPermission !== 'granted' && pushPermission !== 'unavailable' && (
                    <motion.div
                        initial={{ y: 20, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        className="bg-white border border-blue-200 rounded-2xl p-4 flex flex-col gap-3 shadow-xl z-20 relative"
                    >
                        <div>
                            <h3 className="text-blue-800 font-bold text-sm">Aktifkan Notifikasi Pengumuman</h3>
                            <p className="text-blue-600 text-xs mt-0.5">Agar Anda tidak ketinggalan info penting dari Admin meskipun aplikasi ditutup.</p>
                        </div>
                        <Button
                            onClick={subscribeToPush}
                            disabled={isSubscribing}
                            className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-xl h-10 text-sm font-semibold"
                        >
                            {isSubscribing ? <Loader2 className="animate-spin w-4 h-4 mr-2" /> : null}
                            {isSubscribing ? 'Mengaktifkan...' : 'Izinkan Notifikasi'}
                        </Button>
                    </motion.div>
                )}

                {/* User Card */}
                <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    className="bg-white rounded-3xl p-5 shadow-xl shadow-black/5 border border-primary/10 flex items-center justify-between relative overflow-hidden"
                >
                    <div className="space-y-1.5 z-10">
                        <h2 className="text-lg font-bold text-gray-800">{toTitleCase(user?.fullName)}</h2>
                        <div className="text-xs text-gray-500 space-y-0.5">
                            <p>NIK: <span className="font-semibold text-gray-700">{user?.username}</span></p>
                            <p>Cabang: <span className="font-semibold text-gray-700">{toTitleCase(user?.branch) || '-'}</span></p>
                            <p>Jabatan: <span className="font-semibold text-gray-700">{toTitleCase(user?.position) || '-'}</span></p>
                            {config?.features?.shift !== false && (
                                <p>Shift: <span className="font-bold text-primary">
                                    {(() => {
                                        const baseShift = (todaySessions && todaySessions.length > 0) ? (todaySessions[0] as any).shift : (shiftList?.find(s => s.id === selectedShiftId)?.name);
                                        if (!baseShift) return 'Belum Absen Masuk';
                                        const formattedShift = toTitleCase(baseShift);
                                        return formattedShift;
                                    })()}
                                </span></p>
                            )}
                            {config?.features?.shift === false && (
                                <p>Jam Kerja: <span className="font-semibold text-gray-700">08:00 – 17:00</span></p>
                            )}
                        </div>
                    </div>
                    <div className="z-10">
                        <div className="w-20 h-20 rounded-xl bg-gray-100 border-2 border-white shadow-md overflow-hidden">
                            {user?.photoUrl ? (
                                <img src={getPhotoUrl(user.photoUrl)} alt="User" className="w-full h-full object-cover" />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center bg-primary/10 text-primary font-bold text-2xl">
                                    {user?.fullName?.charAt(0)}
                                </div>
                            )}
                        </div>
                    </div>
                </motion.div>

                {/* Section Surat Perintah Lembur (SPL) Di Bawah Data Nama Karyawan */}
                {(() => {
                    const activeHomeSplList = mySplList?.filter((spl: any) => 
                        !checkIsOvertimePast(spl.date || spl.overtimeDate || spl.startTime, spl.endTime) ||
                        spl.status === 'ongoing'
                    ) || [];

                    if (activeHomeSplList.length === 0) return null;

                    return (
                        <motion.div
                            initial={{ y: 20, opacity: 0 }}
                            animate={{ y: 0, opacity: 1 }}
                            className="bg-white rounded-3xl p-5 shadow-xl shadow-orange-500/5 border border-orange-200/80 space-y-3"
                        >
                            <div className="flex items-center justify-between border-b border-orange-100 pb-2">
                                <h3 className="text-sm font-black text-gray-900 flex items-center gap-2">
                                    <FileText className="w-4 h-4 text-orange-600" />
                                    Surat Perintah Lembur (SPL)
                                </h3>
                                <span className="text-[10px] font-bold text-orange-700 bg-orange-50 px-2.5 py-0.5 rounded-full border border-orange-200">
                                    {activeHomeSplList.length} Penugasan Aktif
                                </span>
                            </div>

                            <div className="space-y-3">
                                {activeHomeSplList.map((spl: any) => {
                                const dateStr = safeFormatDate(spl.date, "EEEE, dd MMMM yyyy");
                                const startTimeStr = spl.startTime ? (spl.startTime.length === 5 ? spl.startTime : safeFormatDate(spl.startTime, "HH:mm")) : "-";
                                const endTimeStr = spl.endTime ? (spl.endTime.length === 5 ? spl.endTime : safeFormatDate(spl.endTime, "HH:mm")) : "-";

                                const isPast = checkIsOvertimePast(spl.date || spl.overtimeDate || spl.startTime, spl.endTime) && spl.status !== 'completed' && spl.status !== 'ongoing';

                                return (
                                    <div key={spl.id} className={`rounded-2xl p-4 border space-y-2 ${isPast ? 'bg-red-50/50 border-red-200' : 'bg-orange-50/40 border-orange-100'}`}>
                                        <div className="flex items-center justify-between">
                                            <span className="font-extrabold text-xs text-orange-950">{toTitleCase(dateStr)}</span>
                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                                isPast ? 'bg-red-100 text-red-800' :
                                                spl.employeeApproval === 'approved' ? 'bg-emerald-100 text-emerald-800' :
                                                spl.employeeApproval === 'rejected' ? 'bg-red-100 text-red-800' :
                                                'bg-amber-100 text-amber-800'
                                            }`}>
                                                {isPast ? 'Melewatkan Lembur' : spl.employeeApproval === 'approved' ? 'Disetujui' : spl.employeeApproval === 'rejected' ? 'Ditolak' : 'Menunggu'}
                                            </span>
                                        </div>

                                        <p className="text-xs font-bold text-gray-800">
                                            Waktu Lembur: <span className="text-orange-700 font-black">{startTimeStr} – {endTimeStr} WIB</span>
                                        </p>

                                        {spl.description && (
                                            <p className="text-[11px] text-gray-700 italic bg-white p-2.5 rounded-xl border border-orange-100">
                                                "{spl.description}"
                                            </p>
                                        )}

                                        {isPast ? (
                                            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 space-y-2">
                                                <div className="flex items-center gap-1.5 font-black text-xs text-amber-800 uppercase tracking-wide">
                                                    <AlertTriangle className="w-4 h-4 text-amber-600 animate-bounce" />
                                                    Peringatan: Lembur Telah Terlewat
                                                </div>
                                                <p className="text-xs text-amber-900 font-medium leading-relaxed">
                                                    Penugasan lembur tanggal <strong className="underline">{toTitleCase(dateStr)}</strong> pukul <strong className="underline">{startTimeStr} – {endTimeStr} WIB</strong> telah melewati batas waktu.
                                                </p>
                                                <div className="grid grid-cols-2 gap-2 pt-1">
                                                    <Button
                                                        type="button"
                                                        onClick={() => setIsSplNoticeModalOpen(true)}
                                                        className="h-9 rounded-xl bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 font-bold text-xs"
                                                    >
                                                        Buka Form SPL
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        onClick={() => handleSaveMissedOvertime(spl.id)}
                                                        className="h-9 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs"
                                                    >
                                                        Simpan ke Riwayat
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                {spl.status === "ongoing" && spl.startTime && (
                                                    <LiveOvertimeTimer startTime={spl.startTime} />
                                                )}

                                                <div className="grid grid-cols-1 gap-2 mt-2">
                                                    {/* Tombol Mulai Lembur jika sudah Disetujui & Belum Berjalan */}
                                                    {spl.employeeApproval === 'approved' && spl.status !== 'ongoing' && spl.status !== 'completed' && (
                                                        <Button
                                                            type="button"
                                                            onClick={() => {
                                                                const isBefore = checkIsBeforeStartTime(spl.date || spl.overtimeDate, spl.startTime);
                                                                const startTimeStr = spl.startTime ? (spl.startTime.length === 5 ? spl.startTime : safeFormatDate(spl.startTime, "HH:mm")) : "-";

                                                                const executeStart = () => {
                                                                    setStartOvertimeNotes(spl.description || "");
                                                                    setStartOvertimePhoto(null);
                                                                    setIsStartOvertimeReportOpen(true);
                                                                };

                                                                if (isBefore) {
                                                                    setConfirmDialog({
                                                                        open: true,
                                                                        title: "Ingin Memulai Lembur Sekarang?",
                                                                        description: `Jam penugasan lembur Anda dijadwalkan pukul ${startTimeStr} WIB. Apakah Anda yakin ingin memulai lembur sekarang?`,
                                                                        confirmLabel: "Ya, Mulai Lembur Sekarang",
                                                                        confirmClass: "bg-emerald-600 hover:bg-emerald-700 text-white font-bold",
                                                                        onConfirm: executeStart
                                                                    });
                                                                } else {
                                                                    executeStart();
                                                                }
                                                            }}
                                                            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs gap-2 shadow-lg shadow-emerald-600/30 animate-pulse"
                                                        >
                                                            <Play className="w-4 h-4 fill-white" /> Mulai Lembur Sekarang
                                                        </Button>
                                                    )}

                                                    {/* Tombol Selesai Lembur jika Sedang Berjalan */}
                                                    {spl.status === 'ongoing' && (
                                                        <Button
                                                            type="button"
                                                            onClick={() => {
                                                                setEndOvertimeNotes("Selesai melaksanakan penugasan lembur");
                                                                setEndOvertimePhoto(null);
                                                                setIsEndOvertimeReportOpen(true);
                                                            }}
                                                            className="w-full h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-xs gap-2 shadow-lg shadow-red-600/30"
                                                        >
                                                            <CheckCircle2 className="w-4 h-4" /> Selesai Lembur
                                                        </Button>
                                                    )}

                                                    {(spl.splDocumentUrl || spl.fileUrl) && (
                                                        <Button
                                                            type="button"
                                                            onClick={() => {
                                                                const targetUrl = spl.splDocumentUrl || spl.fileUrl;
                                                                const printUrl = targetUrl.includes('?') ? `${targetUrl}&print=1` : `${targetUrl}?print=1`;
                                                                window.open(printUrl, "_blank");
                                                            }}
                                                            className="w-full h-10 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs gap-2 shadow-md shadow-orange-200"
                                                        >
                                                            <Download className="w-4 h-4" /> Unduh Surat SPL (PDF)
                                                        </Button>
                                                    )}

                                                    {/* Tombol Lihat Form Lembur HANYA jika persetujuan MASIH pending */}
                                                    {activeOvertimeToday && activeOvertimeToday.id === spl.id && spl.employeeApproval === 'pending' && (
                                                        <Button
                                                            type="button"
                                                            onClick={() => setIsSplNoticeModalOpen(true)}
                                                            className="w-full h-10 rounded-xl bg-primary hover:bg-primary/90 text-white font-bold text-xs gap-2 shadow-md shadow-primary/20"
                                                        >
                                                            <FileText className="w-4 h-4" /> Lihat Form Lembur
                                                        </Button>
                                                    )}
                                                </div>
                                            </>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </motion.div>
                );
            })()}



                {/* Timer */}
                <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.1 }}
                    className="flex flex-col items-center justify-center bg-primary/5 py-4 rounded-3xl"
                >
                    <DigitalClock />

                    <div className="mt-4 flex flex-col items-center">
                        <p className="text-gray-400 text-xs font-medium uppercase tracking-wider mb-1">Status Hari Ini</p>
                        <div className="flex items-center gap-2">
                            <span className={`text-2xl font-bold ${getStatusText() === 'Telat' ? 'text-red-600' : 'text-primary'}`}>
                                {getStatusText()}
                            </span>
                            {today?.status === 'late' && <span className="bg-red-500 text-white text-[10px] px-2 py-0.5 rounded-full animate-pulse">TELAT</span>}
                        </div>
                        {locationAddress && (
                            <p className="text-[10px] text-gray-400 mt-2 flex items-center justify-center gap-1 max-w-[200px] text-center">
                                <MapPin className="w-3 h-3 flex-shrink-0" /> {locationAddress}
                            </p>
                        )}
                    </div>

                    {/* Work Timer / Break Timer - Show if checked in and not checked out */}
                    {hasCheckedIn && !hasCheckedOut && (
                        <div className="mt-4 flex flex-col items-center">
                            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-2 flex items-center gap-1.5">
                                {isBreak ? <Timer className="w-3.5 h-3.5" /> : <Zap className="w-3.5 h-3.5" />}
                                {isBreak ? "Durasi Istirahat" : "Durasi Kerja"}
                            </p>
                            <WorkTimer
                                startTime={new Date(isBreak ? today!.breakStart! : today!.checkIn!)}
                            />
                        </div>
                    )}
                </motion.div>

                {/* Controls */}
                <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.2 }}
                    className="space-y-4"
                >
                    <div className="flex flex-col gap-3 w-full max-w-sm mx-auto">
                        {renderMainButton()}

                        <div className="grid grid-cols-3 gap-2 mt-2">
                            <Button
                                variant="outline"
                                disabled={!!today?.checkOut || today?.status === 'sick' || today?.status === 'permission' || today?.status === 'off'}
                                onClick={() => {
                                    setPermitType('sick');
                                    setPermitNote("");
                                    setPermitOpen(true);
                                }}
                                className="h-14 rounded-xl border-blue-100 hover:bg-blue-50 text-blue-700 bg-white"
                            >
                                <div className="flex flex-col items-center gap-0.5">
                                    <span className="font-bold text-sm">Sakit</span>
                                </div>
                            </Button>
                            <Button
                                variant="outline"
                                disabled={!!today?.checkOut || today?.status === 'sick' || today?.status === 'permission' || today?.status === 'off'}
                                onClick={() => {
                                    setPermitType('permission');
                                    setPermitNote("");
                                    setPermitOpen(true);
                                }}
                                className="h-14 rounded-xl border-purple-100 hover:bg-purple-50 text-purple-700 bg-white"
                            >
                                <div className="flex flex-col items-center gap-0.5">
                                    <span className="font-bold text-sm">Izin</span>
                                </div>
                            </Button>
                            <Button
                                variant="outline"
                                disabled={!!today?.checkOut || today?.status === 'sick' || today?.status === 'permission' || today?.status === 'off' || hasCheckedIn}
                                onClick={() => setIsOffDayOpen(true)}
                                className="h-14 rounded-xl border-gray-200 hover:bg-gray-100 text-gray-700 bg-white"
                            >
                                <div className="flex flex-col items-center gap-0.5">
                                    <span className="font-bold text-sm">Libur</span>
                                </div>
                            </Button>
                        </div>
                    </div>
                </motion.div>

                {/* Today Summary */}
                <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.3 }}
                    className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 space-y-4"
                >
                    <h4 className="font-bold text-gray-800 border-b pb-2">Riwayat Hari Ini</h4>

                    {/* ⚠️ Warning: Sedang istirahat belum selesai */}
                    {isBreakFeatureActive && isBreak && !hasBreakEnded && (
                        <div className="flex items-start gap-3 bg-blue-50 border border-blue-200 rounded-xl p-3">
                            <Timer className="text-blue-500 w-5 h-5 mt-0.5" />
                            <div>
                                <p className="text-xs font-bold text-blue-700 uppercase tracking-wide">Sedang Istirahat</p>
                                <p className="text-sm text-blue-600 font-medium mt-0.5">Jangan lupa tekan <strong>Selesai Istirahat</strong> saat kembali bekerja!</p>
                            </div>
                        </div>
                    )}

                    {/* ⚠️ Warning: Sudah check-in & selesai istirahat (atau istirahat dinonaktifkan), belum absen pulang */}
                    {hasCheckedIn && (!isBreakFeatureActive || hasBreakEnded) && !hasCheckedOut && (
                        <div className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl p-3">
                            <Bell className="text-red-500 w-5 h-5 mt-0.5" />
                            <div>
                                <p className="text-xs font-bold text-red-700 uppercase tracking-wide">Jangan Lupa Absen Pulang!</p>
                                <p className="text-sm text-red-600 font-medium mt-0.5">Tekan <strong>Absen Pulang</strong> sebelum meninggalkan tempat kerja agar jam kerja tercatat.</p>
                            </div>
                        </div>
                    )}

                    {/* ⚠️ Warning: Sudah check-in, belum mulai istirahat, belum pulang (hanya tampil jika fitur istirahat aktif) */}
                    {isBreakFeatureActive && hasCheckedIn && !isBreak && !hasBreakEnded && !hasCheckedOut && (
                        <div className="flex items-start gap-3 bg-blue-50 border border-blue-200 rounded-xl p-3">
                            <Info className="text-blue-500 w-5 h-5 mt-0.5" />
                            <div>
                                <p className="text-xs font-bold text-blue-700 uppercase tracking-wide">Sedang Bekerja</p>
                                <p className="text-sm text-blue-600 font-medium mt-0.5">Jika ingin istirahat tekan <strong>Mulai Istirahat</strong>. Jangan lupa <strong>Absen Pulang</strong> saat selesai bekerja.</p>
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-y-4">
                        <div>
                            <p className="text-gray-400 text-xs font-medium">Masuk</p>
                            <p className="font-mono font-bold text-gray-800">
                                {today?.checkIn ? safeFormatDate(today.checkIn, "HH:mm") : "--:--"}
                            </p>
                        </div>
                        <div>
                            <p className="text-gray-400 text-xs font-medium">Pulang</p>
                            {today?.checkOut ? (
                                <div className="flex flex-col leading-tight">
                                    <p className={`font-mono font-bold ${today.notes && /lupa absen pulang/i.test(today.notes) ? 'text-gray-500' : 'text-gray-800'}`}>
                                        {safeFormatDate(today.checkOut, "HH:mm")}
                                    </p>
                                    {today.notes && /lupa absen pulang/i.test(today.notes) && (
                                        <span className="text-[9px] font-bold text-gray-400 leading-tight">Lupa Absen Pulang</span>
                                    )}
                                </div>
                            ) : today?.checkIn ? (
                                (() => {
                                    const todayDate = today?.date ? new Date(today.date) : new Date();
                                    const now = new Date();
                                    const isPastDay = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate()).getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
                                    return isPastDay ? (
                                        <p className="text-[10px] font-bold text-rose-600 leading-tight mt-0.5">Tidak Absen<br />Pulang</p>
                                    ) : (
                                        <p className="text-[10px] font-bold text-amber-600 leading-tight mt-0.5">Belum Absen<br />Pulang</p>
                                    );
                                })()
                            ) : (
                                <p className="font-mono font-bold text-gray-800">--:--</p>
                            )}
                        </div>
                        <div>
                            <p className="text-gray-400 text-xs font-medium">Mulai Istirahat</p>
                            <p className="font-mono font-bold text-gray-800">
                                {today?.breakStart ? safeFormatDate(today.breakStart, "HH:mm") : "--:--"}
                            </p>
                        </div>
                        <div>
                            <p className="text-gray-400 text-xs font-medium">Total Istirahat</p>
                            <p className="font-mono font-bold text-gray-800 italic text-[10px]">
                                {today?.breakStart && today?.breakEnd ? "Selesai" : "--:--"}
                            </p>
                        </div>
                    </div>

                    {today?.notes && (
                        <div className="mt-2 p-3 bg-gray-50 rounded-xl border border-gray-100">
                            <p className="text-[10px] text-gray-400 font-bold uppercase mb-1">Keterangan:</p>
                            <p className="text-xs text-gray-600 line-clamp-3">{today.notes}</p>
                        </div>
                    )}

                    {(today as any)?.lateReason && (
                        <div className="mt-2 p-3 bg-red-50 rounded-xl border border-red-100/50">
                            <p className="text-[10px] text-red-500 font-bold uppercase mb-1">Alasan Terlambat:</p>
                            <p className="text-xs text-red-800 font-medium italic">"{(today as any).lateReason}"</p>
                            {(today as any).lateReasonPhoto && (
                                <div
                                    className="mt-2 aspect-video rounded-xl overflow-hidden border border-red-200 cursor-pointer relative group"
                                    onClick={() => setSelectedPhoto(getPhotoUrl((today as any).lateReasonPhoto))}
                                >
                                    <img
                                        src={getPhotoUrl((today as any).lateReasonPhoto)}
                                        alt="Bukti Telat"
                                        className="w-full h-full object-cover transition-transform group-hover:scale-105"
                                    />
                                    <div className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                        <Camera className="text-white h-6 w-6" />
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Completed Sessions Summary */}
                    {completedSessions.length > 0 && (
                        <div className="mt-3 border-t pt-3 space-y-2">
                            <p className="text-[10px] text-gray-400 font-bold uppercase">Sesi Selesai</p>
                            {completedSessions.map((s: any, i: number) => (
                                <div key={s.id} className="flex justify-between items-center text-xs bg-gray-50 rounded-lg px-3 py-2">
                                    <span className="font-semibold text-gray-600">Sesi {s.sessionNumber}</span>
                                    <span className="font-mono text-gray-500">
                                        {s.checkIn ? safeFormatDate(s.checkIn, "HH:mm") : "--:--"}
                                        {" → "}
                                        {s.checkOut ? safeFormatDate(s.checkOut, "HH:mm") : "--:--"}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </motion.div>
            </main>

            {/* Photo Viewer Dialog */}
            <Dialog open={!!selectedPhoto} onOpenChange={(val) => !val && setSelectedPhoto(null)}>
                <DialogContent className="max-w-md p-0 overflow-hidden rounded-3xl border-none bg-black">
                    <DialogHeader className="sr-only">
                        <DialogTitle>Lihat Foto</DialogTitle>
                        <DialogDescription>Tampilan detail foto bukti.</DialogDescription>
                    </DialogHeader>
                    <div className="relative aspect-[3/4] sm:aspect-square flex items-center justify-center">
                        <img
                            src={selectedPhoto || ""}
                            alt="Bukti"
                            className="w-full h-full object-contain"
                            onError={(e) => {
                                const target = e.target as HTMLImageElement;
                                if (selectedPhoto && !selectedPhoto.includes('base64') && selectedPhoto.length > 100) {
                                    target.src = selectedPhoto;
                                }
                            }}
                        />
                        <Button
                            variant="ghost"
                            size="icon"
                            className="absolute top-4 right-4 rounded-full bg-black/50 text-white hover:bg-black/70 backdrop-blur-md"
                            onClick={() => setSelectedPhoto(null)}
                        >
                            <X className="h-5 w-5" />
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Generic Confirm Dialog — replaces window.confirm() for PWA safety */}
            <Dialog
                open={!!confirmDialog?.open}
                onOpenChange={(val) => !val && setConfirmDialog(null)}
            >
                <DialogContent className="rounded-3xl max-w-xs md:max-w-sm p-6">
                    <DialogHeader>
                        <div className="mx-auto w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mb-3">
                            <X className="w-7 h-7 text-red-600" />
                        </div>
                        <DialogTitle className="text-center text-lg font-bold">
                            {confirmDialog?.title}
                        </DialogTitle>
                        <DialogDescription className="text-center text-sm text-muted-foreground pt-1">
                            {confirmDialog?.description}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid grid-cols-1 gap-3 mt-4">
                        <Button
                            className={`w-full h-12 rounded-2xl font-bold ${confirmDialog?.confirmClass || 'bg-primary hover:bg-primary/90 text-white'}`}
                            onClick={() => {
                                const cb = confirmDialog?.onConfirm;
                                setConfirmDialog(null);
                                cb?.();
                            }}
                        >
                            {confirmDialog?.confirmLabel || "Ya"}
                        </Button>
                        <Button
                            variant="ghost"
                            className="w-full h-12 text-gray-400"
                            onClick={() => setConfirmDialog(null)}
                        >
                            Batalkan
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Modal Peringatan Anda Melewatkan Lembur */}
            <Dialog open={!!pendingMissedData?.pendingMissed} onOpenChange={() => {}}>
                <DialogContent className="rounded-3xl max-w-sm md:max-w-md bg-white p-6 shadow-2xl [&>button]:hidden">
                    <DialogHeader>
                        <div className="mx-auto w-14 h-14 rounded-full bg-amber-100 flex items-center justify-center mb-3">
                            <AlertTriangle className="w-7 h-7 text-amber-600" />
                        </div>
                        <DialogTitle className="text-center text-xl font-black text-gray-900">
                            Anda Melewatkan Lembur
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-gray-600 pt-1 leading-relaxed">
                            Sesi lembur Anda pada tanggal{" "}
                            <strong className="text-gray-900 font-bold">
                                {safeFormatDate(pendingMissedData?.pendingMissed?.date, "EEEE, d MMMM yyyy")}
                            </strong>{" "}
                            telah diselesaikan secara otomatis oleh sistem karena belum mengakhiri atau belum mengunggah bukti akhir lembur.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleSubmitMissedReason} className="space-y-4 pt-3">
                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-700 block">
                                Alasan / Keterangan Melewatkan Lembur <span className="text-red-500">*</span>
                            </label>
                            <Textarea
                                required
                                rows={3}
                                placeholder="Contoh: HP kehabisan baterai / mati lampu / lupa absen akhir..."
                                value={missedReasonText}
                                onChange={(e) => setMissedReasonText(e.target.value)}
                                className="rounded-2xl border-gray-200 text-xs focus:border-amber-500 focus:ring-amber-500"
                            />
                        </div>
                        <Button
                            type="submit"
                            disabled={isSubmittingMissedReason || !missedReasonText.trim()}
                            className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-2xl h-11 text-xs shadow-lg shadow-amber-500/20"
                        >
                            {isSubmittingMissedReason ? "Menyimpan..." : "Kirim Alasan & Lanjutkan Absensi"}
                        </Button>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Modal Peringatan Lupa Absen Pulang (Time Picker 24 Jam) */}
            <Dialog open={isForgottenCheckoutModalOpen && !!pendingForgottenData?.pendingCheckout} onOpenChange={(val) => !val && setIsForgottenCheckoutModalOpen(false)}>
                <DialogContent className="rounded-3xl max-w-sm md:max-w-md bg-white p-6 shadow-2xl [&>button]:hidden">
                    <DialogHeader>
                        <div className="mx-auto w-14 h-14 rounded-full bg-amber-100 flex items-center justify-center mb-3">
                            <Clock className="w-7 h-7 text-amber-600" />
                        </div>
                        <DialogTitle className="text-center text-xl font-black text-gray-900">
                            Anda Belum Absen Pulang
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-gray-600 pt-1 leading-relaxed">
                            Anda belum melakukan absen pulang pada sesi sebelumnya:{" "}
                            <strong className="text-gray-900 font-bold block mt-1">
                                {safeFormatDate(pendingForgottenData?.pendingCheckout?.date, "EEEE, d MMMM yyyy")}
                                {" • "}Masuk {pendingForgottenData?.pendingCheckout?.checkIn ? safeFormatDate(pendingForgottenData.pendingCheckout.checkIn, "HH:mm") : "--:--"} WIB
                            </strong>
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleSubmitForgottenCheckout} className="space-y-4 pt-3">
                        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-2.5">
                            <label className="text-xs font-bold text-gray-800 block text-center">
                                Masukkan Jam Pulang Terakhir Anda (Format 24 Jam):
                            </label>
                            <div className="flex items-center justify-center gap-2">
                                <select
                                    value={forgottenCheckoutHour}
                                    onChange={(e) => setForgottenCheckoutHour(e.target.value)}
                                    className="h-12 px-4 rounded-xl border border-amber-300 bg-white font-mono font-black text-lg text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                                >
                                    {Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0")).map(hh => (
                                        <option key={hh} value={hh}>{hh}</option>
                                    ))}
                                </select>
                                <span className="font-mono font-black text-xl text-gray-700">:</span>
                                <select
                                    value={forgottenCheckoutMin}
                                    onChange={(e) => setForgottenCheckoutMin(e.target.value)}
                                    className="h-12 px-4 rounded-xl border border-amber-300 bg-white font-mono font-black text-lg text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                                >
                                    {Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")).map(mm => (
                                        <option key={mm} value={mm}>{mm}</option>
                                    ))}
                                </select>
                                <span className="text-xs font-bold text-gray-600 ml-1">WIB</span>
                            </div>
                            <p className="text-[10px] text-center text-amber-800">
                                Default otomatis mengikuti jam selesai shift Anda ({pendingForgottenData?.pendingCheckout?.defaultCheckOutTime || "17:00"} WIB).
                            </p>
                        </div>
                        <Button
                            type="submit"
                            disabled={isSubmittingForgottenCheckout}
                            className="w-full bg-primary hover:bg-primary/90 text-white font-bold rounded-2xl h-12 text-xs shadow-lg shadow-primary/20"
                        >
                            {isSubmittingForgottenCheckout ? "Menyimpan..." : `Simpan Jam Pulang (${forgottenCheckoutHour}:${forgottenCheckoutMin}) & Lanjutkan`}
                        </Button>
                    </form>
                </DialogContent>
            </Dialog>

            <BottomNav />

            {/* Permission Dialog */}
            <Dialog open={permitOpen} onOpenChange={setPermitOpen}>
                <DialogContent className="rounded-3xl max-w-xs md:max-w-md p-6">
                    <DialogHeader>
                        <DialogTitle className="text-center text-xl font-bold flex items-center justify-center gap-2">
                            {permitType === 'sick' ? <Stethoscope className="w-6 h-6 text-blue-600" /> : <FileText className="w-6 h-6 text-purple-600" />}
                            {permitType === 'sick' ? 'Form Sakit' : 'Form Izin'}
                        </DialogTitle>
                        <DialogDescription className="text-center text-sm text-muted-foreground">
                            Silakan isi form di bawah ini untuk mengajukan {permitType === 'sick' ? 'sakit' : 'izin'}.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 mt-2">
                        <Textarea
                            placeholder={`Alasan ${permitType === 'sick' ? 'sakit' : 'izin'}...`}
                            value={permitNote}
                            onChange={(e) => setPermitNote(e.target.value)}
                            className="resize-none rounded-2xl border-gray-200 focus:border-primary min-h-[100px]"
                        />

                        {/* Contextual state warning */}
                        {isBreak && !hasBreakEnded ? (
                            <div className="bg-blue-50 p-4 rounded-2xl border border-blue-200">
                                <p className="text-[10px] font-bold text-blue-700 uppercase mb-2 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Anda Sedang Istirahat</p>
                                <ul className="text-[11px] text-blue-700 space-y-1">
                                    <li className="flex gap-2"><span>•</span><span>Jam istirahat akan <strong>ditutup otomatis</strong>.</span></li>
                                    <li className="flex gap-2"><span>•</span><span>Jam kerja yang sudah berlangsung <strong>tetap dihitung</strong>.</span></li>
                                    <li className="flex gap-2"><span>•</span><span>Anda dapat <strong>Lanjut Bekerja</strong> kapan saja setelah ini.</span></li>
                                </ul>
                            </div>
                        ) : hasCheckedIn && !hasCheckedOut ? (
                            <div className="bg-yellow-50 p-4 rounded-2xl border border-yellow-200">
                                <p className="text-[10px] font-bold text-yellow-700 uppercase mb-2 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Anda Sedang Bekerja</p>
                                <ul className="text-[11px] text-yellow-700 space-y-1">
                                    <li className="flex gap-2"><span>•</span><span>Sesi kerja Anda akan <strong>dihentikan</strong> sekarang.</span></li>
                                    <li className="flex gap-2"><span>•</span><span>Jam kerja yang sudah berlangsung <strong>tetap dihitung</strong>.</span></li>
                                    <li className="flex gap-2"><span>•</span><span>Anda dapat <strong>Lanjut Bekerja</strong> kapan saja setelah ini.</span></li>
                                </ul>
                            </div>
                        ) : (
                            <div className="bg-blue-50 p-4 rounded-2xl border border-blue-100">
                                <p className="text-[10px] font-bold text-blue-700 uppercase mb-2 flex items-center gap-1.5"><Info className="w-3.5 h-3.5" /> Sebelum Mulai Kerja</p>
                                <ul className="text-[11px] text-blue-600/80 space-y-1">
                                    <li className="flex gap-2"><span>•</span><span>Absensi {permitType === 'sick' ? 'Sakit' : 'Izin'} akan dicatat untuk hari ini.</span></li>
                                    <li className="flex gap-2"><span>•</span><span>Anda tetap dapat <strong>Lanjut Bekerja</strong> kapan saja hari ini.</span></li>
                                    <li className="flex gap-2"><span>•</span><span>Sistem akan mengambil foto dan mencatat lokasi.</span></li>
                                </ul>
                            </div>
                        )}

                        {/* Hidden file input for upload */}
                        <input
                            ref={permitFileInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={handlePermitFileSelected}
                        />

                        <div className="grid grid-cols-2 gap-3">
                            <Button
                                onClick={handlePermitUploadTrigger}
                                variant="outline"
                                className="w-full h-14 rounded-2xl gap-2 border-2 border-primary/30 text-primary font-bold hover:bg-primary/5"
                            >
                                <Upload className="w-5 h-5" />
                                Upload Foto
                            </Button>
                            <Button
                                onClick={handlePermitCameraTrigger}
                                className="w-full h-14 rounded-2xl gap-2 bg-primary hover:bg-primary/90 text-white font-bold shadow-lg shadow-primary/20"
                            >
                                <Camera className="w-5 h-5" />
                                Kamera Live
                            </Button>
                        </div>

                        <Button
                            variant="ghost"
                            onClick={() => setPermitOpen(false)}
                            className="w-full text-gray-400 text-sm"
                        >
                            Batalkan
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Employee Document Notification Popup */}
            <Dialog open={currentNotification !== null} onOpenChange={(open) => !open && handleDismissNotification()}>
                <DialogContent className="rounded-3xl max-w-xs md:max-w-md p-6 bg-white border border-gray-100 shadow-xl">
                    <DialogHeader>
                        <div className="mx-auto w-14 h-14 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mb-3">
                            <FileText className="w-7 h-7" />
                        </div>
                        <DialogTitle className="text-center text-lg font-bold text-gray-950">
                            {currentNotification?.title}
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-slate-400 mt-0.5">
                            Tanggal Dokumen: {currentNotification?.date}
                        </DialogDescription>
                    </DialogHeader>

                    {currentNotification && (
                        <div className="space-y-4 my-2">
                            {currentNotification.type === 'warningLetter' && (
                                <div className="text-xs bg-slate-50 p-4 rounded-2xl border border-slate-100 text-slate-700 space-y-1.5">
                                    <p><strong>Masa Berlaku:</strong> {safeFormatDate(currentNotification.raw.startDate, "d MMM yyyy")} - {safeFormatDate(currentNotification.raw.endDate, "d MMM yyyy")}</p>
                                </div>
                            )}

                            {['mutasi', 'promosi', 'demosi'].includes(currentNotification.type) && (
                                <div className="text-xs bg-slate-50 p-4 rounded-2xl border border-slate-100 text-slate-700 space-y-1.5">
                                    {currentNotification.type === 'mutasi' ? (
                                        <>
                                            <p><strong>Cabang Lama:</strong> {currentNotification.raw.oldBranch || '-'}</p>
                                            <p><strong>Cabang Baru:</strong> {currentNotification.raw.newBranch || '-'}</p>
                                        </>
                                    ) : (
                                        <>
                                            <p><strong>Jabatan Lama:</strong> {currentNotification.raw.oldPosition || '-'}</p>
                                            <p><strong>Jabatan Baru:</strong> {currentNotification.raw.newPosition || '-'}</p>
                                        </>
                                    )}
                                </div>
                            )}

                            {currentNotification.notes && (
                                <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4 space-y-1">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Keterangan / Alasan</span>
                                    <p className="text-xs text-slate-600 leading-relaxed font-medium italic">"{currentNotification.notes}"</p>
                                </div>
                            )}

                            {currentNotification.documentUrl && (
                                <Button
                                    asChild
                                    className="w-full h-12 rounded-2xl font-bold bg-primary hover:bg-primary/90 text-white flex items-center justify-center gap-2"
                                >
                                    <a href={currentNotification.documentUrl} target="_blank" rel="noopener noreferrer">
                                        <Download className="w-4 h-4" /> Download Dokumen SK
                                    </a>
                                </Button>
                            )}

                            <Button
                                className="w-full h-12 rounded-2xl font-bold bg-blue-600 hover:bg-blue-700 text-white"
                                onClick={handleDismissNotification}
                            >
                                Saya Mengerti &amp; Tutup
                            </Button>
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            <Dialog open={isOffDayOpen} onOpenChange={setIsOffDayOpen}>
                <DialogContent className="rounded-3xl max-w-xs md:max-w-md p-6 bg-white shadow-xl">
                    <DialogHeader>
                        <div className="mx-auto w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center mb-4">
                                <Umbrella className="w-8 h-8 text-blue-600" />
                        </div>
                        <DialogTitle className="text-center text-xl font-bold">Libur Bekerja</DialogTitle>
                        <DialogDescription className="text-center text-sm pt-2">
                            Apakah Anda yakin ingin menyatakan <strong>Off Day / Libur</strong> hari ini?
                        </DialogDescription>
                    </DialogHeader>
                    <div className="bg-blue-50 p-4 rounded-2xl border border-blue-100 mt-4">
                        <ul className="text-[11px] text-blue-700 space-y-2">
                            <li className="flex gap-2"><span>•</span><span>Anda tidak perlu melakukan absen kamera.</span></li>
                            <li className="flex gap-2"><span>•</span><span>Status absen hari ini akan dicatat sebagai <strong>Libur</strong>.</span></li>
                            <li className="flex gap-2"><span>•</span><span>Tindakan ini tidak dapat dibatalkan untuk hari ini.</span></li>
                        </ul>
                    </div>
                    <div className="grid grid-cols-1 gap-3 mt-6">
                        <Button
                            onClick={async () => {
                                setIsOffDayOpen(false);
                                toast({ title: "Memproses...", description: "Mencatat absensi libur anda." });
                                try {
                                    const { address } = await getCoordinates(false);
                                    await permit({
                                        type: 'off',
                                        notes: "Libur Bekerja / Off Day",
                                        checkInPhoto: null,
                                        location: address
                                    });
                                    toast({ title: "Off Day Tercatat", description: "Selamat beristirahat!", className: "bg-primary/50 text-white" });
                                } catch (err) {
                                    handleError(err);
                                }
                            }}
                            className="w-full h-12 rounded-2xl bg-primary hover:bg-primary/90 text-white font-bold"
                        >
                            Ya, Saya Libur
                        </Button>
                        <Button
                            variant="ghost"
                            onClick={() => setIsOffDayOpen(false)}
                            className="w-full h-12 text-gray-400"
                        >
                            Batalkan
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* OVERTIME MODAL 1: SINGLE NOTICE POP-UP FOR NEW SPL ASSIGNMENT */}
            <Dialog open={isSplNoticeModalOpen} onOpenChange={setIsSplNoticeModalOpen}>
                <DialogContent className="rounded-3xl max-w-sm md:max-w-lg p-6 bg-white shadow-2xl">
                    <DialogHeader>
                        <div className="mx-auto w-14 h-14 bg-orange-100 rounded-full flex items-center justify-center mb-2">
                            <Zap className="w-7 h-7 text-orange-600" />
                        </div>
                        <DialogTitle className="text-center text-xl font-black text-gray-900">
                            Surat Perintah Lembur (SPL)
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-gray-500">
                            Anda ditugaskan lembur oleh Manajemen / HRD. Silakan periksa instruksi di bawah ini:
                        </DialogDescription>
                    </DialogHeader>

                    {activeOvertimeToday && (() => {
                        const isPastNotice = checkIsOvertimePast(activeOvertimeToday.overtimeDate || activeOvertimeToday.date || activeOvertimeToday.startTime, activeOvertimeToday.endTime) && activeOvertimeToday.status !== 'completed' && activeOvertimeToday.status !== 'ongoing';
                        const dateStr = safeFormatDate(activeOvertimeToday.overtimeDate || activeOvertimeToday.date || activeOvertimeToday.startTime, "EEEE, d MMMM yyyy");
                        const startTimeStr = activeOvertimeToday.startTime ? (activeOvertimeToday.startTime.length === 5 ? activeOvertimeToday.startTime : safeFormatDate(activeOvertimeToday.startTime, "HH:mm")) : "-";
                        const endTimeStr = activeOvertimeToday.endTime ? (activeOvertimeToday.endTime.length === 5 ? activeOvertimeToday.endTime : safeFormatDate(activeOvertimeToday.endTime, "HH:mm")) : "-";

                        return (
                            <div className="space-y-3 py-2 text-xs">
                                <div className="bg-gray-50 p-3.5 rounded-2xl border border-gray-100 space-y-2">
                                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                                        <div><span className="text-gray-400 font-bold block">Nama:</span> <strong className="text-gray-900">{user?.fullName}</strong></div>
                                        <div><span className="text-gray-400 font-bold block">NIK:</span> <strong className="text-gray-900">{user?.username}</strong></div>
                                        <div><span className="text-gray-400 font-bold block">Jabatan:</span> <strong className="text-gray-900">{user?.position || '-'}</strong></div>
                                    </div>
                                    <div className="border-t border-gray-200 pt-2 text-[11px]">
                                        <span className="text-gray-400 font-bold block">Waktu Lembur:</span>
                                        <strong className="text-primary text-xs">
                                            {toTitleCase(dateStr)} ({startTimeStr} - {endTimeStr} WIB)
                                        </strong>
                                    </div>
                                    <div className="border-t border-gray-200 pt-2 text-[11px]">
                                        <span className="text-gray-400 font-bold block">Uraian Pekerjaan:</span>
                                        <p className="italic font-medium text-gray-800">"{activeOvertimeToday.description || 'Instruksi Lembur'}"</p>
                                    </div>
                                </div>

                                {isPastNotice ? (
                                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
                                        <div className="flex items-center justify-center gap-1.5 text-xs font-black text-amber-800 uppercase tracking-wide">
                                            <AlertTriangle className="w-4 h-4 text-amber-600 animate-bounce" />
                                            Peringatan: Lembur Telah Terlewat
                                        </div>
                                        <p className="text-xs text-center font-medium text-amber-900 leading-relaxed">
                                            Jadwal penugasan lembur ini (tanggal <strong className="underline">{toTitleCase(dateStr)}</strong> pukul <strong className="underline">{startTimeStr} – {endTimeStr} WIB</strong>) telah melewati batas waktu pelaksanaan.
                                        </p>
                                        <div className="grid grid-cols-2 gap-2 pt-1">
                                            <Button
                                                variant="outline"
                                                onClick={() => handleSaveMissedOvertime(activeOvertimeToday.id)}
                                                className="h-11 rounded-2xl border-gray-300 text-gray-700 font-bold text-xs hover:bg-gray-100"
                                            >
                                                Keluar
                                            </Button>
                                            <Button
                                                onClick={() => handleSaveMissedOvertime(activeOvertimeToday.id)}
                                                className="h-11 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-md shadow-amber-600/20"
                                            >
                                                Simpan ke Riwayat
                                            </Button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-2 gap-3 pt-2">
                                        <Button
                                            variant="outline"
                                            onClick={() => {
                                                setIsSplNoticeModalOpen(false);
                                                setIsRejectSplModalOpen(true);
                                            }}
                                            className="h-12 rounded-2xl border-red-200 text-red-600 hover:bg-red-50 font-bold text-xs"
                                        >
                                            Tolak
                                        </Button>
                                        <Button
                                            disabled={isSubmittingApproveSpl}
                                            onClick={() => handleDirectApproveSpl(activeOvertimeToday)}
                                            className="h-12 rounded-2xl bg-primary hover:bg-primary/90 text-white font-bold text-xs shadow-md shadow-primary/20"
                                        >
                                            {isSubmittingApproveSpl ? "Memproses..." : "Setujui"}
                                        </Button>
                                    </div>
                                )}
                            </div>
                        );
                    })()}
                </DialogContent>
            </Dialog>

            {/* OVERTIME MODAL 2: FORM REASON UNTUK TOLAK / IZIN TIDAK LEMBUR */}
            <Dialog open={isRejectSplModalOpen} onOpenChange={setIsRejectSplModalOpen}>
                <DialogContent className="rounded-3xl max-w-sm md:max-w-md p-6 bg-white shadow-xl">
                    <DialogHeader>
                        <DialogTitle className="text-center text-lg font-black text-gray-900">
                            Pengajuan Izin Tidak Lembur
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-gray-500">
                            Berikan alasan lengkap mengapa Anda tidak dapat melaksanakan lembur hari ini:
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={async (e) => {
                        e.preventDefault();
                        if (!rejectReasonText.trim()) {
                            toast({ title: "Alasan Wajib Diisi", description: "Masukkan alasan izin tidak lembur Anda.", variant: "destructive" });
                            return;
                        }
                        try {
                            const res = await fetch("/api/attendance/overtime/respond", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                    overtimeId: activeOvertimeToday?.id,
                                    action: "reject",
                                    rejectionReason: rejectReasonText
                                })
                            });
                            if (!res.ok) throw new Error("Gagal mengirim persetujuan");
                            setIsRejectSplModalOpen(false);
                            setRejectReasonText("");
                            refetchOvertimeToday();
                            toast({ title: "Izin Tidak Lembur Terkirim", description: "Pengajuan izin Anda telah tercatat." });
                        } catch (err: any) {
                            toast({ title: "Gagal", description: err.message, variant: "destructive" });
                        }
                    }} className="space-y-4 py-2">
                        <Textarea
                            placeholder="Alasan tidak bisa lembur (contoh: Ada keperluan keluarga mendadak)..."
                            value={rejectReasonText}
                            onChange={(e) => setRejectReasonText(e.target.value)}
                            className="rounded-2xl border-gray-200 min-h-[100px] text-xs"
                        />
                        <div className="grid grid-cols-2 gap-3">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => {
                                    setIsRejectSplModalOpen(false);
                                    setIsSplNoticeModalOpen(true);
                                }}
                                className="h-11 rounded-xl text-xs font-bold border-gray-200 text-gray-700 hover:bg-gray-100"
                            >
                                ← Kembali ke Pilihan
                            </Button>
                            <Button type="submit" className="h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold">
                                Kirim Alasan Penolakan
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>

            {/* OVERTIME MODAL 3: VIEW DETAIL SPL */}
            <Dialog open={isViewSplModalOpen} onOpenChange={setIsViewSplModalOpen}>
                <DialogContent className="rounded-3xl max-w-sm md:max-w-md p-6 bg-white shadow-xl">
                    <DialogHeader>
                        <DialogTitle className="text-center text-lg font-black text-gray-900">
                            Detail Surat Perintah Lembur
                        </DialogTitle>
                    </DialogHeader>
                    {activeOvertimeToday && (
                        <div className="space-y-3 py-2 text-xs">
                            <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100 space-y-2">
                                <p><span className="text-gray-400 font-bold">Nomor SPL:</span> <strong className="text-orange-700">{activeOvertimeToday.splNumber || "SPL Resmi"}</strong></p>
                                <p><span className="text-gray-400 font-bold">Karyawan:</span> <strong className="text-gray-900">{user?.fullName} ({user?.username})</strong></p>
                                <p><span className="text-gray-400 font-bold">Waktu Mulai:</span> <strong className="text-gray-900">{safeFormatDate(activeOvertimeToday.startTime, "d MMMM yyyy HH:mm", { locale: id })} WIB</strong></p>
                                <p><span className="text-gray-400 font-bold">Waktu Selesai:</span> <strong className="text-gray-900">{activeOvertimeToday.endTime ? safeFormatDate(activeOvertimeToday.endTime, "d MMMM yyyy HH:mm", { locale: id }) : "Selesai"} WIB</strong></p>
                                <p><span className="text-gray-400 font-bold">Instruksi Task:</span> <span className="italic">"{activeOvertimeToday.description || '-'}"</span></p>
                            </div>
                            {activeOvertimeToday.splDocumentUrl && (
                                <Button
                                    onClick={() => {
                                        setIsViewSplModalOpen(false);
                                        setViewDocumentUrl(activeOvertimeToday.splDocumentUrl);
                                    }}
                                    className="w-full h-11 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white gap-2"
                                >
                                    <Eye className="w-4 h-4" /> Lihat Lampiran Dokumen
                                </Button>
                            )}
                            <Button variant="outline" onClick={() => setIsViewSplModalOpen(false)} className="w-full h-11 rounded-xl text-xs font-bold">
                                Tutup
                            </Button>
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* EMBED DOCUMENT VIEWER MODAL WITH MOBILE PRINT PREVIEW & ZOOM CONTROLS */}
            <Dialog open={!!viewDocumentUrl} onOpenChange={(val) => {
                if (!val) {
                    setViewDocumentUrl(null);
                    setDocZoomScale(100);
                }
            }}>
                <DialogContent className="rounded-3xl max-w-full h-[95vh] md:max-w-5xl p-4 bg-gray-900 text-white shadow-2xl flex flex-col overflow-hidden border border-gray-800">
                    <DialogHeader className="flex flex-row items-center justify-between pb-3 border-b border-gray-800 shrink-0">
                        <div>
                            <DialogTitle className="text-sm font-black text-white flex items-center gap-2">
                                <FileText className="w-4 h-4 text-orange-400" />
                                Print Preview Dokumen SPL (A4)
                            </DialogTitle>
                            <DialogDescription className="text-[11px] text-gray-400">
                                Geser & Zoom untuk melihat rincian dokumen A4 tanpa terdistorsi
                            </DialogDescription>
                        </div>

                        {/* Zoom Controls & Action Bar */}
                        <div className="flex items-center gap-1 bg-gray-800/90 p-1 rounded-2xl border border-gray-700">
                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setDocZoomScale(prev => Math.max(50, prev - 25))}
                                className="h-7 w-7 p-0 text-gray-300 hover:text-white hover:bg-gray-700 rounded-xl"
                                title="Zoom Out"
                            >
                                <ZoomOut className="w-3.5 h-3.5" />
                            </Button>

                            <span className="text-[10px] font-black text-orange-400 px-1 w-9 text-center select-none">
                                {docZoomScale}%
                            </span>

                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setDocZoomScale(prev => Math.min(250, prev + 25))}
                                className="h-7 w-7 p-0 text-gray-300 hover:text-white hover:bg-gray-700 rounded-xl"
                                title="Zoom In"
                            >
                                <ZoomIn className="w-3.5 h-3.5" />
                            </Button>

                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setDocZoomScale(100)}
                                className="h-7 w-7 p-0 text-gray-400 hover:text-white hover:bg-gray-700 rounded-xl"
                                title="Reset Zoom"
                            >
                                <RotateCcw className="w-3 h-3" />
                            </Button>

                            {viewDocumentUrl && (
                                <a href={viewDocumentUrl} download target="_blank" rel="noopener noreferrer" className="ml-1">
                                    <Button size="sm" className="h-7 text-[10px] font-bold bg-orange-600 hover:bg-orange-700 text-white gap-1 rounded-xl px-2.5">
                                        <Download className="w-3 h-3" /> Unduh
                                    </Button>
                                </a>
                            )}
                        </div>
                    </DialogHeader>

                    {/* Canvas Scrollable Container for PDF A4 Print Preview */}
                    <div className="flex-1 w-full h-full overflow-auto bg-[#525659] rounded-2xl border border-gray-800 mt-2 p-2 flex justify-center items-start relative select-none">
                        <div
                            style={{
                                transform: `scale(${docZoomScale / 100})`,
                                transformOrigin: "top center",
                                transition: "transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
                                minWidth: "100%",
                                display: "flex",
                                justifyContent: "center"
                            }}
                            className="min-h-full"
                        >
                            {viewDocumentUrl?.toLowerCase().includes(".pdf") || viewDocumentUrl?.toLowerCase().includes(".html") || viewDocumentUrl?.includes("drive.google.com") || viewDocumentUrl?.includes("/uploads/") ? (
                                <iframe
                                    src={viewDocumentUrl}
                                    className="w-[794px] h-[1050px] border-none rounded-xl bg-white shadow-2xl"
                                    title="Dokumen SPL Print Preview"
                                />
                            ) : (
                                <img
                                    src={viewDocumentUrl || ""}
                                    alt="Dokumen SPL"
                                    className="max-w-full max-h-full object-contain p-2 rounded-2xl bg-white shadow-2xl"
                                />
                            )}
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* OVERTIME MODAL: SETUJUI LEMBUR (AMBIL FOTO & KETERANGAN) */}
            <Dialog open={isApproveSplModalOpen} onOpenChange={setIsApproveSplModalOpen}>
                <DialogContent className="rounded-3xl max-w-sm md:max-w-md p-6 bg-white shadow-2xl space-y-4">
                    <DialogHeader>
                        <div className="mx-auto w-14 h-14 bg-emerald-100 rounded-full flex items-center justify-center mb-1">
                            <CheckCircle2 className="w-7 h-7 text-emerald-600" />
                        </div>
                        <DialogTitle className="text-center text-lg font-black text-gray-900">
                            Persetujuan Penugasan Lembur (SPL)
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-gray-500">
                            Ambil foto bukti awal dan lengkapi keterangan pekerjaan sebelum menyetujui lembur.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleConfirmApproveSpl} className="space-y-4">
                        {/* 1. Ambil Foto Bukti */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-gray-700 block">
                                1. Foto Bukti Awal Lembur
                            </label>
                            
                            {approveSplPhoto ? (
                                <div className="relative rounded-2xl overflow-hidden border border-emerald-300 bg-gray-50 h-44 flex items-center justify-center">
                                    <img src={approveSplPhoto} alt="Bukti Lembur" className="w-full h-full object-cover" />
                                    <button
                                        type="button"
                                        onClick={() => setApproveSplPhoto(null)}
                                        className="absolute top-2 right-2 bg-red-600 text-white p-1.5 rounded-full text-xs font-bold shadow-lg"
                                    >
                                        ✕ Foto Ulang
                                    </button>
                                </div>
                            ) : (
                                <div className="grid grid-cols-2 gap-2">
                                    <input
                                        ref={approveSplFileInputRef}
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={handleApproveSplFileSelected}
                                    />
                                    <Button
                                        type="button"
                                        onClick={() => approveSplFileInputRef.current?.click()}
                                        variant="outline"
                                        className="h-12 rounded-2xl border-2 border-primary/30 text-primary font-bold text-xs gap-1.5 hover:bg-primary/5"
                                    >
                                        <Upload className="w-4 h-4" /> Upload Foto
                                    </Button>
                                    <Button
                                        type="button"
                                        onClick={() => setIsApproveSplCameraOpen(true)}
                                        className="h-12 rounded-2xl bg-primary hover:bg-primary/90 text-white font-bold text-xs gap-1.5 shadow-md shadow-primary/20"
                                    >
                                        <Camera className="w-4 h-4" /> Kamera Live
                                    </Button>
                                </div>
                            )}
                        </div>

                        {/* 2. Keterangan */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-gray-700 block">
                                2. Keterangan Pekerjaan Lembur
                            </label>
                            <Textarea
                                placeholder="Tuliskan keterangan / tugas lembur hari ini..."
                                value={approveSplDescription}
                                onChange={(e) => setApproveSplDescription(e.target.value)}
                                className="rounded-2xl border-gray-200 min-h-[90px] text-xs"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => {
                                    setIsApproveSplModalOpen(false);
                                    setIsSplNoticeModalOpen(true);
                                }}
                                className="h-11 rounded-xl text-xs font-bold border-gray-200 text-gray-700"
                            >
                                Kembali
                            </Button>
                            <Button
                                type="submit"
                                disabled={isSubmittingApproveSpl}
                                className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-600/30"
                            >
                                {isSubmittingApproveSpl ? "Menyimpan..." : "Setujui Lembur"}
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Live Camera for Approve SPL */}
            <CameraModal
                open={isApproveSplCameraOpen}
                onCapture={(photoData) => {
                    setApproveSplPhoto(photoData);
                    setIsApproveSplCameraOpen(false);
                }}
                onClose={() => setIsApproveSplCameraOpen(false)}
                locationAddress={locationAddress}
                allowCaption={false}
            />

            {/* OVERTIME MODAL: FORMULIR LAPORAN AWAL LEMBUR */}
            <Dialog open={isStartOvertimeReportOpen} onOpenChange={setIsStartOvertimeReportOpen}>
                <DialogContent className="rounded-3xl max-w-sm md:max-w-md p-6 bg-white shadow-2xl space-y-4">
                    <DialogHeader>
                        <div className="mx-auto w-14 h-14 bg-emerald-100 rounded-full flex items-center justify-center mb-1">
                            <Play className="w-7 h-7 text-emerald-600 fill-emerald-600" />
                        </div>
                        <DialogTitle className="text-center text-lg font-black text-gray-900">
                            Formulir Laporan Awal Lembur
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-gray-500">
                            Lengkapi foto bukti awal dan keterangan pekerjaan untuk memulai sesi lembur.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleStartOvertimeSubmit} className="space-y-4">
                        {/* 1. Ambil Foto */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-gray-700 block">
                                1. Ambil Foto Awal Lembur <span className="text-red-500">*</span>
                            </label>
                            
                            {startOvertimePhoto ? (
                                <div className="relative rounded-2xl overflow-hidden border border-emerald-300 bg-gray-50 h-44 flex items-center justify-center">
                                    <img src={startOvertimePhoto} alt="Foto Awal Lembur" className="w-full h-full object-cover" />
                                    <button
                                        type="button"
                                        onClick={() => setStartOvertimePhoto(null)}
                                        className="absolute top-2 right-2 bg-red-600 text-white p-1.5 rounded-full text-xs font-bold shadow-lg"
                                    >
                                        ✕ Foto Ulang
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <div className="border-2 border-dashed border-primary/30 rounded-2xl h-32 flex flex-col items-center justify-center gap-2 bg-primary/5">
                                        <Camera className="w-8 h-8 text-primary/60" />
                                        <span className="text-xs text-gray-500 font-medium">Foto belum diambil</span>
                                    </div>
                                    <Button
                                        type="button"
                                        onClick={() => setIsStartOvertimeCameraOpen(true)}
                                        className="w-full h-12 rounded-2xl bg-primary hover:bg-primary/90 text-white font-bold text-xs gap-2 shadow-md shadow-primary/20"
                                    >
                                        <Camera className="w-4 h-4" /> Buka Kamera Live &amp; Ambil Foto
                                    </Button>
                                    <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-center font-semibold">
                                        ⚠️ Foto wajib diambil menggunakan Kamera Live. Upload dari galeri tidak diizinkan.
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* 2. Keterangan */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-gray-700 block">
                                2. Keterangan Pekerjaan Lembur
                            </label>
                            <Textarea
                                placeholder="Tuliskan instruksi / pekerjaan awal lembur Anda..."
                                value={startOvertimeNotes}
                                onChange={(e) => setStartOvertimeNotes(e.target.value)}
                                className="rounded-2xl border-gray-200 min-h-[90px] text-xs"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setIsStartOvertimeReportOpen(false)}
                                className="h-11 rounded-xl text-xs font-bold border-gray-200 text-gray-700"
                            >
                                Batal
                            </Button>
                            <Button
                                type="submit"
                                disabled={isSubmittingOvertime}
                                className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-600/30"
                            >
                                {isSubmittingOvertime ? "Memproses..." : "Mulai Sesi Lembur"}
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>

            {/* OVERTIME MODAL: FORMULIR LAPORAN SELESAI LEMBUR */}
            <Dialog open={isEndOvertimeReportOpen} onOpenChange={setIsEndOvertimeReportOpen}>
                <DialogContent className="rounded-3xl max-w-sm md:max-w-md p-6 bg-white shadow-2xl space-y-4">
                    <DialogHeader>
                        <div className="mx-auto w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mb-1">
                            <CheckCircle2 className="w-7 h-7 text-red-600" />
                        </div>
                        <DialogTitle className="text-center text-lg font-black text-gray-900">
                            Formulir Laporan Selesai Lembur
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-gray-500">
                            Ambil foto hasil pekerjaan dan buat ringkasan laporan sebelum mengakhiri lembur.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleEndOvertimeSubmit} className="space-y-4">
                        {/* 1. Ambil Foto */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-gray-700 block">
                                1. Ambil Foto Hasil Lembur <span className="text-red-500">*</span>
                            </label>
                            
                            {endOvertimePhoto ? (
                                <div className="relative rounded-2xl overflow-hidden border border-red-300 bg-gray-50 h-44 flex items-center justify-center">
                                    <img src={endOvertimePhoto} alt="Hasil Lembur" className="w-full h-full object-cover" />
                                    <button
                                        type="button"
                                        onClick={() => setEndOvertimePhoto(null)}
                                        className="absolute top-2 right-2 bg-red-600 text-white p-1.5 rounded-full text-xs font-bold shadow-lg"
                                    >
                                        ✕ Foto Ulang
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <div className="border-2 border-dashed border-red-300 rounded-2xl h-32 flex flex-col items-center justify-center gap-2 bg-red-50/50">
                                        <Camera className="w-8 h-8 text-red-400" />
                                        <span className="text-xs text-gray-500 font-medium">Foto belum diambil</span>
                                    </div>
                                    <Button
                                        type="button"
                                        onClick={() => setIsEndOvertimeCameraOpen(true)}
                                        className="w-full h-12 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs gap-2 shadow-md shadow-red-600/20"
                                    >
                                        <Camera className="w-4 h-4" /> Buka Kamera Live &amp; Ambil Foto Hasil
                                    </Button>
                                    <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-center font-semibold">
                                        ⚠️ Foto wajib diambil menggunakan Kamera Live. Upload dari galeri tidak diizinkan.
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* 2. Keterangan */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-gray-700 block">
                                2. Keterangan Hasil Lembur
                            </label>
                            <Textarea
                                placeholder="Tuliskan hasil pekerjaan lembur yang telah diselesaikan..."
                                value={endOvertimeNotes}
                                onChange={(e) => setEndOvertimeNotes(e.target.value)}
                                className="rounded-2xl border-gray-200 min-h-[90px] text-xs"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setIsEndOvertimeReportOpen(false)}
                                className="h-11 rounded-xl text-xs font-bold border-gray-200 text-gray-700"
                            >
                                Batal
                            </Button>
                            <Button
                                type="submit"
                                disabled={isSubmittingOvertime}
                                className="h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-md shadow-red-600/30"
                            >
                                {isSubmittingOvertime ? "Memproses..." : "Kirim & Selesai Lembur"}
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
}
