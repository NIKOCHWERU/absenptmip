import { format } from "date-fns";
import { id } from "date-fns/locale";
import { resolveFileUrl } from "@/lib/utils";

export interface DiligencePdfDayItem {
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

export interface DiligencePdfEmployee {
    rank: number;
    userId: number;
    nama: string;
    nik: string;
    dept: string;
    isResigned: boolean;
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
    category: "sangat_rajin" | "rajin" | "cukup" | "jarang" | "tidak_pernah" | "belum_bergabung";
    categoryLabel: string;
    isNotYetJoined?: boolean;
    joinDateLabel?: string;
    lastAttendanceLabel: string;
    days: DiligencePdfDayItem[];
}

export interface DiligencePdfExportParams {
    employees: DiligencePdfEmployee[];
    company: {
        namaPt: string;
        singkatanPt: string;
        alamatPt: string;
        logoUrl: string | null;
        themeColor: string;
    };
    periodTitle: string;
    totalWorkdaysRef: number;
    kpi: {
        total: number;
        avgRate: number;
        diligentCount: number;
        lowCount: number;
        topName: string;
        topRatio: string;
    };
    fileName: string;
    action?: "preview" | "download";
    onProgress?: (msg: string) => void;
}

const escapeHtml = (str: string | null | undefined): string => {
    if (!str) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
};

const compressBlobToBase64 = (
    blob: Blob,
    maxW = 200,
    maxH = 220,
    quality = 0.85
): Promise<string> => {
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

            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, width);
            canvas.height = Math.max(1, height);
            const ctx = canvas.getContext("2d");
            if (!ctx) {
                resolve("");
                return;
            }
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            try {
                resolve(canvas.toDataURL("image/jpeg", quality));
            } catch {
                resolve("");
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve("");
        };
        img.src = url;
    });
};

const fetchImageAsBase64 = async (
    rawUrl: string | null | undefined,
    maxW = 200,
    maxH = 220,
    quality = 0.85
): Promise<string> => {
    if (!rawUrl) return "";
    if (rawUrl.startsWith("data:image")) return rawUrl;

    const resolved = resolveFileUrl(rawUrl);
    if (!resolved) return "";

    const fullUrl = resolved.startsWith("http")
        ? resolved
        : `${window.location.origin}${resolved.startsWith("/") ? "" : "/"}${resolved}`;

    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 7000);
            const res = await fetch(fullUrl, { signal: controller.signal });
            clearTimeout(timer);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            const b64 = await compressBlobToBase64(blob, maxW, maxH, quality);
            if (b64 && b64.startsWith("data:image")) return b64;
        } catch {
            if (attempt === 0) {
                await new Promise((r) => setTimeout(r, 300));
            }
        }
    }
    return "";
};

const triggerFileDownload = (blob: Blob, fileName: string) => {
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.style.display = "none";
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        if (a.parentNode) a.parentNode.removeChild(a);
        URL.revokeObjectURL(blobUrl);
    }, 8000);
};

const getCategoryColors = (
    cat: DiligencePdfEmployee["category"]
): { bg: string; text: string; border: string; bar: string } => {
    switch (cat) {
        case "sangat_rajin":
            return { bg: "#dcfce7", text: "#166534", border: "#86efac", bar: "#16a34a" };
        case "rajin":
            return { bg: "#dbeafe", text: "#1e40af", border: "#93c5fd", bar: "#2563eb" };
        case "cukup":
            return { bg: "#fef3c7", text: "#92400e", border: "#fcd34d", bar: "#d97706" };
        case "jarang":
            return { bg: "#ffedd5", text: "#9a3412", border: "#fdba74", bar: "#ea580c" };
        case "tidak_pernah":
            return { bg: "#ffe4e6", text: "#9f1239", border: "#fda4af", bar: "#e11d48" };
        case "belum_bergabung":
            return { bg: "#f1f5f9", text: "#475569", border: "#cbd5e1", bar: "#94a3b8" };
    }
};

const getStatusBadgeHtml = (statusType: DiligencePdfDayItem["statusType"]): string => {
    switch (statusType) {
        case "ontime":
            return `<span class="badge" style="background:#dcfce7;color:#166534;border:1px solid #bbf7d0;">Tepat Waktu</span>`;
        case "late":
            return `<span class="badge" style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;">Telat</span>`;
        case "weekend_present":
            return `<span class="badge" style="background:#ffedd5;color:#9a3412;border:1px solid #fed7aa;">Lembur</span>`;
        case "sick":
            return `<span class="badge" style="background:#e0f2fe;color:#075985;border:1px solid #bae6fd;">Sakit</span>`;
        case "permission":
            return `<span class="badge" style="background:#f3e8ff;color:#6b21a8;border:1px solid #e9d5ff;">Izin</span>`;
        case "cuti":
            return `<span class="badge" style="background:#ccfbf1;color:#115e59;border:1px solid #99f6e4;">Cuti</span>`;
        case "off":
            return `<span class="badge" style="background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;">Off / Libur</span>`;
        case "not_joined":
            return `<span class="badge" style="background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;">Belum Bergabung</span>`;
        case "absent":
            return `<span class="badge" style="background:#ffe4e6;color:#9f1239;border:1px solid #fecdd3;">Tidak Absen</span>`;
    }
};

const buildPrintStyles = (themeColor: string) => `
    @page {
        size: A4 landscape;
        margin: 8mm 10mm;
    }
    * {
        box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }
    html, body {
        margin: 0;
        padding: 0;
        background: #e2e8f0;
        color: #0f172a;
        font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
        font-size: 11px;
        line-height: 1.4;
    }

    /* Non-printable Floating Toolbar */
    .print-toolbar {
        position: sticky;
        top: 0;
        z-index: 999;
        background: #0f172a;
        color: #ffffff;
        padding: 10px 20px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.25);
    }
    .tb-title {
        font-size: 13px;
        font-weight: 800;
        letter-spacing: 0.2px;
    }
    .tb-sub {
        font-size: 11px;
        color: #94a3b8;
        margin-top: 2px;
    }
    .tb-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
    }
    .tb-btn {
        border: none;
        border-radius: 8px;
        padding: 8px 16px;
        font-size: 12px;
        font-weight: 800;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition: opacity 0.15s;
    }
    .tb-btn:hover { opacity: 0.92; }
    .tb-btn-print {
        background: #e11d48;
        color: #ffffff;
    }
    .tb-btn-download {
        background: #4f46e5;
        color: #ffffff;
    }

    .pages-wrap {
        max-width: 1120px;
        margin: 18px auto 36px auto;
        display: flex;
        flex-direction: column;
        gap: 20px;
        padding: 0 12px;
    }

    .pdf-section {
        width: 100%;
        background: #ffffff;
        color: #0f172a;
        padding: 18px 22px;
        border-radius: 10px;
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
        page-break-after: always;
        break-after: page;
    }
    .pdf-section:last-child {
        page-break-after: auto;
        break-after: auto;
    }

    .letterhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        padding-bottom: 8px;
    }
    .lh-left {
        display: flex;
        align-items: center;
        gap: 12px;
    }
    .lh-logo {
        width: 52px;
        height: 52px;
        object-fit: contain;
        border-radius: 8px;
        border: 1px solid #e2e8f0;
        padding: 3px;
        background: #ffffff;
    }
    .lh-company {
        font-size: 16px;
        font-weight: 900;
        color: #0f172a;
        letter-spacing: 0.3px;
        text-transform: uppercase;
        margin: 0;
    }
    .lh-address {
        font-size: 10px;
        color: #475569;
        margin: 2px 0 0 0;
    }
    .lh-right {
        text-align: right;
    }
    .doc-tag {
        display: inline-block;
        background: ${themeColor};
        color: #ffffff;
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.7px;
        text-transform: uppercase;
        padding: 3px 9px;
        border-radius: 5px;
    }
    .doc-period {
        font-size: 10px;
        font-weight: 700;
        color: #334155;
        margin-top: 4px;
    }
    .hr-thick { border: 0; border-top: 2.5px solid #0f172a; margin: 0 0 2px 0; }
    .hr-thin { border: 0; border-top: 1px solid #94a3b8; margin: 0 0 12px 0; }

    .title-block {
        text-align: center;
        margin-bottom: 12px;
    }
    .title-block h1 {
        font-size: 15px;
        font-weight: 900;
        color: #0f172a;
        text-transform: uppercase;
        letter-spacing: 0.6px;
        margin: 0;
    }
    .title-block p {
        font-size: 10.5px;
        color: #475569;
        margin: 3px 0 0 0;
    }

    .kpi-grid {
        display: flex;
        gap: 10px;
        margin-bottom: 12px;
        page-break-inside: avoid;
        break-inside: avoid;
    }
    .kpi-card {
        flex: 1;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        padding: 8px 10px;
        background: #f8fafc;
    }
    .kpi-label {
        font-size: 8.5px;
        font-weight: 800;
        text-transform: uppercase;
        color: #64748b;
        letter-spacing: 0.4px;
    }
    .kpi-val {
        font-size: 15px;
        font-weight: 900;
        color: #0f172a;
        margin-top: 2px;
    }
    .kpi-sub {
        font-size: 9.5px;
        color: #475569;
        margin-top: 1px;
    }

    .emp-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        background: #f8fafc;
        border: 1.5px solid #cbd5e1;
        border-left: 5px solid ${themeColor};
        border-radius: 9px;
        padding: 10px 14px;
        margin-bottom: 10px;
        page-break-inside: avoid;
        break-inside: avoid;
    }
    .emp-title-line {
        font-size: 14px;
        font-weight: 900;
        color: #0f172a;
        letter-spacing: 0.2px;
    }
    .emp-dept-pill {
        display: inline-block;
        background: #eef2ff;
        color: #3730a3;
        border: 1px solid #c7d2fe;
        font-size: 10px;
        font-weight: 800;
        padding: 1px 8px;
        border-radius: 5px;
        margin-left: 6px;
        vertical-align: middle;
    }
    .emp-meta {
        font-size: 10px;
        color: #475569;
        margin-top: 3px;
    }
    .emp-ratio-box {
        background: #0f172a;
        color: #ffffff;
        border-radius: 8px;
        padding: 8px 14px;
        display: flex;
        align-items: center;
        gap: 12px;
        flex-shrink: 0;
    }
    .emp-ratio-label {
        font-size: 8.5px;
        font-weight: 700;
        text-transform: uppercase;
        color: #cbd5e1;
        letter-spacing: 0.5px;
    }
    .emp-ratio-main {
        font-size: 16px;
        font-weight: 900;
        color: #ffffff;
        line-height: 1.15;
    }
    .emp-ratio-divider {
        width: 1px;
        height: 28px;
        background: #334155;
    }
    .emp-ratio-pct {
        font-size: 15px;
        font-weight: 900;
        color: #34d399;
        text-align: right;
        line-height: 1.15;
    }
    .emp-ratio-cat {
        font-size: 9px;
        font-weight: 700;
        color: #e2e8f0;
        text-align: right;
    }

    .stat-grid {
        display: flex;
        gap: 8px;
        margin-bottom: 10px;
        page-break-inside: avoid;
        break-inside: avoid;
    }
    .stat-box {
        flex: 1;
        border-radius: 7px;
        padding: 6px 8px;
        text-align: center;
        border: 1px solid #e2e8f0;
        background: #ffffff;
    }
    .stat-box-label {
        font-size: 8.5px;
        font-weight: 800;
        text-transform: uppercase;
        color: #64748b;
    }
    .stat-box-val {
        font-size: 13px;
        font-weight: 900;
        color: #0f172a;
        margin-top: 1px;
    }

    table.pdf-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 10px;
    }
    table.pdf-table thead {
        display: table-header-group;
    }
    table.pdf-table thead th {
        background: #0f172a;
        color: #ffffff;
        font-size: 9px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        padding: 7px 6px;
        border: 1px solid #1e293b;
        text-align: center;
    }
    table.pdf-table thead th.left { text-align: left; }
    table.pdf-table tbody tr {
        page-break-inside: avoid;
        break-inside: avoid;
    }
    table.pdf-table tbody td {
        padding: 5px 6px;
        border: 1px solid #cbd5e1;
        vertical-align: middle;
    }
    table.pdf-table tbody tr:nth-child(even) {
        background: #f8fafc;
    }
    table.pdf-table tbody tr.row-absent {
        background: #fff1f2;
    }
    table.pdf-table tbody tr.row-weekend {
        background: #fff7ed;
    }
    table.pdf-table tbody tr.row-not-joined {
        background: #f1f5f9;
        color: #64748b;
    }
    .td-center { text-align: center; }
    .td-left { text-align: left; }
    .mono { font-family: 'Consolas', 'Courier New', monospace; font-weight: 800; }

    .badge {
        display: inline-block;
        font-size: 8.5px;
        font-weight: 800;
        padding: 2px 7px;
        border-radius: 999px;
        white-space: nowrap;
    }

    .photo-strip {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
    }
    .photo-card {
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        border: 1px solid #cbd5e1;
        border-radius: 5px;
        background: #ffffff;
        padding: 2px;
        page-break-inside: avoid;
        break-inside: avoid;
    }
    .photo-card img {
        width: 48px;
        height: 58px;
        object-fit: cover;
        border-radius: 3px;
        display: block;
    }
    .photo-cap {
        font-size: 7.5px;
        font-weight: 800;
        margin-top: 1px;
        text-transform: uppercase;
        letter-spacing: 0.2px;
    }
    .no-photo-pill {
        display: inline-block;
        font-size: 8.5px;
        font-weight: 700;
        color: #64748b;
        background: #f1f5f9;
        border: 1px solid #cbd5e1;
        border-radius: 4px;
        padding: 2px 6px;
    }

    .bar-wrap {
        width: 72px;
        height: 6px;
        background: #e2e8f0;
        border-radius: 999px;
        overflow: hidden;
        margin: 3px auto 0 auto;
    }
    .bar-fill {
        height: 100%;
        border-radius: 999px;
    }

    .pdf-footer {
        margin-top: 10px;
        padding-top: 6px;
        border-top: 1px dashed #cbd5e1;
        display: flex;
        justify-content: space-between;
        font-size: 8.5px;
        color: #64748b;
    }

    @media print {
        html, body {
            background: #ffffff !important;
        }
        .no-print {
            display: none !important;
        }
        .pages-wrap {
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            gap: 0 !important;
        }
        .pdf-section {
            padding: 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
        }
    }
`;

const buildSummarySectionHtml = (
    params: DiligencePdfExportParams,
    logoBase64: string,
    printedAtStr: string
): string => {
    const { employees, company, periodTitle, totalWorkdaysRef, kpi } = params;

    const rowsHtml = employees
        .map((emp) => {
            const catStyle = getCategoryColors(emp.category);
            const kehadiranCellHtml = emp.isNotYetJoined
                ? `<span class="badge" style="background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;">Belum Bergabung</span>${emp.joinDateLabel ? `<div style="font-size:8px;color:#64748b;margin-top:2px;">Tgl Join: ${escapeHtml(emp.joinDateLabel)}</div>` : ""}`
                : `<span style="font-weight:900;color:#0f172a;">Hadir ${emp.weekdayPresentDays} / ${emp.totalWorkdaysRef} Hari</span>`;
            const lemburCellHtml =
                emp.weekendPresentDays > 0
                    ? `<span class="badge" style="background:#ffedd5;color:#9a3412;border:1px solid #fed7aa;">${emp.weekendPresentDays} Kali Lembur</span>`
                    : `<span style="color:#94a3b8;">-</span>`;
            const pctCellHtml = emp.isNotYetJoined
                ? `<span style="color:#94a3b8;font-weight:700;">-</span>`
                : `<div style="font-weight:900;color:${catStyle.text};">${emp.attendanceRate}%</div><div class="bar-wrap"><div class="bar-fill" style="width:${Math.max(emp.totalPresentDays > 0 ? 5 : 0, emp.attendanceRate)}%;background:${catStyle.bar};"></div></div>`;

            return `
                <tr>
                    <td class="td-center" style="font-weight:900;">${emp.isNotYetJoined ? "-" : `#${emp.rank}`}</td>
                    <td class="td-left" style="font-weight:800;color:#0f172a;">
                        ${escapeHtml(emp.nama)}
                        <div style="font-size:8.5px;font-weight:600;color:#64748b;">NIK: ${escapeHtml(emp.nik)}</div>
                    </td>
                    <td class="td-left" style="font-weight:700;color:#334155;">${escapeHtml(emp.dept)}</td>
                    <td class="td-center">${kehadiranCellHtml}</td>
                    <td class="td-center">${lemburCellHtml}</td>
                    <td class="td-center">${pctCellHtml}</td>
                    <td class="td-center">
                        <span class="badge" style="background:${catStyle.bg};color:${catStyle.text};border:1px solid ${catStyle.border};">${escapeHtml(emp.categoryLabel)}</span>
                    </td>
                    <td class="td-center" style="font-weight:800;color:#3730a3;">${emp.photoProofDays > 0 ? `${emp.photoProofDays} Hari` : "-"}</td>
                    <td class="td-center">
                        ${emp.isNotYetJoined ? `<span style="color:#94a3b8;">-</span>` : `<span style="color:#166534;font-weight:800;">${emp.onTimeDays}</span> / <span style="color:#b45309;font-weight:800;">${emp.lateDays}</span>`}
                    </td>
                    <td class="td-center" style="font-weight:900;color:${emp.isNotYetJoined ? "#94a3b8" : emp.missedWorkdays === 0 ? "#166534" : "#be123c"};">${emp.isNotYetJoined ? "-" : `${emp.missedWorkdays} Hari`}</td>
                    <td class="td-center" style="font-weight:700;color:#334155;">${escapeHtml(emp.lastAttendanceLabel)}</td>
                </tr>
            `;
        })
        .join("");

    return `
        <section class="pdf-section">
            <div class="letterhead">
                <div class="lh-left">
                    ${logoBase64 ? `<img src="${logoBase64}" class="lh-logo" alt="Logo" />` : ""}
                    <div>
                        <h2 class="lh-company">${escapeHtml(company.namaPt)}</h2>
                        <p class="lh-address">${escapeHtml(company.alamatPt || "Sistem Manajemen Kehadiran Tenaga Kerja Digital")}</p>
                    </div>
                </div>
                <div class="lh-right">
                    <div class="doc-tag">RINGKASAN KERAJINAN ABSEN</div>
                    <div class="doc-period">${escapeHtml(periodTitle)}</div>
                </div>
            </div>
            <hr class="hr-thick" />
            <hr class="hr-thin" />

            <div class="title-block">
                <h1>LAPORAN ANALISA KERAJINAN &amp; BUKTI KEHADIRAN KARYAWAN</h1>
                <p>Periode: <strong>${escapeHtml(periodTitle)}</strong> • Acuan: <strong>${totalWorkdaysRef} Hari Kerja (Senin–Jumat)</strong></p>
            </div>

            <div class="kpi-grid">
                <div class="kpi-card">
                    <div class="kpi-label">Karyawan Dianalisa</div>
                    <div class="kpi-val">${kpi.total} Orang</div>
                    <div class="kpi-sub">Rata-rata kehadiran: <strong>${kpi.avgRate}%</strong></div>
                </div>
                <div class="kpi-card" style="background:#f0fdf4;border-color:#bbf7d0;">
                    <div class="kpi-label" style="color:#166534;">Paling Rajin (#1)</div>
                    <div class="kpi-val" style="font-size:12.5px;color:#14532d;">${escapeHtml(kpi.topName)}</div>
                    <div class="kpi-sub" style="color:#166534;font-weight:700;">${escapeHtml(kpi.topRatio)}</div>
                </div>
                <div class="kpi-card" style="background:#eff6ff;border-color:#bfdbfe;">
                    <div class="kpi-label" style="color:#1e40af;">Rajin &amp; Sangat Rajin (≥75%)</div>
                    <div class="kpi-val" style="color:#1e3a8a;">${kpi.diligentCount} Orang</div>
                    <div class="kpi-sub">${kpi.total > 0 ? Math.round((kpi.diligentCount / kpi.total) * 100) : 0}% dari total karyawan</div>
                </div>
                <div class="kpi-card" style="background:#fff1f2;border-color:#fecdd3;">
                    <div class="kpi-label" style="color:#9f1239;">Jarang / Belum Absen (&lt;50%)</div>
                    <div class="kpi-val" style="color:#881337;">${kpi.lowCount} Orang</div>
                    <div class="kpi-sub">Perlu perhatian &amp; evaluasi</div>
                </div>
            </div>

            <table class="pdf-table">
                <thead>
                    <tr>
                        <th style="width:42px;">RANK</th>
                        <th class="left">NAMA KARYAWAN</th>
                        <th class="left">JABATAN / DEPT</th>
                        <th style="width:120px;">KEHADIRAN</th>
                        <th style="width:92px;">LEMBUR</th>
                        <th style="width:82px;">%</th>
                        <th style="width:94px;">KATEGORI</th>
                        <th style="width:72px;">BUKTI FOTO</th>
                        <th style="width:76px;">TEPAT / TELAT</th>
                        <th style="width:72px;">TDK ABSEN</th>
                        <th style="width:84px;">TERAKHIR</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>

            <div class="pdf-footer">
                <span>Halaman Ringkasan — Rincian bukti foto &amp; harian per karyawan tersedia pada halaman berikutnya.</span>
                <span>Dicetak: ${escapeHtml(printedAtStr)} WIB • ${escapeHtml(company.namaPt)}</span>
            </div>
        </section>
    `;
};

const buildEmployeeSectionHtml = (
    emp: DiligencePdfEmployee,
    params: DiligencePdfExportParams,
    logoBase64: string,
    imageCache: Record<string, string>,
    printedAtStr: string
): string => {
    const { company, periodTitle } = params;
    const catStyle = getCategoryColors(emp.category);

    const dayRowsHtml =
        emp.days.length === 0
            ? `<tr><td colspan="8" class="td-center" style="padding:14px;color:#64748b;font-style:italic;">Belum ada catatan kehadiran pada periode ini.</td></tr>`
            : emp.days
                  .map((d, idx) => {
                      const inSrc = d.checkInPhoto ? imageCache[d.checkInPhoto] || "" : "";
                      const outSrc = d.checkOutPhoto ? imageCache[d.checkOutPhoto] || "" : "";
                      const lateSrc = d.lateReasonPhoto ? imageCache[d.lateReasonPhoto] || "" : "";

                      let photoCellHtml = `<span style="color:#94a3b8;">-</span>`;
                      if (inSrc || outSrc || lateSrc) {
                          const cards: string[] = [];
                          if (inSrc) {
                              cards.push(`
                                  <div class="photo-card" style="border-color:#86efac;">
                                      <img src="${inSrc}" alt="Masuk" />
                                      <div class="photo-cap" style="color:#166534;">Masuk</div>
                                  </div>
                              `);
                          }
                          if (outSrc) {
                              cards.push(`
                                  <div class="photo-card" style="border-color:#fda4af;">
                                      <img src="${outSrc}" alt="Pulang" />
                                      <div class="photo-cap" style="color:#9f1239;">Pulang</div>
                                  </div>
                              `);
                          }
                          if (lateSrc) {
                              cards.push(`
                                  <div class="photo-card" style="border-color:#fcd34d;">
                                      <img src="${lateSrc}" alt="Telat" />
                                      <div class="photo-cap" style="color:#92400e;">Telat</div>
                                  </div>
                              `);
                          }
                          photoCellHtml = `<div class="photo-strip">${cards.join("")}</div>`;
                      } else if (
                          d.statusType === "ontime" ||
                          d.statusType === "late" ||
                          d.statusType === "weekend_present"
                      ) {
                          photoCellHtml = `<span class="no-photo-pill">Tanpa Foto (Sync/Manual)</span>`;
                      }

                      let completenessHtml = `<span style="color:#94a3b8;">-</span>`;
                      if (d.isCompleteTap) {
                          completenessHtml = `<span class="badge" style="background:#dcfce7;color:#166534;border:1px solid #bbf7d0;">Lengkap</span>`;
                      } else if (d.isOngoingToday) {
                          completenessHtml = `<span class="badge" style="background:#dbeafe;color:#1e40af;border:1px solid #bfdbfe;">Sedang Kerja</span>`;
                      } else if (d.isForgotCheckOut) {
                          completenessHtml = `<span class="badge" style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;">Lupa Pulang</span>`;
                      }

                      const rowClass =
                          d.statusType === "not_joined"
                              ? "row-not-joined"
                              : d.statusType === "absent"
                              ? "row-absent"
                              : d.statusType === "weekend_present"
                              ? "row-weekend"
                              : "";

                      const infoParts: string[] = [];
                      if (d.shiftName && d.shiftName !== "-") {
                          infoParts.push(`<strong>${escapeHtml(d.shiftName)}</strong>`);
                      }
                      if (d.notes) {
                          infoParts.push(`<span style="font-style:italic;color:#475569;">${escapeHtml(d.notes)}</span>`);
                      } else if (d.locationStr) {
                          infoParts.push(`<span style="color:#64748b;">${escapeHtml(d.locationStr)}</span>`);
                      }

                      return `
                          <tr class="${rowClass}">
                              <td class="td-center" style="font-weight:700;color:#64748b;">${idx + 1}</td>
                              <td class="td-left" style="font-weight:800;color:#0f172a;white-space:nowrap;">${escapeHtml(d.dayLabel)}</td>
                              <td class="td-center">${getStatusBadgeHtml(d.statusType)}</td>
                              <td class="td-center mono" style="color:#15803d;">${escapeHtml(d.checkInStr)}</td>
                              <td class="td-center mono" style="color:#be123c;">${escapeHtml(d.checkOutStr)}</td>
                              <td class="td-center">${photoCellHtml}</td>
                              <td class="td-center">${completenessHtml}</td>
                              <td class="td-left" style="font-size:9px;max-width:210px;word-break:break-word;">${infoParts.length > 0 ? infoParts.join("<br/>") : "-"}</td>
                          </tr>
                      `;
                  })
                  .join("");

    return `
        <section class="pdf-section">
            <div class="letterhead">
                <div class="lh-left">
                    ${logoBase64 ? `<img src="${logoBase64}" class="lh-logo" alt="Logo" />` : ""}
                    <div>
                        <h2 class="lh-company">${escapeHtml(company.namaPt)}</h2>
                        <p class="lh-address">${escapeHtml(company.alamatPt || "Sistem Manajemen Kehadiran Tenaga Kerja Digital")}</p>
                    </div>
                </div>
                <div class="lh-right">
                    <div class="doc-tag">BUKTI KEHADIRAN PER KARYAWAN</div>
                    <div class="doc-period">${escapeHtml(periodTitle)}</div>
                </div>
            </div>
            <hr class="hr-thick" />
            <hr class="hr-thin" />

            <div class="emp-banner">
                <div>
                    <div class="emp-title-line">
                        ${emp.isNotYetJoined ? "" : `#${emp.rank} &nbsp;`}${escapeHtml(emp.nama)}
                        <span class="emp-dept-pill">${escapeHtml(emp.dept)}</span>
                    </div>
                    <div class="emp-meta">
                        NIK: <strong>${escapeHtml(emp.nik)}</strong>${emp.joinDateLabel ? ` • Bergabung: <strong>${escapeHtml(emp.joinDateLabel)}</strong>` : ""} • Periode: <strong>${escapeHtml(periodTitle)}</strong> • Absen Terakhir: <strong>${escapeHtml(emp.lastAttendanceLabel)}</strong>
                    </div>
                </div>
                <div class="emp-ratio-box">
                    ${emp.isNotYetJoined ? `
                        <div>
                            <div class="emp-ratio-label">Status Periode Ini</div>
                            <div class="emp-ratio-main" style="color:#cbd5e1;">Belum Bergabung</div>
                        </div>
                    ` : `
                        <div>
                            <div class="emp-ratio-label">Kehadiran</div>
                            <div class="emp-ratio-main">${emp.weekdayPresentDays} / ${emp.totalWorkdaysRef} Hari</div>
                        </div>
                        <div class="emp-ratio-divider"></div>
                        <div>
                            <div class="emp-ratio-pct">${emp.attendanceRate}%</div>
                            <div class="emp-ratio-cat" style="color:${catStyle.border};">${escapeHtml(emp.categoryLabel)}</div>
                        </div>
                    `}
                </div>
            </div>

            <div class="stat-grid">
                <div class="stat-box" style="background:#f0fdf4;border-color:#bbf7d0;">
                    <div class="stat-box-label" style="color:#166534;">Hadir Kerja</div>
                    <div class="stat-box-val" style="color:#14532d;">${emp.isNotYetJoined ? "Belum Bergabung" : `${emp.weekdayPresentDays} / ${emp.totalWorkdaysRef}`}</div>
                </div>
                <div class="stat-box" style="background:#fff7ed;border-color:#fed7aa;">
                    <div class="stat-box-label" style="color:#9a3412;">Lembur</div>
                    <div class="stat-box-val" style="color:#9a3412;">${emp.weekendPresentDays > 0 ? `${emp.weekendPresentDays} Kali Lembur` : "-"}</div>
                </div>
                <div class="stat-box" style="background:#eef2ff;border-color:#c7d2fe;">
                    <div class="stat-box-label" style="color:#3730a3;">Bukti Foto</div>
                    <div class="stat-box-val" style="color:#312e81;">${emp.photoProofDays} Hari</div>
                </div>
                <div class="stat-box" style="background:#eff6ff;border-color:#bfdbfe;">
                    <div class="stat-box-label" style="color:#1e40af;">Tepat / Telat</div>
                    <div class="stat-box-val" style="color:#1e3a8a;">${emp.onTimeDays} / ${emp.lateDays}</div>
                </div>
                <div class="stat-box" style="background:#f8fafc;border-color:#cbd5e1;">
                    <div class="stat-box-label">Lengkap In/Out</div>
                    <div class="stat-box-val">${emp.completeTapDays} Hari</div>
                </div>
                <div class="stat-box" style="background:#fff1f2;border-color:#fecdd3;">
                    <div class="stat-box-label" style="color:#9f1239;">Tidak Absen</div>
                    <div class="stat-box-val" style="color:#881337;">${emp.isNotYetJoined ? "-" : `${emp.missedWorkdays} Hari`}</div>
                </div>
            </div>

            <table class="pdf-table">
                <thead>
                    <tr>
                        <th style="width:32px;">NO</th>
                        <th class="left" style="width:142px;">HARI &amp; TANGGAL</th>
                        <th style="width:105px;">STATUS</th>
                        <th style="width:58px;">MASUK</th>
                        <th style="width:58px;">PULANG</th>
                        <th style="width:185px;">BUKTI FOTO ABSEN</th>
                        <th style="width:86px;">KELENGKAPAN</th>
                        <th class="left">SHIFT / LOKASI / CATATAN</th>
                    </tr>
                </thead>
                <tbody>
                    ${dayRowsHtml}
                </tbody>
            </table>

            <div class="pdf-footer">
                <span>Bukti Kehadiran: <strong>${escapeHtml(emp.nama)}</strong> (${escapeHtml(emp.dept)}) — Hadir ${emp.weekdayPresentDays} / ${emp.totalWorkdaysRef} Hari (${emp.attendanceRate}%)</span>
                <span>Dicetak: ${escapeHtml(printedAtStr)} WIB • ${escapeHtml(company.namaPt)}</span>
            </div>
        </section>
    `;
};

export async function exportDiligenceHtmlForPrint(
    params: DiligencePdfExportParams
): Promise<{ openedInTab: boolean; fileName: string }> {
    const { employees, company, fileName, action = "preview", onProgress } = params;
    if (employees.length === 0) {
        throw new Error("Tidak ada data karyawan untuk diekspor.");
    }

    onProgress?.("Memuat logo perusahaan...");
    const logoBase64 = company.logoUrl
        ? await fetchImageAsBase64(company.logoUrl, 180, 180, 0.92)
        : "";

    const photoSet = new Set<string>();
    for (const emp of employees) {
        for (const d of emp.days) {
            if (d.checkInPhoto) photoSet.add(d.checkInPhoto);
            if (d.checkOutPhoto) photoSet.add(d.checkOutPhoto);
            if (d.lateReasonPhoto) photoSet.add(d.lateReasonPhoto);
        }
    }

    const photoUrls = Array.from(photoSet);
    const imageCache: Record<string, string> = {};
    const chunkSize = 8;
    for (let i = 0; i < photoUrls.length; i += chunkSize) {
        const chunk = photoUrls.slice(i, i + chunkSize);
        onProgress?.(
            `Memuat bukti foto (${Math.min(i + chunkSize, photoUrls.length)}/${photoUrls.length})...`
        );
        await Promise.all(
            chunk.map(async (rawUrl) => {
                const b64 = await fetchImageAsBase64(rawUrl, 200, 220, 0.85);
                if (b64) imageCache[rawUrl] = b64;
            })
        );
    }

    onProgress?.("Menyusun dokumen HTML siap cetak...");
    const printedAtStr = format(new Date(), "d MMMM yyyy, HH:mm", { locale: id });
    const htmlFileName = fileName.endsWith(".html")
        ? fileName
        : fileName.replace(/\.pdf$/i, "") + ".html";

    const sections: string[] = [];
    if (employees.length > 1) {
        sections.push(buildSummarySectionHtml(params, logoBase64, printedAtStr));
    }
    for (const emp of employees) {
        sections.push(
            buildEmployeeSectionHtml(emp, params, logoBase64, imageCache, printedAtStr)
        );
    }

    const docTitle = escapeHtml(htmlFileName.replace(/\.html$/i, ""));
    const fullHtml = `<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${docTitle}</title>
    <style>${buildPrintStyles(company.themeColor || "#1e3a8a")}</style>
</head>
<body>
    <div class="print-toolbar no-print">
        <div>
            <div class="tb-title">📄 Preview HTML — Bukti Kehadiran &amp; Foto (${employees.length} Karyawan)</div>
            <div class="tb-sub">Klik <strong>Print / Simpan PDF</strong> lalu pilih <em>Save as PDF</em> &amp; aktifkan <em>Background graphics</em> agar hasil PDF tajam &amp; rapi.</div>
        </div>
        <div class="tb-actions">
            <button type="button" class="tb-btn tb-btn-print" onclick="window.print()">🖨️ Print / Simpan PDF (Ctrl+P)</button>
            <button type="button" class="tb-btn tb-btn-download" onclick="downloadSelfHtml()">💾 Unduh File HTML</button>
        </div>
    </div>

    <div class="pages-wrap">
        ${sections.join("\n")}
    </div>

    <script>
        function downloadSelfHtml() {
            var htmlStr = "<!DOCTYPE html>\\n" + document.documentElement.outerHTML;
            var blob = new Blob([htmlStr], { type: "text/html;charset=utf-8" });
            var url = URL.createObjectURL(blob);
            var a = document.createElement("a");
            a.href = url;
            a.download = ${JSON.stringify(htmlFileName)};
            document.body.appendChild(a);
            a.click();
            setTimeout(function() {
                if (a.parentNode) a.parentNode.removeChild(a);
                URL.revokeObjectURL(url);
            }, 5000);
        }
    </script>
</body>
</html>`;

    const blob = new Blob([fullHtml], { type: "text/html;charset=utf-8" });

    if (action === "download") {
        triggerFileDownload(blob, htmlFileName);
        return { openedInTab: false, fileName: htmlFileName };
    }

    // Open in new tab so user can review & print manually to PDF
    const blobUrl = URL.createObjectURL(blob);
    const win = window.open(blobUrl, "_blank");
    if (win) {
        return { openedInTab: true, fileName: htmlFileName };
    }

    // Fallback if popup blocked: download HTML file directly
    triggerFileDownload(blob, htmlFileName);
    return { openedInTab: false, fileName: htmlFileName };
}
