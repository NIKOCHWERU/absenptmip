import { Express, Request, Response, NextFunction } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { exec } from "child_process";
import webpush from "web-push";
import { db, pool } from "./db.js";
import { users, shifts, attendance, leaveRequests, complaints, complaintPhotos, resignations, mutations, warningLetters, systemConfigs, activityLogs, announcements, pushSubscriptions, overtimes } from "../shared/schema.js";
import { eq, ne, and, or, gte, lte, desc, sql, isNotNull, isNull, inArray } from "drizzle-orm";

import { isAuthenticated, isAdmin, isSuperAdmin, hashPassword } from "./auth.js";
import { uploadFile, isDriveConfigured, buildDriveFilename, DriveFolder, downloadFileStream } from "./services/googleDrive.js";

// Configure web-push
const vapidPublicKey = process.env.VAPID_PUBLIC_KEY || "";
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY || "";

if (vapidPublicKey && vapidPrivateKey) {
  webpush.setVapidDetails(
    'mailto:admin@absensikaryawan.com',
    vapidPublicKey,
    vapidPrivateKey
  );
} else {
  console.warn("VAPID keys are missing. Web Push will not work.");
}

// Setup storage folder
const uploadDir = path.resolve(process.cwd(), "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const cacheDir = path.resolve(uploadDir, "gdrive-cache");
if (!fs.existsSync(cacheDir)) {
  fs.mkdirSync(cacheDir, { recursive: true });
}

function toTitleCase(str: string | null | undefined): string {
  if (!str) return "-";
  return str.toLowerCase().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

import { format } from "date-fns";
import { id } from "date-fns/locale";

function safeFormatDate(dateVal: any, formatStr: string, opts?: any): string {
  if (!dateVal) return "-";
  try {
    const d = typeof dateVal === 'string' || typeof dateVal === 'number' ? new Date(dateVal) : dateVal;
    if (isNaN(d.getTime())) return String(dateVal);
    return format(d, formatStr, opts || { locale: id });
  } catch (_) {
    return String(dateVal);
  }
}

async function getCompanyConfigs() {
  try {
    const dbConfigs = await db.select().from(systemConfigs);
    const configMap = new Map(dbConfigs.map(c => [c.key, c.value]));
    const rawLogo = configMap.get("logoUrl");
    const logoUrl = (rawLogo && rawLogo !== "/logo_elok_buah.jpg") ? rawLogo : "";
    const rawAlamat = configMap.get("alamatPt");
    const alamatPt = rawAlamat ? rawAlamat : (process.env.VITE_ALAMAT_PT || "");

    return {
      namaPt: configMap.get("namaPt") || process.env.VITE_NAMA_PT || "PT MEKANO INDUSTRIAL PRESISI",
      singkatanPt: configMap.get("singkatanPt") || process.env.VITE_SINGKATAN_PT || "PT MIP",
      logoUrl,
      alamatPt,
      nomorTelepon: configMap.get("nomorTelepon") || "",
      emailCompany: configMap.get("emailCompany") || ""
    };
  } catch (err) {
    return {
      namaPt: process.env.VITE_NAMA_PT || "PT MEKANO INDUSTRIAL PRESISI",
      singkatanPt: process.env.VITE_SINGKATAN_PT || "PT MIP",
      logoUrl: "",
      alamatPt: process.env.VITE_ALAMAT_PT || "",
      nomorTelepon: "",
      emailCompany: ""
    };
  }
}

function formatImageUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://')) return url;
  if (url.startsWith('/api/') || url.startsWith('/uploads/')) return url;
  if (url.length > 15 && !url.includes('/')) return `/api/gdrive-img/${url}`;
  if (!url.startsWith('/')) return `/api/images/${url}`;
  return url;
}

async function generateAndSaveSplDocument(data: {
  splNumber: string;
  employeeName: string;
  employeeNik: string;
  employeePosition?: string | null;
  employeeBranch?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  description: string;
  assignedBy?: string | null;
  referenceItems?: { url: string; caption?: string }[] | null;
  initialProofUrl?: string | null;
  finalProofUrl?: string | null;
  finalDescription?: string | null;
  companyInfo?: {
    namaPt: string;
    logoUrl: string;
    alamatPt: string;
    nomorTelepon?: string;
    emailCompany?: string;
  };
}): Promise<string> {
  const company = data.companyInfo || await getCompanyConfigs();
  const cleanSplNum = data.splNumber.replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `spl_official_${cleanSplNum}.html`;
  const filePath = path.join(uploadDir, filename);

  const startHhMm = data.startTime.length === 5 ? data.startTime : safeFormatDate(data.startTime, "HH:mm");
  const endHhMm = data.endTime.length === 5 ? data.endTime : safeFormatDate(data.endTime, "HH:mm");
  const formattedDate = safeFormatDate(data.date, "EEEE, d MMMM yyyy");

  const refItems = data.referenceItems || [];

  const htmlContent = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=794, initial-scale=0.45, maximum-scale=5.0, user-scalable=yes">
  <title>Surat Perintah Lembur - ${company.namaPt}</title>
  <style>
    @page { size: A4; margin: 8mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #525659;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #1e293b;
      display: flex;
      justify-content: center;
      align-items: flex-start;
    }
    .page-wrapper {
      padding: 16px;
      width: 100%;
      display: flex;
      justify-content: center;
    }
    .card {
      width: 760px;
      min-width: 760px;
      background: #ffffff;
      border: none;
      border-radius: 8px;
      padding: 24px 28px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.2);
      box-sizing: border-box;
      margin: 0 auto;
    }
    .letterhead { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
    .logo-img { height: 50px; max-width: 140px; object-fit: contain; flex-shrink: 0; }
    .company-block { text-align: right; flex-grow: 1; margin-left: 15px; }
    .company-block h1 { font-size: 19px; font-weight: 900; text-transform: uppercase; margin: 0 0 2px 0; color: #0f172a; letter-spacing: 0.5px; }
    .company-block .alamat { font-size: 11px; font-weight: normal; color: #475569; line-height: 1.3; }
    .hr-thick { border: none; border-top: 2.5px solid #0f172a; margin: 6px 0 2px; }
    .hr-thin  { border: none; border-top: 1px solid #cbd5e1; margin-bottom: 14px; }
    .doc-title { text-align: center; margin: 12px 0 16px 0; }
    .doc-title h2 { margin: 0; font-size: 16px; font-weight: 900; color: #1e40af; text-transform: uppercase; text-decoration: underline; letter-spacing: 1px; }
    .section-title { background: #eff6ff; color: #1e40af; font-weight: 800; padding: 5px 12px; font-size: 11px; text-transform: uppercase; border-left: 4px solid #2563eb; border-radius: 3px; margin: 14px 0 10px 0; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 11.5px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 10px; text-align: left; }
    th { background: #f8fafc; font-weight: 700; color: #334155; width: 30%; }
    .ref-grid { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; margin-top: 8px; }
    .ref-card { border: 1px solid #fed7aa; border-radius: 8px; padding: 6px; background: #fff8f1; text-align: center; flex: 1; min-width: 150px; max-width: 48%; }
    .ref-card img { max-width: 100%; max-height: 240px; height: auto; object-fit: contain; border-radius: 6px; }
    .ref-caption { font-weight: bold; font-size: 10.5px; margin: 4px 0 2px 0; color: #c2410c; }
    .proof-grid { display: flex; gap: 12px; margin-top: 8px; }
    .proof-card { flex: 1; text-align: center; border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px; background: #f8fafc; }
    .proof-card img { max-width: 100%; max-height: 240px; height: auto; object-fit: contain; border-radius: 6px; }
    .footer { margin-top: 16px; text-align: center; font-size: 9.5px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 8px; }
    @media print {
      html, body { background: white; }
      .page-wrapper { padding: 0; }
      .card { border: none; padding: 0; box-shadow: none; width: 100%; }
    }
  </style>
</head>
<body>
  <div class="page-wrapper">
    <div class="card">
      <!-- Kop Surat Resmi Dynamic dari Setting App -->
      <div class="letterhead">
        ${company.logoUrl ? `<img src="${formatImageUrl(company.logoUrl)}" class="logo-img" alt="Logo Perusahaan" onerror="this.style.display='none'" />` : ''}
        <div class="company-block">
          <h1>${company.namaPt}</h1>
          ${company.alamatPt ? `<div class="alamat">${company.alamatPt}</div>` : ''}
        </div>
      </div>
      <hr class="hr-thick" />
      <hr class="hr-thin" />

    <!-- Judul Dokumen -->
    <div class="doc-title">
      <h2>SURAT PERINTAH LEMBUR (SPL)</h2>
    </div>

    <div style="font-size: 11px; text-align: justify; margin-bottom: 12px; line-height: 1.5; color: #334155; background: #f8fafc; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #0f172a;">
      Dengan ini Manajemen / Pimpinan <strong>${company.namaPt}</strong> memberikan Perintah Kerja Lembur kepada Tenaga Kerja / Penerima Perintah tersebut di bawah ini untuk melaksanakan tugas/pekerjaan lembur sesuai dengan rincian instruksi berikut:
    </div>

    <!-- Data Karyawan -->
    <div class="section-title">I. IDENTITAS TENAGA KERJA / PENERIMA PERINTAH</div>
    <table>
      <tr><th>Nama Karyawan</th><td><strong style="font-size: 12px; color: #0f172a;">${toTitleCase(data.employeeName)}</strong></td></tr>
      <tr><th>Nomor Induk Karyawan (NIK)</th><td><strong>${data.employeeNik}</strong></td></tr>
      <tr><th>Jabatan</th><td>${toTitleCase(data.employeePosition)}</td></tr>
      <tr><th>Cabang / Unit Kerja</th><td>${toTitleCase(data.employeeBranch)}</td></tr>
    </table>

    <!-- Detail Penugasan -->
    <div class="section-title">II. RINCIAN INSTRUKSI PENUGASAN LEMBUR</div>
    <table>
      <tr><th>Hari & Tanggal</th><td><strong>${formattedDate}</strong></td></tr>
      <tr><th>Waktu Lembur</th><td><strong style="color: #ea580c;">${startHhMm} - ${endHhMm} WIB</strong></td></tr>
      <tr><th>Uraian Tugas / Instruksi</th><td><em>"${data.description || 'Pelaksanaan Pekerjaan Lembur Operasional'}"</em></td></tr>
    </table>

    ${refItems.length > 0 ? `
    <div class="section-title">III. GAMBAR REFERENSI & PANDUAN KERJA ADMIN (${refItems.length} GAMBAR)</div>
    <div class="ref-grid">
      ${refItems.map((item, idx) => `
        <div class="ref-card">
          <p class="ref-caption">📷 ${item.caption || `Panduan #${idx + 1}`}</p>
          <img src="${formatImageUrl(item.url)}" alt="Gambar Referensi ${idx + 1}">
        </div>
      `).join('')}
    </div>
    ` : ''}

    ${(data.initialProofUrl || data.finalProofUrl) ? `
    <div class="section-title">${refItems.length > 0 ? 'IV' : 'III'}. BUKTI DOKUMENTASI FOTO KARYAWAN</div>
    <div class="proof-grid">
      ${data.initialProofUrl ? `
        <div class="proof-card">
          <p style="font-weight:bold; font-size:9.5px; margin:0 0 3px 0; color:#1e40af;">Bukti Awal Lembur</p>
          <img src="${formatImageUrl(data.initialProofUrl)}" alt="Bukti Awal">
        </div>
      ` : ''}
      ${data.finalProofUrl ? `
        <div class="proof-card">
          <p style="font-weight:bold; font-size:9.5px; margin:0 0 3px 0; color:#16a34a;">Bukti Selesai Lembur</p>
          <img src="${formatImageUrl(data.finalProofUrl)}" alt="Bukti Selesai">
          ${data.finalDescription ? `<p style="font-size:9px; color:#475569; margin:2px 0 0 0;"><em>"${data.finalDescription}"</em></p>` : ''}
        </div>
      ` : ''}
    </div>
    ` : ''}

    <div class="footer">
      Dokumen Surat Perintah Lembur ini secara otomatis dibuat resmi dan sah melalui Sistem Informasi Absensi ${company.namaPt}.
    </div>
  </div>
 </div>
  <script>
    function waitForImagesAndPrint() {
      var imgs = Array.from(document.getElementsByTagName('img'));
      if (imgs.length === 0) {
        doPrint();
        return;
      }
      var loaded = 0;
      function checkDone() {
        loaded++;
        if (loaded >= imgs.length) {
          doPrint();
        }
      }
      function doPrint() {
        if (window.location.search.includes('print=1') || window.location.search.includes('download=1')) {
          setTimeout(function() { window.print(); }, 400);
        }
      }
      imgs.forEach(function(img) {
        if (img.complete && img.naturalWidth !== 0) {
          checkDone();
        } else {
          img.addEventListener('load', checkDone);
          img.addEventListener('error', checkDone);
        }
      });
      setTimeout(doPrint, 3000);
    }

    window.onload = function() {
      waitForImagesAndPrint();
    };
  </script>
</body>
</html>`;

  fs.writeFileSync(filePath, htmlContent, "utf-8");
  const localUrl = `/uploads/${filename}`;

  if (isDriveConfigured) {
    try {
      const cleanName = data.employeeName.replace(/[^a-zA-Z0-9]/g, '_');
      const driveFilename = `${cleanName}_${safeFormatDate(data.date, "yyyy-MM-dd")}_SuratPerintahLembur_${cleanSplNum}.html`;
      const fileBuffer = fs.readFileSync(filePath);
      await uploadFile(fileBuffer, driveFilename, "text/html", "Lembur");
    } catch (err: any) {
      console.error("GDrive upload for SPL document failed, using local path:", err.message);
    }
  }

  return localUrl;
}

async function processSingleUpload(
  file: Express.Multer.File | undefined,
  actionType: 'clockIn' | 'breakStart' | 'breakEnd' | 'clockOut' | 'lateReason' | 'complaint' | 'document' | 'profile' | 'overtimeSPL' | 'overtimeInitial' | 'overtimeFinal',
  fullName: string,
  docLabel?: string, // e.g. 'KTP', 'NPWP', 'BPJS', 'Profil'
  base64Data?: string | null
): Promise<string | null> {
  let fileBuffer: Buffer;
  let mimeType: string;
  let filename: string;
  let localPath: string;
  let tempFilePath: string | null = null;

  if (file) {
    fileBuffer = fs.readFileSync(file.path);
    mimeType = file.mimetype;
    filename = file.filename;
    localPath = `/api/images/${filename}`;
    tempFilePath = file.path;
  } else if (base64Data && base64Data.startsWith('data:image')) {
    const matches = base64Data.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (matches && matches.length === 3) {
      mimeType = matches[1];
      fileBuffer = Buffer.from(matches[2], 'base64');
      const ext = mimeType.split('/')[1] || 'jpg';
      filename = `attendance-${Date.now()}-${Math.round(Math.random() * 1e9)}.${ext}`;
      localPath = `/api/images/${filename}`;
      // Save locally first
      const fullLocalPath = path.join(uploadDir, filename);
      fs.writeFileSync(fullLocalPath, fileBuffer);
    } else {
      return null;
    }
  } else {
    return null;
  }

  let targetFolder: DriveFolder = 'Absensi';
  if (actionType === 'document' || actionType === 'profile') {
    targetFolder = 'Dokumen';
  } else if (actionType === 'complaint') {
    targetFolder = 'Pengaduan';
  } else if (actionType === 'overtimeSPL' || actionType === 'overtimeInitial' || actionType === 'overtimeFinal') {
    targetFolder = 'Lembur';
  }
  const driveFolder: DriveFolder = targetFolder;

  if (isDriveConfigured) {
    try {
      const driveFilename = buildDriveFilename(fullName, actionType, docLabel);
      const result = await uploadFile(fileBuffer, driveFilename, mimeType, driveFolder);
      // Clean up local temp file after successful Drive upload
      if (tempFilePath) {
        try { fs.unlinkSync(tempFilePath); } catch (_) { /* ignore */ }
      } else {
        try { fs.unlinkSync(path.join(uploadDir, filename)); } catch (_) { /* ignore */ }
      }
      // Return only the Drive file ID (raw) — client will resolve it
      return result.fileId;
    } catch (err: any) {
      console.error("GDrive upload failed, using local storage:", err.message);
      return localPath;
    }
  }
  return localPath;
}


const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({ storage });

async function autoCloseExpiredSessions(userId: number) {
  // Pulang Otomatis dinonaktifkan total (Karyawan wajib absen pulang secara manual)
  return;
}

export function getShiftResetTime(checkInTime?: string | null): { hour: number; minute: number; timeStr: string } {
  const [hStr, mStr] = (checkInTime || "07:00").split(":");
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr || "0", 10);
  // Reset absensi minimal 1 jam sebelum mulai shift:
  // misal 07:00 -> 06:00 (jam 6 pagi), 12:00 -> 11:00 (jam 11 siang)
  const resetHour = !isNaN(h) ? (h - 1 + 24) % 24 : 6;
  const resetMinute = !isNaN(m) ? m : 0;
  const timeStr = `${String(resetHour).padStart(2, "0")}:${String(resetMinute).padStart(2, "0")}`;
  return { hour: resetHour, minute: resetMinute, timeStr };
}

export function getShiftDate(shiftCheckInTime?: string | null, targetDate?: Date): string {
  const now = targetDate || new Date();
  const jakartaTime = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
  const hours = jakartaTime.getHours();
  const minutes = jakartaTime.getMinutes();
  const currentTotalMins = hours * 60 + minutes;

  // Waktu reset absensi minimal 1 jam sebelum shift dimulai
  const { hour: resetH, minute: resetM } = getShiftResetTime(shiftCheckInTime);
  const resetTotalMins = resetH * 60 + resetM;

  // Jika waktu sekarang belum mencapai waktu reset shift,
  // maka sesi absensi masih milik tanggal kerja sebelumnya (kemarin)
  // Batas pergantian hari absensi baru adalah pukul 03:30 WIB dini hari (210 menit),
  // agar absen pagi (jam 04:00 / 05:00 / 06:00 / 07:00) selalu tercatat di tanggal HARI INI
  if (currentTotalMins < 210) {
    jakartaTime.setDate(jakartaTime.getDate() - 1);
  }

  const y = jakartaTime.getFullYear();
  const m = String(jakartaTime.getMonth() + 1).padStart(2, '0');
  const d = String(jakartaTime.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getAdminDate(shiftCheckInTime?: string | null, targetDate?: Date): string {
  return getShiftDate(shiftCheckInTime, targetDate);
}

async function getEffectiveShiftForUser(userId: number, shiftIdHint?: number | null): Promise<any | null> {
  if (shiftIdHint && Number(shiftIdHint) > 0) {
    const [found] = await db.select().from(shifts).where(eq(shifts.id, Number(shiftIdHint))).limit(1);
    if (found) return found;
  }

  // Cek sesi absensi yang sedang aktif (belum checkout)
  const [activeAtt] = await db.select().from(attendance)
    .where(and(eq(attendance.userId, userId), isNull(attendance.checkOut)))
    .orderBy(desc(attendance.id))
    .limit(1);
  if (activeAtt?.shiftId) {
    const [found] = await db.select().from(shifts).where(eq(shifts.id, activeAtt.shiftId)).limit(1);
    if (found) return found;
  }

  // Cek shift karyawan di tabel users
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (user?.shift) {
    const [found] = await db.select().from(shifts).where(or(
      eq(shifts.name, user.shift),
      sql`CAST(${shifts.id} AS CHAR) = ${user.shift}`
    )).limit(1);
    if (found) return found;
  }

  // Cek riwayat absensi terbaru
  const [recentAtt] = await db.select().from(attendance)
    .where(eq(attendance.userId, userId))
    .orderBy(desc(attendance.id))
    .limit(1);
  if (recentAtt?.shiftId) {
    const [found] = await db.select().from(shifts).where(eq(shifts.id, recentAtt.shiftId)).limit(1);
    if (found) return found;
  }

  // Default ke shift pertama atau null
  const [firstShift] = await db.select().from(shifts).limit(1);
  return firstShift || null;
}

function getShiftDeptKey(shiftName?: string | null): string {
  if (!shiftName) return "";
  return shiftName
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(shift|shif|long\s*shift|longshift|reguler|regular|pagi|siang|sore|malam|middle|normal)\b/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/[^a-z]+/g, " ")
    .trim();
}

async function resolveUserOwnShift(userId: number): Promise<{ shiftName: string | null; shiftId: number | null }> {
  const [user] = await db.select({ shift: users.shift }).from(users).where(eq(users.id, userId)).limit(1);
  let shiftName = user?.shift && user.shift.trim() !== "" && user.shift.trim() !== "-" ? user.shift.trim() : null;

  if (!shiftName) {
    const recentRows = await db
      .select({ date: attendance.date, shift: attendance.shift, shiftId: attendance.shiftId })
      .from(attendance)
      .where(eq(attendance.userId, userId))
      .orderBy(desc(attendance.date), desc(attendance.id))
      .limit(20);

    for (const r of recentRows) {
      const dStr = r.date instanceof Date ? r.date.toISOString().split("T")[0] : String(r.date).split("T")[0];
      const dow = dStr ? new Date(`${dStr}T12:00:00+07:00`).getDay() : -1;
      if (dow === 0 || dow === 6) continue;
      if (r.shift && r.shift.trim() !== "" && r.shift.trim() !== "-") {
        shiftName = r.shift.trim();
        break;
      }
    }
  }

  if (!shiftName) {
    return { shiftName: null, shiftId: null };
  }

  const [matched] = await db
    .select({ id: shifts.id, name: shifts.name })
    .from(shifts)
    .where(or(eq(shifts.name, shiftName), sql`CAST(${shifts.id} AS CHAR) = ${shiftName}`))
    .limit(1);

  return {
    shiftName: matched?.name || shiftName,
    shiftId: matched?.id || null,
  };
}

export function registerRoutes(app: Express) {
  
  // Dynamic Manifest serving for PWA
  app.get("/manifest.json", async (req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const dbConfigs = await db.select().from(systemConfigs);
      const configMap = new Map(dbConfigs.map(c => [c.key, c.value]));
      
      const name = configMap.get("namaPt") || process.env.VITE_NAMA_PT || "PT MEKANO INDUSTRIAL PRESISI";
      const shortName = configMap.get("singkatanPt") || process.env.VITE_SINGKATAN_PT || "PT MIP";
      const description = configMap.get("deskripsiPwa") || "Sistem Absensi Karyawan Digital";
      const logo = configMap.get("logoUrl") || "/icon-192.png";

      res.json({
        name: `Absensi ${shortName}`,
        short_name: `Absensi ${shortName}`,
        description,
        start_url: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          {
            src: logo,
            sizes: "192x192",
            type: "image/png"
          },
          {
            src: logo,
            sizes: "512x512",
            type: "image/png"
          }
        ]
      });
    } catch (e) {
      res.json({
        name: process.env.VITE_NAMA_PT || "PT MEKANO INDUSTRIAL PRESISI",
        short_name: process.env.VITE_SINGKATAN_PT || "PT MIP",
        start_url: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png"
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png"
          }
        ]
      });
    }
  });
  
  // Image retrieval and proxy (with CORS headers)
  app.get("/api/images/:id", (req: Request, res: Response) => {
    const filename = req.params.id as string;
    // Prevent directory traversal
    const safeFilename = path.basename(filename);
    const filePath = path.join(uploadDir, safeFilename);

    if (fs.existsSync(filePath)) {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.setHeader("Content-Type", "image/jpeg");
      return res.sendFile(filePath);
    }
    
    // Check inside cache folder too
    const cachePath = path.join(cacheDir, safeFilename);
    if (fs.existsSync(cachePath)) {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.setHeader("Content-Type", "image/jpeg");
      return res.sendFile(cachePath);
    }

    return res.status(404).json({ message: "Gambar tidak ditemukan" });
  });

  // Serves images without extension suffix in the URL (Bypasses Nginx static caching/hijacking rules)
  app.get("/api/images-static/:id", (req: Request, res: Response) => {
    const safeId = path.basename(req.params.id);
    try {
      const files = fs.readdirSync(uploadDir);
      const matchingFile = files.find(f => f.startsWith(safeId));

      if (matchingFile) {
        const filePath = path.join(uploadDir, matchingFile);
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
        
        const ext = path.extname(matchingFile).toLowerCase();
        if (ext === ".png") res.setHeader("Content-Type", "image/png");
        else if (ext === ".gif") res.setHeader("Content-Type", "image/gif");
        else if (ext === ".webp") res.setHeader("Content-Type", "image/webp");
        else res.setHeader("Content-Type", "image/jpeg");

        return res.sendFile(filePath);
      }
    } catch (err) {
      // ignore
    }
    return res.status(404).json({ message: "Gambar tidak ditemukan" });
  });

  // Client Upload endpoint for direct AJAX/fetch
  app.post("/api/upload-direct", upload.single("photo"), async (req: Request, res: Response) => {
    if (!req.file) {
      return res.status(400).json({ message: "Tidak ada file yang diunggah" });
    }
    const type = (req.query.type as any) || "document";
    const user = req.user ? ((req.user as any).fullName || (req.user as any).username) : "guest";
    const url = await processSingleUpload(req.file, type, user);
    res.json({ url, filename: req.file.filename });
  });

  // Dedicated local-only upload endpoint for Company Logo (bypasses Google Drive)
  app.post("/api/admin/upload-logo", isAuthenticated, isSuperAdmin, upload.single("logo"), (req: Request, res: Response) => {
    if (!req.file) {
      return res.status(400).json({ message: "Tidak ada file logo yang diunggah" });
    }
    const ext = path.extname(req.file.filename);
    const idWithoutExt = path.basename(req.file.filename, ext);
    res.json({ url: `/api/images-static/${idWithoutExt}`, filename: req.file.filename });
  });

  // Google Drive proxy thumbnail endpoint
  app.get("/api/gdrive-img/:id", async (req: Request, res: Response) => {
    const fileId = req.params.id;
    if (!fileId || fileId.includes("/") || fileId.includes("\\")) {
      return res.status(400).json({ message: "ID File tidak valid" });
    }

    const safeFileId = path.basename(fileId);
    const cachePath = path.join(cacheDir, `${safeFileId}.jpg`);

    // 1. If local cache exists, serve it immediately
    if (fs.existsSync(cachePath)) {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.setHeader("Content-Type", "image/jpeg");
      return res.sendFile(cachePath);
    }

    // 2. Fetch from Google Drive API using authenticated client if configured
    if (isDriveConfigured) {
      try {
        const stream = await downloadFileStream(safeFileId);
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
        res.setHeader("Content-Type", "image/jpeg"); // Assume jpeg for simplicity
        
        const chunks: Buffer[] = [];
        stream.on('data', (chunk: Buffer) => chunks.push(chunk));
        stream.on('end', () => {
          const buffer = Buffer.concat(chunks);
          fs.writeFile(cachePath, buffer, (err) => {
            if (err) console.error("Cache write error:", err);
          });
          res.send(buffer);
        });
        stream.on('error', (err: any) => {
          console.error("GDrive stream error:", err);
          res.status(500).json({ message: "Gagal memproses gambar Drive" });
        });
      } catch (err: any) {
        console.error("GDrive download error:", err.message);
        res.status(404).json({ message: "Gambar tidak ditemukan di Drive" });
      }
      return;
    }

    // 3. Fallback to public thumbnail API if not configured
    const driveUrl = `https://drive.google.com/thumbnail?id=${safeFileId}&sz=w800`;

    import("https").then((https) => {
      const handleRequest = (url: string, redirectCount = 0) => {
        if (redirectCount > 5) {
          return res.status(500).json({ message: "Terlalu banyak redirect" });
        }

        const mod = https;
        mod.get(url, (proxyRes) => {
          // Follow redirects
          if ((proxyRes.statusCode === 301 || proxyRes.statusCode === 302) && proxyRes.headers.location) {
            return handleRequest(proxyRes.headers.location, redirectCount + 1);
          }

          if (proxyRes.statusCode !== 200) {
             return res.status(proxyRes.statusCode || 404).json({ message: "Gambar tidak ditemukan di Drive" });
          }

          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
          res.setHeader("Content-Type", proxyRes.headers["content-type"] || "image/jpeg");

          const chunks: any[] = [];
          proxyRes.on("data", (chunk) => {
            chunks.push(chunk);
          });

          proxyRes.on("end", () => {
            const buffer = Buffer.concat(chunks);
            fs.writeFile(cachePath, buffer, (err) => {
              if (err) console.error("Cache write error:", err);
            });
            res.send(buffer);
          });
        }).on("error", (err) => {
          console.error("GDrive proxy error:", err);
          return res.status(500).json({ message: "Gagal memproses gambar Drive" });
        });
      };

      handleRequest(driveUrl);
    });
  });

  // Dynamic application configuration endpoint
  app.get("/api/config", async (req: Request, res: Response) => {
    try {
      const dbConfigs = await db.select().from(systemConfigs);
      const configMap: Record<string, string> = {};
      dbConfigs.forEach(cfg => {
        configMap[cfg.key] = cfg.value;
      });

      res.json({
        namaPt: configMap["namaPt"] ?? process.env.VITE_NAMA_PT ?? "PT ABCD",
        singkatanPt: configMap["singkatanPt"] ?? process.env.VITE_SINGKATAN_PT ?? "PT ABC",
        deskripsiPwa: configMap["deskripsiPwa"] ?? process.env.VITE_DESKRIPSI_PWA ?? "Aplikasi Absensi Tenaga Kerja",
        alamatPt: configMap["alamatPt"] ?? "",
        logoUrl: configMap["logoUrl"] ?? process.env.VITE_LOGO_FILE ?? "",
        logoInisial: configMap["logoInisial"] ?? process.env.VITE_LOGO_INISIAL ?? "",
        rekapPrefix: configMap["rekapPrefix"] ?? process.env.VITE_REKAP_FILE_PREFIX ?? "REKAP_ABSENSI",
        cutoffStartDay: Number(configMap["cutoffStartDay"] ?? 21),
        cutoffEndDay: Number(configMap["cutoffEndDay"] ?? 20),
        themePrimary: configMap["themePrimary"] ?? process.env.VITE_THEME_PRIMARY_HSL ?? "24 95% 53%",
        themeSecondary: configMap["themeSecondary"] ?? process.env.VITE_THEME_SECONDARY_HSL ?? "24 95% 43%",
        themeAccent: configMap["themeAccent"] ?? process.env.VITE_THEME_ACCENT_HSL ?? "24 95% 93%",
        themeBackground: configMap["themeBackground"] ?? process.env.VITE_THEME_BACKGROUND_HSL ?? "0 0% 100%",
        themeSidebarAccent: configMap["themeSidebarAccent"] ?? process.env.VITE_THEME_SIDEBAR_ACCENT_HSL ?? "24 95% 97%",
        features: {
          leave: (configMap["feature_leave"] ?? process.env.FEATURE_LEAVE) !== "false",
          recap: (configMap["feature_recap"] ?? process.env.FEATURE_RECAP) !== "false",
          complaint: (configMap["feature_complaint"] ?? process.env.FEATURE_COMPLAINT) !== "false",
          info: (configMap["feature_info"] ?? process.env.FEATURE_INFO) !== "false",
          mutation: (configMap["feature_mutation"] ?? process.env.FEATURE_MUTATION) !== "false",
          warningLetter: (configMap["feature_warningLetter"] ?? process.env.FEATURE_WARNING_LETTER) !== "false",
          shift: (configMap["feature_shift"] ?? process.env.FEATURE_SHIFT) !== "false",
          resignation: (configMap["feature_resignation"] ?? process.env.FEATURE_RESIGNATION) !== "false",
          break: (configMap["feature_break"] ?? process.env.FEATURE_BREAK) !== "false",
        },
        isDriveConfigured,
        overtimeBreakMap: (() => { try { return JSON.parse(configMap["overtimeBreakMap"] || "{}"); } catch { return {}; } })()
      });
    } catch (err) {
      console.error("Failed to load config:", err);
      res.json({
        namaPt: process.env.VITE_NAMA_PT || "PT ABCD",
        singkatanPt: process.env.VITE_SINGKATAN_PT || "PT ABC",
        deskripsiPwa: process.env.VITE_DESKRIPSI_PWA || "Aplikasi Absensi Tenaga Kerja",
        alamatPt: process.env.VITE_ALAMAT_PT || "",
        logoUrl: process.env.VITE_LOGO_FILE || "",
        logoInisial: process.env.VITE_LOGO_INISIAL || "",
        rekapPrefix: process.env.VITE_REKAP_FILE_PREFIX || "REKAP_ABSENSI",
        cutoffStartDay: 21,
        cutoffEndDay: 20,
        features: {
          leave: process.env.FEATURE_LEAVE !== "false",
          recap: process.env.FEATURE_RECAP !== "false",
          complaint: process.env.FEATURE_COMPLAINT !== "false",
          info: process.env.FEATURE_INFO !== "false",
          mutation: process.env.FEATURE_MUTATION !== "false",
          warningLetter: process.env.FEATURE_WARNING_LETTER !== "false",
          shift: process.env.FEATURE_SHIFT !== "false",
          resignation: process.env.FEATURE_RESIGNATION !== "false",
          break: process.env.FEATURE_BREAK !== "false",
        },
        isDriveConfigured
      });
    }
  });

  // Admin endpoint to save configuration
  app.post("/api/admin/config", isAuthenticated, isSuperAdmin, async (req: Request, res: Response) => {
    try {
      const {
        namaPt, singkatanPt, deskripsiPwa, alamatPt, logoUrl, logoInisial, rekapPrefix,
        cutoffStartDay, cutoffEndDay,
        themePrimary, themeSecondary, themeAccent, themeBackground, themeSidebarAccent,
        features
      } = req.body;

      const configsToSave: { key: string; value: string }[] = [];
      if (namaPt !== undefined) configsToSave.push({ key: "namaPt", value: String(namaPt) });
      if (singkatanPt !== undefined) configsToSave.push({ key: "singkatanPt", value: String(singkatanPt) });
      if (deskripsiPwa !== undefined) configsToSave.push({ key: "deskripsiPwa", value: String(deskripsiPwa) });
      if (alamatPt !== undefined) configsToSave.push({ key: "alamatPt", value: String(alamatPt) });
      if (logoUrl !== undefined) configsToSave.push({ key: "logoUrl", value: String(logoUrl) });
      if (logoInisial !== undefined) configsToSave.push({ key: "logoInisial", value: String(logoInisial) });
      if (rekapPrefix !== undefined) configsToSave.push({ key: "rekapPrefix", value: String(rekapPrefix) });
      if (cutoffStartDay !== undefined) configsToSave.push({ key: "cutoffStartDay", value: String(cutoffStartDay) });
      if (cutoffEndDay !== undefined) configsToSave.push({ key: "cutoffEndDay", value: String(cutoffEndDay) });
      if (themePrimary !== undefined) configsToSave.push({ key: "themePrimary", value: String(themePrimary) });
      if (themeSecondary !== undefined) configsToSave.push({ key: "themeSecondary", value: String(themeSecondary) });
      if (themeAccent !== undefined) configsToSave.push({ key: "themeAccent", value: String(themeAccent) });
      if (themeBackground !== undefined) configsToSave.push({ key: "themeBackground", value: String(themeBackground) });
      if (themeSidebarAccent !== undefined) configsToSave.push({ key: "themeSidebarAccent", value: String(themeSidebarAccent) });

      if (features && typeof features === "object") {
        Object.entries(features).forEach(([key, value]) => {
          configsToSave.push({ key: `feature_${key}`, value: value ? "true" : "false" });
        });
      }

      const conn = await pool.getConnection();
      try {
        for (const cfg of configsToSave) {
          await conn.query(
            "INSERT INTO system_configs (`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)",
            [cfg.key, cfg.value]
          );
        }
        // Log to Activity Logs
        await db.insert(activityLogs).values({
          userId: (req.user as any).id,
          action: "MENGUBAH_SISTEM_KONFIG",
          details: "Memperbarui konfigurasi sistem/tema warna perusahaan",
        });
      } finally {
        conn.release();
      }

      res.json({ message: "Konfigurasi sistem berhasil diperbarui" });
    } catch (err: any) {
      console.error("Failed to save config:", err);
      res.status(500).json({ message: "Gagal memperbarui konfigurasi: " + err.message });
    }
  });

  // 0. Verify Employee Registration Code
  app.post("/api/verify-registration-code", async (req: Request, res: Response) => {
    const { code } = req.body || {};
    if (String(code || "").trim().toUpperCase() === "DAFTARPTMIPKRW") {
      return res.json({ valid: true });
    }
    return res.status(403).json({
      valid: false,
      message: "Kode Pendaftaran salah! Silakan minta Kode Pendaftaran resmi ke HRD / Admin PT MIP.",
    });
  });

  // 1. Complete Employee Registration
  app.post(
    "/api/register",
    upload.fields([
      { name: "ktpPhoto", maxCount: 1 },
      { name: "bpjsPhoto", maxCount: 1 },
      { name: "npwpPhoto", maxCount: 1 },
      { name: "photo", maxCount: 1 },
      { name: "kkPhoto", maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
      const cleanupUploadedFiles = () => {
        if (!files) return;
        for (const list of Object.values(files)) {
          for (const f of list || []) {
            if (f?.path) {
              try { fs.unlinkSync(f.path); } catch (_) { /* ignore */ }
            }
          }
        }
      };

      const {
        username, // The NIK is passed as username for login purposes
        password,
        fullName,
        nik,
        email,
        phoneNumber,
        birthPlace,
        birthDate,
        gender,
        religion,
        address,
        npwp,
        bpjs,
        bankAccount,
        branch,
        position,
        employmentStatus,
        joinDate,
        kkNumber,
        registrationCode,
      } = req.body;

      const cleanUsername = String(username || "").trim();
      const cleanNik = String(nik || "").trim();
      const cleanPassword = String(password || "").trim();
      const cleanFullName = String(fullName || "").trim();

      const VALID_REGISTRATION_CODE = "DAFTARPTMIPKRW";
      if (String(registrationCode || "").trim().toUpperCase() !== VALID_REGISTRATION_CODE) {
        cleanupUploadedFiles();
        return res.status(403).json({
          message: "Kode Pendaftaran tidak valid! Silakan hubungi HRD / Admin PT MIP untuk mendapatkan Kode Pendaftaran resmi.",
        });
      }

      if (!cleanUsername || !cleanPassword || !cleanFullName || !cleanNik) {
        cleanupUploadedFiles();
        return res.status(400).json({ message: "Data utama tidak lengkap" });
      }

      if (/zz\s*probe|bot|scanner|test\s*probe/i.test(cleanFullName)) {
        cleanupUploadedFiles();
        return res.status(403).json({ message: "Pendaftaran ditolak oleh sistem keamanan anti-bot." });
      }

      try {
        const [existingUser] = await db
          .select()
          .from(users)
          .where(or(eq(users.username, cleanUsername), eq(users.nik, cleanNik)))
          .limit(1);
        if (existingUser) {
          cleanupUploadedFiles();
          return res.status(400).json({ message: "Username/NIK sudah terdaftar" });
        }

        const [
          hashedPassword,
          ktpPhotoUrl,
          bpjsPhotoUrl,
          npwpPhotoUrl,
          photoUrl,
          kkPhotoUrl,
        ] = await Promise.all([
          hashPassword(cleanPassword),
          files?.ktpPhoto?.[0] ? processSingleUpload(files.ktpPhoto[0], "document", cleanFullName, "KTP") : Promise.resolve(null),
          files?.bpjsPhoto?.[0] ? processSingleUpload(files.bpjsPhoto[0], "document", cleanFullName, "BPJS") : Promise.resolve(null),
          files?.npwpPhoto?.[0] ? processSingleUpload(files.npwpPhoto[0], "document", cleanFullName, "NPWP") : Promise.resolve(null),
          files?.photo?.[0] ? processSingleUpload(files.photo[0], "profile", cleanFullName, "Profil") : Promise.resolve(null),
          files?.kkPhoto?.[0] ? processSingleUpload(files.kkPhoto[0], "document", cleanFullName, "KK") : Promise.resolve(null),
        ]);

        const insertData: any = {
          username: cleanUsername,
          nik: cleanNik,
          password: hashedPassword,
          fullName: cleanFullName.toUpperCase(),
          email: email ? String(email).trim() : null,
          phoneNumber: phoneNumber ? String(phoneNumber).trim() : null,
          birthPlace: birthPlace ? toTitleCase(String(birthPlace).trim()) : null,
          birthDate: birthDate || null,
          gender,
          religion,
          address: address ? toTitleCase(String(address).trim()) : null,
          npwp: npwp ? String(npwp).trim() : null,
          bpjs: bpjs ? String(bpjs).trim() : null,
          bankAccount: bankAccount ? String(bankAccount).trim() : null,
          branch: branch ? toTitleCase(String(branch).trim()) : null,
          position: position ? toTitleCase(String(position).trim()) : null,
          employmentStatus,
          joinDate: joinDate || null,
          kkNumber: kkNumber ? String(kkNumber).trim() : null,
          ktpPhotoUrl,
          bpjsPhotoUrl,
          npwpPhotoUrl,
          photoUrl,
          kkPhotoUrl,
          role: "employee",
          registrationStatus: "pending", // Directly to pending because they complete it upfront
        };

        await (db.insert(users) as any).values(insertData);

        res.status(201).json({ message: "Registrasi berhasil, akun sedang dievaluasi HRD." });
      } catch (err: any) {
        console.error("register error:", err);
        res.status(500).json({ message: err.message || "Terjadi kesalahan saat menyimpan pendaftaran." });
      }
    }
  );

  // 2. Submit Registration Data for already-logged-in employees (incomplete status)
  app.post(
    "/api/register-data",
    isAuthenticated,
    upload.fields([
      { name: "ktpPhoto", maxCount: 1 },
      { name: "profilePhoto", maxCount: 1 },
      { name: "bpjsPhoto", maxCount: 1 },
      { name: "npwpPhoto", maxCount: 1 },
      { name: "kkPhoto", maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      try {
        const userId = (req.user as any).id;
        const files = req.files as { [fieldname: string]: Express.Multer.File[] };
        const username = (req.user as any).username || String(userId);

        const {
          fullName,
          nik,
          email,
          phoneNumber,
          birthPlace,
          birthDate,
          gender,
          religion,
          address,
          npwp,
          bpjs,
          branch,
          position,
          employmentStatus,
          joinDate,
          kkNumber,
        } = req.body;

        // Normalise birthDate to yyyy-MM-dd (strip ISO timestamp if present)
        let normBirthDate: string | null = null;
        if (birthDate) {
          const raw = String(birthDate);
          if (raw.includes("T")) {
            normBirthDate = raw.split("T")[0];
          } else {
            normBirthDate = raw;
          }
        }

        const updates: any = {
          registrationStatus: "pending",
        };

        if (fullName) updates.fullName = fullName;
        if (nik) updates.nik = nik;
        if (email) updates.email = email;
        if (phoneNumber) updates.phoneNumber = phoneNumber;
        if (birthPlace) updates.birthPlace = birthPlace;
        if (normBirthDate) updates.birthDate = normBirthDate;
        if (gender) updates.gender = gender;
        if (religion) updates.religion = religion;
        if (address) updates.address = address;
        if (npwp) updates.npwp = npwp;
        if (bpjs) updates.bpjs = bpjs;
        if (branch) updates.branch = branch;
        if (position) updates.position = position;
        if (employmentStatus) updates.employmentStatus = employmentStatus;
        if (joinDate) updates.joinDate = joinDate;
        if (kkNumber) updates.kkNumber = kkNumber;

        const uploadName = fullName || (req.user as any).fullName || (req.user as any).username;

        // Upload documents in parallel to avoid slow sequential Google Drive round-trips
        const [
          ktpPhotoUrl,
          photoUrl,
          bpjsPhotoUrl,
          npwpPhotoUrl,
          kkPhotoUrl,
        ] = await Promise.all([
          files?.ktpPhoto?.[0] ? processSingleUpload(files.ktpPhoto[0], "document", uploadName, "KTP") : Promise.resolve(undefined),
          files?.profilePhoto?.[0] ? processSingleUpload(files.profilePhoto[0], "profile", uploadName, "Profil") : Promise.resolve(undefined),
          files?.bpjsPhoto?.[0] ? processSingleUpload(files.bpjsPhoto[0], "document", uploadName, "BPJS") : Promise.resolve(undefined),
          files?.npwpPhoto?.[0] ? processSingleUpload(files.npwpPhoto[0], "document", uploadName, "NPWP") : Promise.resolve(undefined),
          files?.kkPhoto?.[0] ? processSingleUpload(files.kkPhoto[0], "document", uploadName, "KK") : Promise.resolve(undefined),
        ]);

        if (ktpPhotoUrl !== undefined) updates.ktpPhotoUrl = ktpPhotoUrl;
        if (photoUrl !== undefined) updates.photoUrl = photoUrl;
        if (bpjsPhotoUrl !== undefined) updates.bpjsPhotoUrl = bpjsPhotoUrl;
        if (npwpPhotoUrl !== undefined) updates.npwpPhotoUrl = npwpPhotoUrl;
        if (kkPhotoUrl !== undefined) updates.kkPhotoUrl = kkPhotoUrl;

        await db.update(users).set(updates).where(eq(users.id, userId));

        res.json({ message: "Data pendaftaran berhasil dikirim, menunggu verifikasi admin." });
      } catch (err: any) {
        console.error("register-data error:", err);
        res.status(500).json({ message: err.message || "Terjadi kesalahan saat menyimpan data." });
      }
    }
  );

  app.patch("/api/profile", isAuthenticated, upload.none(), async (req: Request, res: Response) => {
    try {
      const userId = (req.user as any).id;
      const { phoneNumber, email, branch, npwp, bpjs, religion, photoUrl, npwpPhotoUrl, bpjsPhotoUrl } = req.body;

      const [currentUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);

      const updates: any = {};
      const logDetails: string[] = [];

      if (phoneNumber !== undefined && phoneNumber !== currentUser.phoneNumber) {
        updates.phoneNumber = phoneNumber;
        logDetails.push(`No. HP: dari "${currentUser.phoneNumber || 'Belum Diisi'}" menjadi "${phoneNumber}"`);
      }
      if (email !== undefined && email !== currentUser.email) {
        updates.email = email;
        logDetails.push(`Email: dari "${currentUser.email || 'Belum Diisi'}" menjadi "${email}"`);
      }
      if (branch !== undefined && branch !== currentUser.branch) {
        updates.branch = branch;
        logDetails.push(`Cabang: dari "${currentUser.branch || 'Belum Diisi'}" menjadi "${branch}"`);
      }
      if (npwp !== undefined && npwp !== currentUser.npwp) {
        updates.npwp = npwp;
        logDetails.push(`NPWP: dari "${currentUser.npwp || 'Belum Diisi'}" menjadi "${npwp}"`);
      }
      if (bpjs !== undefined && bpjs !== currentUser.bpjs) {
        updates.bpjs = bpjs;
        logDetails.push(`BPJS: dari "${currentUser.bpjs || 'Belum Diisi'}" menjadi "${bpjs}"`);
      }
      if (religion !== undefined && religion !== currentUser.religion) {
        updates.religion = religion;
        logDetails.push(`Agama: dari "${currentUser.religion || 'Belum Diisi'}" menjadi "${religion}"`);
      }
      if (photoUrl !== undefined && photoUrl !== currentUser.photoUrl) {
        updates.photoUrl = photoUrl;
        logDetails.push("Mengubah foto profil");
      }
      if (npwpPhotoUrl !== undefined && npwpPhotoUrl !== currentUser.npwpPhotoUrl) {
        updates.npwpPhotoUrl = npwpPhotoUrl;
        logDetails.push("Mengubah foto NPWP");
      }
      if (bpjsPhotoUrl !== undefined && bpjsPhotoUrl !== currentUser.bpjsPhotoUrl) {
        updates.bpjsPhotoUrl = bpjsPhotoUrl;
        logDetails.push("Mengubah foto BPJS");
      }

      if (Object.keys(updates).length > 0) {
        await db.update(users).set(updates).where(eq(users.id, userId));
        
        // Log to Activity Logs
        await db.insert(activityLogs).values({
          userId,
          action: "MENGUBAH_PROFIL",
          details: logDetails.join(", "),
        });
      }

      const [updatedUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      res.json(updatedUser);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Update Admin Profile (Full Name, Username, Email, Phone Number, and optional Password)
  app.patch("/api/admin/profile", isAuthenticated, isAdmin, async (req: Request, res: Response) => {
    try {
      const userId = (req.user as any).id;
      const { fullName, username, email, phoneNumber, password } = req.body;

      if (!fullName || !username) {
        return res.status(400).json({ message: "Nama Lengkap dan Username wajib diisi" });
      }

      // Check if username is already taken by another user
      const existingUser = await db.select().from(users).where(eq(users.username, username)).limit(1);
      if (existingUser.length > 0 && existingUser[0].id !== userId) {
        return res.status(400).json({ message: "Username sudah digunakan oleh akun lain" });
      }

      const updates: any = {
        fullName,
        username,
        email: email || null,
        phoneNumber: phoneNumber || null,
      };

      if (password) {
        updates.password = await hashPassword(password);
      }

      await db.update(users).set(updates).where(eq(users.id, userId));

      // Log activity
      await db.insert(activityLogs).values({
        userId,
        action: "MENGUBAH_PROFIL_ADMIN",
        details: `Mengubah profil admin: Nama=${fullName}, Username=${username}`,
      });

      const [updatedUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      
      // Update session user object if possible (passport.js login)
      req.login(updatedUser, (err) => {
        if (err) console.error("Session update error:", err);
      });

      res.json(updatedUser);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 3. Attendance Clock-in (Absen Masuk)
  app.post(
    "/api/attendance/clock-in",
    isAuthenticated,
    upload.fields([
      { name: "photo", maxCount: 1 },
      { name: "lateReasonPhoto", maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      await autoCloseExpiredSessions((req.user as any).id);
      const files = req.files as { [fieldname: string]: Express.Multer.File[] };
      const userId = (req.user as any).id;

      // Check if user has an un-explained auto-closed overtime from previous days
      const unclosedMissed = await db.select({ id: overtimes.id, date: attendance.date })
        .from(overtimes)
        .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
        .where(and(
          eq(attendance.userId, userId),
          eq(overtimes.isAutoCompleted, true),
          or(isNull(overtimes.missedReason), eq(overtimes.missedReason, ""))
        ))
        .limit(1);

      if (unclosedMissed.length > 0) {
        return res.status(400).json({
          message: "Anda melewatkan lembur pada sesi sebelumnya. Harap isi alasan/keterangan terlebih dahulu.",
          requiresMissedReason: true,
          overtimeId: unclosedMissed[0].id
        });
      }
      
      const {
        shiftId,
        latitude,
        longitude,
        accuracy,
        mocked,
        address,
        location,
        lateReason,
      } = req.body;

      const activeAddress = location || address;

      if (!shiftId) {
        return res.status(400).json({ message: "Shift ID diperlukan" });
      }

      try {
        let shiftRecord: any = null;
        if (Number(shiftId) < 0) {
          // It's a system default or weekend/user fallback shift (e.g. -1 or -98)
          const customShiftName = typeof req.body.shift === "string" && req.body.shift.trim() && req.body.shift.trim() !== "-"
            ? req.body.shift.trim()
            : "Shift Reguler";
          shiftRecord = {
            id: Number(shiftId),
            name: customShiftName,
            checkInTime: "08:00",
            checkOutTime: "17:00",
            description: "Shift Reguler / Lembur"
          };
        } else {
          const [found] = await db.select().from(shifts).where(eq(shifts.id, Number(shiftId))).limit(1);
          shiftRecord = found;
        }

        if (!shiftRecord) {
          return res.status(400).json({ message: "Shift tidak valid" });
        }

        const adminDate = getAdminDate(shiftRecord.checkInTime);
        const adminDow = new Date(`${adminDate}T12:00:00+07:00`).getDay();
        const isWeekendDate = adminDow === 0 || adminDow === 6;

        let effectiveShiftName = shiftRecord.name;
        let effectiveShiftId = Number(shiftId);
        if (isWeekendDate) {
          const ownShift = await resolveUserOwnShift(userId);
          if (ownShift.shiftName) {
            const incomingDept = getShiftDeptKey(shiftRecord.name);
            const ownDept = getShiftDeptKey(ownShift.shiftName);
            if (!incomingDept || (ownDept && incomingDept !== ownDept)) {
              effectiveShiftName = ownShift.shiftName;
              if (ownShift.shiftId) effectiveShiftId = ownShift.shiftId;
            }
          }
        }

        // 1. Fake GPS detection
        const acc = Number(accuracy);
        const isFake = (acc === 0 || acc === 1 || mocked === "true" || mocked === true);

        // 2. Session calculation — exclude phantom absent records that have no checkIn
        const existingSessions = await db
          .select()
          .from(attendance)
          .where(and(
            eq(attendance.userId, userId),
            sql`DATE(${attendance.date}) = ${adminDate}`,
            isNotNull(attendance.checkIn)
          ));

        const openSessions = existingSessions.filter(s => s.checkOut === null);
        const allUserOpen = await db
          .select()
          .from(attendance)
          .where(and(
            eq(attendance.userId, userId),
            isNotNull(attendance.checkIn),
            isNull(attendance.checkOut),
            inArray(attendance.status, ["present", "late"])
          ));

        const staleOpen = allUserOpen.find(s => {
          const dStr = s.date instanceof Date ? s.date.toISOString().split("T")[0] : String(s.date).split("T")[0];
          const hrs = (Date.now() - new Date(s.checkIn!).getTime()) / (1000 * 60 * 60);
          return hrs >= 16 || (dStr < adminDate && hrs >= 13);
        });
        if (staleOpen) {
          return res.status(400).json({
            message: "Anda belum absen pulang pada sesi sebelumnya. Harap masukkan jam pulang terakhir Anda terlebih dahulu.",
            requiresForgottenCheckout: true
          });
        }

        if (openSessions.length > 0 || allUserOpen.length > 0) {
          return res.status(400).json({ message: "Anda masih memiliki sesi absen yang aktif. Harap absen pulang terlebih dahulu sebelum absen masuk lagi." });
        }

        if (existingSessions.length > 0) {
          return res.status(400).json({ message: "Anda sudah melakukan absen masuk hari ini. Gunakan tombol Lanjut Kerja jika ingin menambah sesi." });
        }

        if (false && openSessions.length > 0) {
          return res.status(400).json({ message: "Anda masih memiliki sesi absen yang aktif. Harap absen pulang terlebih dahulu sebelum absen masuk lagi." });
        }

        const nextSessionNum = existingSessions.length + 1;
        if (nextSessionNum > 5) {
          return res.status(400).json({ message: "Batas absensi harian (5 sesi) telah tercapai." });
        }

        // 3. Check for Lateness (Only on Session 1 on regular weekdays; weekends are overtime)
        let statusValue: "present" | "late" = "present";
        if (nextSessionNum === 1 && !isWeekendDate) {
          const utc = new Date();
          const wib = new Date(utc.getTime() + 7 * 60 * 60 * 1000);
          const currentMinutes = wib.getUTCHours() * 60 + wib.getUTCMinutes();
          
          const [shiftHour, shiftMin] = shiftRecord.checkInTime.split(":").map(Number);
          const shiftMinutes = shiftHour * 60 + shiftMin;

          // Circular time difference to handle overnight shifts (e.g., 00:00)
          let diff = currentMinutes - shiftMinutes;
          
          if (diff < -12 * 60) {
            diff += 24 * 60; // Clocked in late after midnight for previous day's shift
          }

          if (diff > 0) {
            statusValue = "late";
            if (!lateReason) {
              return res.status(400).json({ message: "Anda terlambat! Harap masukkan alasan keterlambatan." });
            }
          }
        }

        const fullName = (req.user as any).fullName || (req.user as any).username;
        const checkInPhoto = await processSingleUpload(files?.photo?.[0], "clockIn", fullName, undefined, req.body.checkInPhoto);
        const lateReasonPhoto = await processSingleUpload(files?.lateReasonPhoto?.[0], "lateReason", fullName, undefined, req.body.lateReasonPhoto);

        const newAttendance = {
          userId,
          date: adminDate,
          checkIn: new Date(),
          checkInPhoto,
          checkInLocation: activeAddress || `Lat: ${latitude || 'UND'}, Lng: ${longitude || 'UND'}`,
          shiftId: effectiveShiftId,
          shift: effectiveShiftName,
          sessionNumber: nextSessionNum,
          status: statusValue,
          lateReason: statusValue === "late" ? lateReason : null,
          lateReasonPhoto,
          isFakeGps: isFake,
        };

        await db.insert(attendance).values(newAttendance);
        res.json({ message: "Absen masuk berhasil", data: newAttendance });
      } catch (err: any) {
        res.status(500).json({ message: err.message });
      }
    }
  );

  // 4. Start Break (Mulai Istirahat)
  app.post("/api/attendance/break-start", isAuthenticated, upload.single("photo"), async (req: Request, res: Response) => {
    await autoCloseExpiredSessions((req.user as any).id);
    const userId = (req.user as any).id;
    const userShift = await getEffectiveShiftForUser(userId);
    const adminDate = getAdminDate(userShift?.checkInTime);
    const { address, location, checkInPhoto } = req.body;
    const activeAddress = location || address;

    try {
      // Find latest attendance session for today
      const todaySessions = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.userId, userId),
            isNotNull(attendance.checkIn),
            or(
              sql`DATE(${attendance.date}) = ${adminDate}`,
              isNull(attendance.checkOut)
            )
          )
        )
        .orderBy(desc(attendance.sessionNumber));

      if (todaySessions.length === 0) {
        return res.status(400).json({ message: "Anda belum melakukan absen masuk hari ini" });
      }

      const activeSession = todaySessions.find(s => s.checkIn !== null && s.checkOut === null) || todaySessions[0];
      if (activeSession.breakStart) {
        return res.json({ message: "Mulai istirahat sudah tercatat", alreadyStarted: true });
      }

      const fullName = (req.user as any).fullName || (req.user as any).username;
      const breakStartPhoto = await processSingleUpload(req.file, "breakStart", fullName, undefined, checkInPhoto);
      await db
        .update(attendance)
        .set({
          breakStart: new Date(),
          breakStartPhoto,
          breakStartLocation: activeAddress || "Lokasi Istirahat",
        })
        .where(eq(attendance.id, activeSession.id));

      res.json({ message: "Mulai istirahat berhasil" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 5. End Break (Selesai Istirahat)
  app.post("/api/attendance/break-end", isAuthenticated, upload.single("photo"), async (req: Request, res: Response) => {
    await autoCloseExpiredSessions((req.user as any).id);
    const userId = (req.user as any).id;
    const userShift = await getEffectiveShiftForUser(userId);
    const adminDate = getAdminDate(userShift?.checkInTime);
    const { address, location, checkInPhoto } = req.body;
    const activeAddress = location || address;

    try {
      const todaySessions = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.userId, userId),
            isNotNull(attendance.checkIn),
            or(
              sql`DATE(${attendance.date}) = ${adminDate}`,
              isNull(attendance.checkOut)
            )
          )
        )
        .orderBy(desc(attendance.sessionNumber));

      if (todaySessions.length === 0) {
        return res.status(400).json({ message: "Anda belum masuk hari ini" });
      }

      const activeSession = todaySessions.find(s => s.checkIn !== null && s.checkOut === null) || todaySessions[0];
      if (!activeSession.breakStart) {
        return res.status(400).json({ message: "Istirahat belum dimulai" });
      }
      if (activeSession.breakEnd) {
        return res.json({ message: "Istirahat sudah diakhiri", alreadyEnded: true });
      }

      const fullName = (req.user as any).fullName || (req.user as any).username;
      const breakEndPhoto = await processSingleUpload(req.file, "breakEnd", fullName, undefined, checkInPhoto);
      await db
        .update(attendance)
        .set({
          breakEnd: new Date(),
          breakEndPhoto,
          breakEndLocation: activeAddress || "Lokasi Selesai Istirahat",
        })
        .where(eq(attendance.id, activeSession.id));

      res.json({ message: "Istirahat selesai" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 6. Clock-out (Absen Pulang)
  app.post("/api/attendance/clock-out", isAuthenticated, upload.single("photo"), async (req: Request, res: Response) => {
    await autoCloseExpiredSessions((req.user as any).id);
    const userId = (req.user as any).id;
    const userShift = await getEffectiveShiftForUser(userId);
    const adminDate = getAdminDate(userShift?.checkInTime);
    const { address, location, checkInPhoto } = req.body;
    const activeAddress = location || address;

    try {
      const todaySessions = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.userId, userId),
            isNotNull(attendance.checkIn),
            or(
              sql`DATE(${attendance.date}) = ${adminDate}`,
              isNull(attendance.checkOut)
            )
          )
        )
        .orderBy(desc(attendance.sessionNumber));

      if (todaySessions.length === 0) {
        return res.status(400).json({ message: "Anda belum masuk hari ini" });
      }

      const activeSession = todaySessions.find(s => s.checkIn !== null && s.checkOut === null) || todaySessions[0];
      if (activeSession.checkOut) {
        return res.status(400).json({ message: "Sesi absensi aktif sudah melakukan checkout" });
      }

      const fullName = (req.user as any).fullName || (req.user as any).username;
      const checkOutPhoto = await processSingleUpload(req.file, "clockOut", fullName, undefined, checkInPhoto);
      await db
        .update(attendance)
        .set({
          checkOut: new Date(),
          checkOutPhoto,
          checkOutLocation: activeAddress || "Lokasi Checkout",
        })
        .where(
          and(
            eq(attendance.userId, userId),
            isNull(attendance.checkOut),
            sql`DATE(${attendance.date}) = DATE(${activeSession.date})`
          )
        );

      res.json({ message: "Absen pulang berhasil" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 7. Permit (Pengajuan Izin)
  app.post("/api/attendance/permit", isAuthenticated, upload.single("photo"), async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    const { notes, type, checkInPhoto, location } = req.body;
    const userShift = await getEffectiveShiftForUser(userId);
    const adminDate = getAdminDate(userShift?.checkInTime);
    const labelType = type === 'sick' ? 'Sakit' : type === 'off' ? 'Libur' : 'Izin';

    try {
      // Get all sessions today to find the active work session
      const todaySessions = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.userId, userId),
            isNotNull(attendance.checkIn),
            or(
              sql`DATE(${attendance.date}) = ${adminDate}`,
              isNull(attendance.checkOut)
            )
          )
        )
        .orderBy(attendance.sessionNumber);

      const activeSession = todaySessions.find(s => s.checkIn !== null && s.checkOut === null) || todaySessions.find(s => !s.checkOut);

      const fullName = (req.user as any).fullName || (req.user as any).username;
      const photoFileId = await processSingleUpload(req.file, "clockIn", fullName, undefined, checkInPhoto);
      const now = new Date();

      if (activeSession) {
        const wasOnBreak = !!(activeSession.breakStart && !activeSession.breakEnd);
        const wasWorking = !!activeSession.checkIn;
        const stateLabel = wasOnBreak ? '(saat istirahat)' : wasWorking ? '(saat bekerja)' : '';
        const contextNote = notes
          ? `[${labelType} ${stateLabel}] ${notes}`
          : `${labelType} ${stateLabel} - sesi dihentikan, dapat dilanjutkan kembali`;

        const updatePayload: any = {
          status: type,
          notes: contextNote,
          checkOut: now,
          checkOutPhoto: photoFileId || activeSession.checkOutPhoto,
          permitExitAt: now,
        };

        if (wasOnBreak) {
          updatePayload.breakEnd = now;
        }

        await db.update(attendance).set(updatePayload).where(eq(attendance.id, activeSession.id));
        
        const [updated] = await db.select().from(attendance).where(eq(attendance.id, activeSession.id)).limit(1);
        return res.json(updated);
      }

      // No active session — permit submitted before starting work
      const contextNote = notes
        ? `[${labelType} sebelum kerja] ${notes}`
        : `${labelType} - tidak masuk kerja`;

      const ownShiftForPermit = await resolveUserOwnShift(userId);
      const newAttendance = {
        userId,
        date: adminDate,
        status: type,
        notes: contextNote,
        checkInPhoto: photoFileId,
        checkInLocation: location || null,
        checkIn: now,
        checkOut: now,
        shiftId: ownShiftForPermit.shiftId,
        shift: ownShiftForPermit.shiftName,
        sessionNumber: todaySessions.length + 1,
      };

      await db.insert(attendance).values(newAttendance);
      res.json(newAttendance);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 8. Resume (Lanjut Kerja)
  app.post("/api/attendance/resume", isAuthenticated, async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    const userShift = await getEffectiveShiftForUser(userId);
    const adminDate = getAdminDate(userShift?.checkInTime);

    try {
      const todaySessions = await db
        .select()
        .from(attendance)
        .where(and(eq(attendance.userId, userId), sql`DATE(${attendance.date}) = ${adminDate}`))
        .orderBy(attendance.sessionNumber);

      if (todaySessions.length === 0) {
        return res.status(400).json({ message: "Tidak ada riwayat kehadiran hari ini" });
      }

      const activeSession = todaySessions.find(s => !s.checkOut);
      if (activeSession) {
        return res.status(400).json({ message: "Masih ada sesi aktif. Silakan pulang dulu sebelum lanjut kerja." });
      }

      const nextSessionNumber = todaySessions.length + 1;
      if (nextSessionNumber > 5) {
        return res.status(400).json({ message: "Batas harian 5 sesi tercapai." });
      }

      const now = new Date();
      const lastSession = todaySessions[todaySessions.length - 1];
      const shiftId = lastSession.shiftId;
      const shiftName = lastSession.shift || 'Karyawan';

      const newAttendance = {
        userId,
        date: adminDate,
        checkIn: now,
        status: "present" as any,
        shiftId: shiftId ? Number(shiftId) : null,
        shift: shiftName,
        sessionNumber: nextSessionNumber,
        notes: `Sesi ke-${nextSessionNumber}`
      };

      await db.insert(attendance).values(newAttendance);
      res.json(newAttendance);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/admin/fix-duplicates", async (req: Request, res: Response) => {
    try {
      const records = await db.select().from(attendance);
      const groups = new Map<string, typeof records>();
      for (const record of records) {
        if (!record.checkIn) continue;
        const dateStr = record.date instanceof Date ? record.date.toISOString().split('T')[0] : String(record.date).split('T')[0];
        const checkInDate = new Date(record.checkIn);
        const hh = checkInDate.getHours().toString().padStart(2, '0');
        const mm = checkInDate.getMinutes().toString().padStart(2, '0');
        const key = `${record.userId}-${dateStr}-${hh}:${mm}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(record);
      }
      
      const idsToDelete: number[] = [];
      for (const [key, group] of groups.entries()) {
        if (group.length > 1) {
          group.sort((a, b) => {
            const aHasBreak = a.breakStart ? 1 : 0;
            const bHasBreak = b.breakStart ? 1 : 0;
            if (aHasBreak !== bHasBreak) return bHasBreak - aHasBreak;
            const aHasOut = a.checkOut ? 1 : 0;
            const bHasOut = b.checkOut ? 1 : 0;
            if (aHasOut !== bHasOut) return bHasOut - aHasOut;
            return a.id - b.id;
          });
          for (let i = 1; i < group.length; i++) {
            idsToDelete.push(group[i].id);
          }
        }
      }
      
      if (idsToDelete.length > 0) {
        await db.delete(attendance).where(inArray(attendance.id, idsToDelete));
      }
      res.json({ message: "Deduplication complete", deletedCount: idsToDelete.length, idsToDelete });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/admin/fix-checkout-16", async (req: Request, res: Response) => {
    try {
      const records = await db.select().from(attendance);
      let updatedCount = 0;
      const updatedIds: number[] = [];
      
      for (const record of records) {
        if (!record.checkOut || !record.notes?.includes("Otomatis absen pulang oleh sistem")) continue;
        
        const outDate = new Date(record.checkOut);
        const wibHours = (outDate.getUTCHours() + 7) % 24;
        
        // Target: 1 jam setelah shift selesai.
        // Shift 17:00 -> seharusnya 18:00. Jika 16:00 (bug TZ) +2 jam. Jika 17:00 (sudah fix TZ) +1 jam.
        // Shift 22:00 -> seharusnya 23:00. Jika 21:00 (bug TZ) +2 jam. Jika 22:00 (sudah fix TZ) +1 jam.
        let hoursToAdd = 0;
        if (wibHours === 16 || wibHours === 21) {
          hoursToAdd = 2;
        } else if (wibHours === 17 || wibHours === 22) {
          hoursToAdd = 1;
        }

        if (hoursToAdd > 0) {
          outDate.setUTCHours(outDate.getUTCHours() + hoursToAdd);
          await db.update(attendance).set({ checkOut: outDate }).where(eq(attendance.id, record.id));
          updatedCount++;
          updatedIds.push(record.id);
        }
      }
      
      res.json({ message: "Fix checkout shift+1hr complete", updatedCount, updatedIds });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/admin/fix-autocheckout-notes", async (req: Request, res: Response) => {
    try {
      const records = await db.select().from(attendance);
      let updatedCount = 0;
      for (const record of records) {
        if (!record.checkOut || !record.notes || !/otomatis absen pulang oleh sistem pada jam/i.test(record.notes)) continue;
        const outDate = new Date(record.checkOut);
        const wibHours = String((outDate.getUTCHours() + 7) % 24).padStart(2, '0');
        const wibMins = String(outDate.getUTCMinutes()).padStart(2, '0');
        const formattedOut = `${wibHours}:${wibMins}`;
        const newNotes = record.notes.replace(/otomatis absen pulang oleh sistem pada jam \d{2}:\d{2}/gi, `(Otomatis absen pulang oleh sistem pada jam ${formattedOut})`);
        if (newNotes !== record.notes) {
          await db.update(attendance).set({ notes: newNotes }).where(eq(attendance.id, record.id));
          updatedCount++;
        }
      }
      res.json({ message: "Fix autocheckout notes complete", updatedCount });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Endpoint: Hapus semua data absen pulang otomatis dari database
  // Kosongkan checkOut & bersihkan catatan "(Otomatis absen pulang oleh sistem...)"
  app.post("/api/admin/clear-auto-checkout", isAuthenticated, isAdmin, async (req: Request, res: Response) => {
    try {
      const records = await db.select().from(attendance);
      let clearedCount = 0;
      const clearedIds: number[] = [];

      for (const record of records) {
        const notesHasAutoCheckout = record.notes && /otomatis absen pulang oleh sistem/i.test(record.notes);
        if (!notesHasAutoCheckout) continue;

        // Bersihkan teks otomatis dari catatan
        const cleanedNotes = (record.notes || "")
          .replace(/\n?\(Otomatis absen pulang oleh sistem pada jam \d{2}:\d{2}\)/gi, "")
          .replace(/\n?\(Auto-selesai: sesi lembur tidak ditutup sebelum reset harian 03:30 WIB\)/gi, "")
          .trim() || null;

        await db.update(attendance).set({
          checkOut: null,
          notes: cleanedNotes
        }).where(eq(attendance.id, record.id));

        clearedCount++;
        clearedIds.push(record.id);
      }

      res.json({
        message: `Berhasil membersihkan ${clearedCount} data absen pulang otomatis.`,
        clearedCount,
        clearedIds
      });
    } catch (err: any) {
      console.error("Clear auto-checkout error:", err);
      res.status(500).json({ message: err.message || "Internal server error" });
    }
  });

  // Helper untuk mengirim Push Notification ke user spesifik
  async function sendPushToUser(userId: number, payload: { title: string; body: string; url?: string }) {
    try {
      const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
      for (const sub of subs) {
        const pushSubscription = {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        };
        webpush.sendNotification(pushSubscription, JSON.stringify(payload)).catch((err) => {
          console.error("WebPush send error:", err);
        });
      }
    } catch (err) {
      console.error("sendPushToUser error:", err);
    }
  }

  // 7. Overtime Endpoints (Untuk Seluruh Karyawan / Super Admin)
  app.post("/api/attendance/overtime/start", isAuthenticated, upload.fields([{ name: "splPhoto" }, { name: "initialProofPhoto" }]), async (req: Request, res: Response) => {
    try {
      const userId = Number((req.user as any)?.id || (req.session as any)?.userId);
      const user = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user.length) return res.status(404).json({ message: "User not found" });

      const files = req.files as { [fieldname: string]: Express.Multer.File[] };
      const description = req.body.description;

      const userShift = await getEffectiveShiftForUser(userId);
      const adminDate = getAdminDate(userShift?.checkInTime);
      let todaySessions = await db.select()
        .from(attendance)
        .where(and(
          eq(attendance.userId, userId),
          eq(attendance.date, adminDate)
        ))
        .orderBy(desc(attendance.sessionNumber));

      if (todaySessions.length === 0) {
        // Auto-create attendance record for today if not present
        const ownShiftForOt = await resolveUserOwnShift(userId);
        const insertRes: any = await db.insert(attendance).values({
          userId: userId,
          date: adminDate,
          status: "present",
          checkIn: new Date(),
          shiftId: ownShiftForOt.shiftId,
          shift: ownShiftForOt.shiftName,
          notes: "Auto-absen untuk Sesi Lembur"
        });
        const newAttId = insertRes[0]?.insertId || insertRes?.insertId;
        todaySessions = await db.select().from(attendance).where(eq(attendance.id, newAttId));
      }

      const activeSession = todaySessions[0];
      
      // Regular attendance checkOut is NOT automatically set when starting overtime.
      // Employee must check out manually.

      const userAttRecords = await db.select({ id: attendance.id }).from(attendance).where(eq(attendance.userId, userId));
      const userAttIds = userAttRecords.map(a => a.id);

      let pendingOt: any[] = [];
      if (userAttIds.length > 0) {
        pendingOt = await db.select()
          .from(overtimes)
          .where(and(
            inArray(overtimes.attendanceId, userAttIds),
            ne(overtimes.status, "cancelled"),
            ne(overtimes.status, "completed")
          ))
          .orderBy(desc(overtimes.id))
          .limit(1);
      }

      if (pendingOt.length > 0) {
        const splUrl = files?.splPhoto?.[0] ? await processSingleUpload(files.splPhoto[0], "overtimeSPL", user[0].fullName) : pendingOt[0].splDocumentUrl;
        let initialProofUrl = files?.initialProofPhoto?.[0]
          ? await processSingleUpload(files.initialProofPhoto[0], "overtimeInitial", user[0].fullName)
          : (req.body.initialProofUrl || null);

        if (initialProofUrl && typeof initialProofUrl === 'string' && initialProofUrl.startsWith('data:image')) {
          initialProofUrl = await processSingleUpload(undefined, "overtimeInitial", user[0].fullName, undefined, initialProofUrl);
        }

        if (!initialProofUrl) {
          return res.status(400).json({ message: "Foto bukti awal lembur wajib diambil menggunakan kamera live." });
        }

        let updatedSplDocUrl = splUrl;
        if (pendingOt[0].splNumber) {
          try {
            updatedSplDocUrl = await generateAndSaveSplDocument({
              splNumber: pendingOt[0].splNumber,
              employeeName: user[0].fullName || "Karyawan",
              employeeNik: user[0].username,
              employeePosition: user[0].position,
              employeeBranch: user[0].branch,
              date: safeFormatDate(pendingOt[0].startTime, "yyyy-MM-dd"),
              startTime: safeFormatDate(pendingOt[0].startTime, "HH:mm"),
              endTime: pendingOt[0].endTime ? safeFormatDate(pendingOt[0].endTime, "HH:mm") : "Selesai",
              description: description || pendingOt[0].description || "Lembur",
              initialProofUrl: initialProofUrl
            });
          } catch (docErr) {
            console.error("Failed to generate SPL doc on start:", docErr);
          }
        }

        // Jika karyawan absen lembur lebih awal dari jam penugasan (misal penugasan 20.00 tapi absen 19.50),
        // tetap gunakan jam penugasan agar hitungan lembur sesuai penugasan
        const assignedStart = pendingOt[0].startTime ? new Date(pendingOt[0].startTime) : null;
        const now = new Date();
        const effectiveStartTime = (assignedStart && now < assignedStart) ? assignedStart : now;

        await db.update(overtimes).set({
          startTime: effectiveStartTime,
          description: description || pendingOt[0].description || "Lembur",
          splDocumentUrl: updatedSplDocUrl,
          initialProofUrl: initialProofUrl,
          status: "ongoing",
          employeeApproval: "approved"
        }).where(eq(overtimes.id, pendingOt[0].id));

        return res.json({ message: "Lembur berhasil dimulai" });
      }

      const splUrl = files?.splPhoto?.[0] ? await processSingleUpload(files.splPhoto[0], "overtimeSPL", user[0].fullName) : null;
      let initialProofUrl = files?.initialProofPhoto?.[0]
        ? await processSingleUpload(files.initialProofPhoto[0], "overtimeInitial", user[0].fullName)
        : (req.body.initialProofUrl || null);

      if (initialProofUrl && typeof initialProofUrl === 'string' && initialProofUrl.startsWith('data:image')) {
        initialProofUrl = await processSingleUpload(undefined, "overtimeInitial", user[0].fullName, undefined, initialProofUrl);
      }

      if (!initialProofUrl) {
        return res.status(400).json({ message: "Foto bukti awal lembur wajib diambil menggunakan kamera live." });
      }

      await db.insert(overtimes).values({
        attendanceId: activeSession.id,
        startTime: new Date(),
        description: description || "Lembur",
        splDocumentUrl: splUrl,
        initialProofUrl: initialProofUrl,
        status: "ongoing",
        employeeApproval: "approved"
      });

      res.json({ message: "Lembur berhasil dimulai" });
    } catch (e: any) {
      console.error("Overtime start error:", e);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.post("/api/attendance/overtime/end", isAuthenticated, upload.fields([{ name: "finalProofPhoto" }]), async (req: Request, res: Response) => {
    try {
      const userId = Number((req.user as any)?.id || (req.session as any)?.userId);
      const user = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user.length) return res.status(404).json({ message: "User not found" });

      const files = req.files as { [fieldname: string]: Express.Multer.File[] };
      const finalDescription = req.body.finalDescription;
      
      const ongoingOvertimes = await db.select({
        id: overtimes.id,
        attendanceId: overtimes.attendanceId,
        startTime: overtimes.startTime,
        endTime: overtimes.endTime,
        description: overtimes.description,
        splNumber: overtimes.splNumber,
        initialProofUrl: overtimes.initialProofUrl,
        splDocumentUrl: overtimes.splDocumentUrl
      })
      .from(overtimes)
      .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
      .where(and(
        eq(attendance.userId, userId),
        ne(overtimes.status, "completed"),
        ne(overtimes.status, "cancelled")
      ))
      .orderBy(desc(overtimes.id))
      .limit(1);

      if (ongoingOvertimes.length === 0) {
        return res.status(400).json({ message: "Tidak ada sesi lembur yang sedang berjalan" });
      }

      const activeOt = ongoingOvertimes[0];

      let finalProofUrl = files?.finalProofPhoto?.[0]
        ? await processSingleUpload(files.finalProofPhoto[0], "overtimeFinal", user[0].fullName)
        : (req.body.finalProofUrl || null);

      if (finalProofUrl && typeof finalProofUrl === 'string' && finalProofUrl.startsWith('data:image')) {
        finalProofUrl = await processSingleUpload(undefined, "overtimeFinal", user[0].fullName, undefined, finalProofUrl);
      }

      if (!finalProofUrl) {
        return res.status(400).json({ message: "Foto bukti hasil lembur wajib diambil menggunakan kamera live." });
      }

      let updatedSplDocUrl = activeOt.splDocumentUrl;
      if (activeOt.splNumber) {
        updatedSplDocUrl = await generateAndSaveSplDocument({
          splNumber: activeOt.splNumber,
          employeeName: user[0].fullName || "Karyawan",
          employeeNik: user[0].username,
          employeePosition: user[0].position,
          employeeBranch: user[0].branch,
          date: safeFormatDate(activeOt.startTime, "yyyy-MM-dd"),
          startTime: safeFormatDate(activeOt.startTime, "HH:mm"),
          endTime: safeFormatDate(new Date(), "HH:mm"),
          description: activeOt.description || "Lembur",
          initialProofUrl: activeOt.initialProofUrl,
          finalProofUrl: finalProofUrl,
          finalDescription: finalDescription || "Selesai Lembur"
        });
      }

      // Jika ada jam penugasan endTime (misal 23:00), dan karyawan selesai di sekitar jam tersebut,
      // sesuaikan ke jam penugasan agar durasi tidak bertambah karena antri / beres-beres
      const assignedEnd = activeOt.endTime ? new Date(activeOt.endTime) : null;
      const nowEnd = new Date();
      let effectiveEndTime = nowEnd;
      if (assignedEnd) {
        const diffMinutes = (nowEnd.getTime() - assignedEnd.getTime()) / 60000;
        // Jika selesai dalam toleransi -10 menit s/d +30 menit dari jam penugasan
        if (diffMinutes >= -10 && diffMinutes <= 30) {
          effectiveEndTime = assignedEnd;
        }
      }

      await db.update(overtimes).set({
        endTime: effectiveEndTime,
        finalProofUrl: finalProofUrl,
        finalDescription: finalDescription || "Selesai Lembur",
        splDocumentUrl: updatedSplDocUrl,
        status: "completed"
      }).where(eq(overtimes.id, activeOt.id));

      res.json({ message: "Lembur berhasil diakhiri" });
    } catch(e: any) {
      console.error("Overtime end error:", e);
      res.status(500).json({ message: e.message || "Internal server error" });
    }
  });

  app.get("/api/attendance/overtime/today", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const rawUserId = (req.user as any)?.id || (req.session as any)?.userId;
      const userId = Number(rawUserId);

      if (!userId || isNaN(userId)) {
        return res.json(null);
      }

      // Query latest active/pending overtime assignment for this employee
      // Returns any assignment that is NOT cancelled, NOT completed, and NOT rejected
      const activeOvertimes = await db
        .select({
          id: overtimes.id,
          attendanceId: overtimes.attendanceId,
          startTime: overtimes.startTime,
          endTime: overtimes.endTime,
          splDocumentUrl: overtimes.splDocumentUrl,
          initialProofUrl: overtimes.initialProofUrl,
          finalProofUrl: overtimes.finalProofUrl,
          description: overtimes.description,
          finalDescription: overtimes.finalDescription,
          status: overtimes.status,
          employeeApproval: overtimes.employeeApproval,
          rejectionReason: overtimes.rejectionReason,
          rejectionProofUrl: overtimes.rejectionProofUrl,
          splNumber: overtimes.splNumber,
          assignedBy: overtimes.assignedBy,
          createdAt: overtimes.createdAt,
          userId: attendance.userId,
          overtimeDate: attendance.date,
        })
        .from(overtimes)
        .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
        .where(
          and(
            eq(attendance.userId, userId),
            ne(overtimes.status, "cancelled"),
            ne(overtimes.status, "completed"),
            sql`(${overtimes.employeeApproval} IS NULL OR ${overtimes.employeeApproval} != 'rejected')`
          )
        )
        .orderBy(desc(overtimes.id))
        .limit(1);

      if (activeOvertimes.length > 0) {
        return res.json(activeOvertimes[0]);
      }

      return res.json(null);
    } catch (e: any) {
      console.error("Fetch overtime today error:", e);
      return res.json(null);
    }
  });

  // Respon Persetujuan / Izin Tidak Lembur Karyawan
  app.post("/api/attendance/overtime/respond", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const { overtimeId, action, rejectionReason, rejectionProofUrl } = req.body;
      if (!overtimeId || !action) {
        return res.status(400).json({ message: "overtimeId dan action wajib diisi" });
      }
      const ot = await db.select().from(overtimes).where(eq(overtimes.id, Number(overtimeId))).limit(1);
      if (ot.length === 0) return res.status(404).json({ message: "Data lembur tidak ditemukan" });

      const userName = req.user ? ((req.user as any).fullName || (req.user as any).username) : "Karyawan";

      if (action === "approve") {
        let { initialProofUrl, description } = req.body;
        const updateData: any = {
          employeeApproval: "approved",
          status: "pending"
        };
        if (initialProofUrl) {
          if (typeof initialProofUrl === 'string' && initialProofUrl.startsWith('data:image')) {
            initialProofUrl = await processSingleUpload(undefined, "overtimeInitial", userName, undefined, initialProofUrl);
          }
          updateData.initialProofUrl = initialProofUrl;
        }
        if (description) updateData.description = description;

        await db.update(overtimes).set(updateData).where(eq(overtimes.id, Number(overtimeId)));
        return res.json({ message: "Penugasan lembur telah disetujui." });
      } else if (action === "reject") {
        let finalRejectionProof = rejectionProofUrl || null;
        if (finalRejectionProof && typeof finalRejectionProof === 'string' && finalRejectionProof.startsWith('data:image')) {
          finalRejectionProof = await processSingleUpload(undefined, "overtimeInitial", userName, undefined, finalRejectionProof);
        }
        await db.update(overtimes).set({
          employeeApproval: "rejected",
          rejectionReason: rejectionReason || "Karyawan mengajukan izin tidak lembur",
          rejectionProofUrl: finalRejectionProof,
          status: "cancelled"
        }).where(eq(overtimes.id, Number(overtimeId)));
        return res.json({ message: "Permohonan izin tidak lembur telah dikirim" });
      } else if (action === "mark_missed") {
        await db.update(overtimes).set({
          employeeApproval: "approved",
          status: "completed",
          isAutoCompleted: true,
          missedReason: req.body.missedReason || "Batas waktu lembur terlewat oleh karyawan",
          finalDescription: "Lembur terlewat dan telah disimpan ke riwayat lembur."
        }).where(eq(overtimes.id, Number(overtimeId)));
        return res.json({ message: "Data lembur terlewat berhasil disimpan ke riwayat." });
      }
      res.status(400).json({ message: "Aksi tidak valid" });
    } catch (e: any) {
      console.error("Overtime respond error:", e);
      res.status(500).json({ message: e.message || "Internal server error" });
    }
  });

  // Endpoint untuk mengambil Surat Perintah Lembur (SPL) Karyawan
  app.get("/api/employee/overtimes/my-spl", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const userId = Number((req.user as any)?.id || (req.session as any)?.userId);
      const userSpls = await db.select({
        id: overtimes.id,
        attendanceId: overtimes.attendanceId,
        startTime: overtimes.startTime,
        endTime: overtimes.endTime,
        splDocumentUrl: overtimes.splDocumentUrl,
        description: overtimes.description,
        status: overtimes.status,
        employeeApproval: overtimes.employeeApproval,
        rejectionReason: overtimes.rejectionReason,
        splNumber: overtimes.splNumber,
        createdAt: overtimes.createdAt,
        date: attendance.date
      })
      .from(overtimes)
      .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
      .where(eq(attendance.userId, userId))
      .orderBy(desc(overtimes.createdAt));

      res.json(userSpls);
    } catch (e: any) {
      console.error("Fetch my SPL error:", e);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Endpoint untuk mengecek apakah ada lembur yang selesai otomatis dan belum diisi alasannya
  app.get("/api/attendance/overtime/pending-missed", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const userId = Number((req.user as any)?.id || (req.session as any)?.userId);
      const userShift = await getEffectiveShiftForUser(userId);
      const adminDate = getAdminDate(userShift?.checkInTime);

      // Auto-close past ONGOING overtimes for this user (sessions that were started but never ended)
      // DO NOT auto-complete pending SPLs — those were never started and should be handled separately
      const pastUnclosed = await db.select({
        id: overtimes.id
      })
      .from(overtimes)
      .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
      .where(and(
        eq(attendance.userId, userId),
        eq(overtimes.status, "ongoing"),
        sql`DATE(${attendance.date}) < ${adminDate}`
      ));

      for (const ot of pastUnclosed) {
        await db.update(overtimes).set({
          endTime: new Date(),
          status: "completed",
          isAutoCompleted: true,
          finalDescription: "Lembur selesai otomatis oleh sistem (melewatkan absen akhir lembur)."
        }).where(eq(overtimes.id, ot.id));
      }

      // Fetch pending missed overtime without missedReason
      const pendingMissed = await db.select({
        id: overtimes.id,
        attendanceId: overtimes.attendanceId,
        startTime: overtimes.startTime,
        endTime: overtimes.endTime,
        description: overtimes.description,
        finalDescription: overtimes.finalDescription,
        splNumber: overtimes.splNumber,
        date: attendance.date
      })
      .from(overtimes)
      .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
      .where(and(
        eq(attendance.userId, userId),
        eq(overtimes.isAutoCompleted, true),
        or(
          isNull(overtimes.missedReason),
          eq(overtimes.missedReason, "")
        )
      ))
      .orderBy(desc(overtimes.id))
      .limit(1);

      if (pendingMissed.length > 0) {
        return res.json({ pendingMissed: pendingMissed[0] });
      }

      res.json({ pendingMissed: null });
    } catch (e: any) {
      console.error("Fetch pending missed overtime error:", e);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Endpoint untuk menyimpan alasan melewatkan lembur dari karyawan
  app.post("/api/attendance/overtime/submit-missed-reason", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const userId = Number((req.user as any)?.id || (req.session as any)?.userId);
      const { overtimeId, missedReason } = req.body;

      if (!overtimeId || !missedReason || !missedReason.trim()) {
        return res.status(400).json({ message: "Alasan / keterangan melewatkan lembur wajib diisi." });
      }

      const otRecord = await db.select({
        id: overtimes.id
      })
      .from(overtimes)
      .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
      .where(and(
        eq(overtimes.id, Number(overtimeId)),
        eq(attendance.userId, userId)
      ))
      .limit(1);

      if (otRecord.length === 0) {
        return res.status(404).json({ message: "Data lembur tidak ditemukan" });
      }

      await db.update(overtimes).set({
        missedReason: missedReason.trim()
      }).where(eq(overtimes.id, Number(overtimeId)));

      res.json({ message: "Alasan melewatkan lembur berhasil disimpan" });
    } catch (e: any) {
      console.error("Submit missed reason error:", e);
      res.status(500).json({ message: e.message || "Internal server error" });
    }
  });

  // Endpoint Admin Fetch All Overtimes (Daftar Lembur Real)
  app.get("/api/admin/overtimes", isAuthenticated, isAdmin, async (req: Request, res: Response) => {
    try {
      const allOvertimes = await db.select({
        id: overtimes.id,
        attendanceId: overtimes.attendanceId,
        startTime: overtimes.startTime,
        endTime: overtimes.endTime,
        splDocumentUrl: overtimes.splDocumentUrl,
        initialProofUrl: overtimes.initialProofUrl,
        finalProofUrl: overtimes.finalProofUrl,
        description: overtimes.description,
        finalDescription: overtimes.finalDescription,
        status: overtimes.status,
        employeeApproval: overtimes.employeeApproval,
        rejectionReason: overtimes.rejectionReason,
        isAutoCompleted: overtimes.isAutoCompleted,
        missedReason: overtimes.missedReason,
        splNumber: overtimes.splNumber,
        assignedBy: overtimes.assignedBy,
        createdAt: overtimes.createdAt,
        userId: attendance.userId,
        date: attendance.date,
        fullName: users.fullName,
        nik: users.nik,
        position: users.position,
        branch: users.branch
      })
      .from(overtimes)
      .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
      .innerJoin(users, eq(attendance.userId, users.id))
      .orderBy(desc(overtimes.createdAt));

      // Auto-repair any items with corrupted [object Promise] splDocumentUrl
      for (const item of allOvertimes) {
        if (item.splDocumentUrl && (item.splDocumentUrl.includes('[object') || item.splDocumentUrl.includes('Promise'))) {
          try {
            const splNum = item.splNumber || `SPL/MIP/${safeFormatDate(item.date, 'yyyyMMdd')}/${item.id}`;
            const repairedUrl = await generateAndSaveSplDocument({
              splNumber: splNum,
              employeeName: item.fullName || "Karyawan",
              employeeNik: item.nik || "-",
              employeePosition: item.position,
              employeeBranch: item.branch,
              date: safeFormatDate(item.date, "yyyy-MM-dd"),
              startTime: item.startTime ? safeFormatDate(item.startTime, "HH:mm") : "00:00",
              endTime: item.endTime ? safeFormatDate(item.endTime, "HH:mm") : "Selesai",
              description: item.description || "Surat Perintah Lembur",
              initialProofUrl: item.initialProofUrl,
              finalProofUrl: item.finalProofUrl,
              finalDescription: item.finalDescription
            });
            await db.update(overtimes).set({ splDocumentUrl: repairedUrl }).where(eq(overtimes.id, item.id));
            item.splDocumentUrl = repairedUrl;
          } catch (err) {
            console.error("Failed to repair splDocumentUrl:", err);
          }
        }
      }

      let breakMap: Record<string, number> = {};
      try {
        const [cfg] = await db.select().from(systemConfigs).where(eq(systemConfigs.key, "overtimeBreakMap")).limit(1);
        if (cfg?.value) breakMap = JSON.parse(cfg.value);
      } catch (_) {}

      const enrichedOvertimes = allOvertimes.map((item: any) => ({
        ...item,
        breakHours: breakMap[`ot_${item.id}`] !== undefined ? Number(breakMap[`ot_${item.id}`]) : undefined,
      }));

      res.json(enrichedOvertimes);
    } catch (e: any) {
      console.error("Fetch all overtimes error:", e);
      res.json([]);
    }
  });

  // Endpoint Admin Penugasan Lembur Baru (SPL) - Support Single atau Multi-Karyawan & Multi-Gambar Referensi
  app.post("/api/admin/overtimes/assign", isAuthenticated, isAdmin, upload.fields([
    { name: "splFile", maxCount: 1 },
    { name: "splFiles", maxCount: 10 }
  ]), async (req: Request, res: Response) => {
    try {
      const { userId, userIds, date, startTime, endTime, description } = req.body;
      let targetUserIds: number[] = [];
      if (Array.isArray(userIds)) {
        targetUserIds = userIds.map(Number);
      } else if (typeof userIds === "string") {
        try { targetUserIds = JSON.parse(userIds).map(Number); } catch (_) { targetUserIds = userIds.split(",").map(Number); }
      } else if (userId) {
        targetUserIds = [Number(userId)];
      }

      if (targetUserIds.length === 0 || !date || !startTime) {
        return res.status(400).json({ message: "Pilih minimal 1 Karyawan, Tanggal, dan Jam Mulai Wajib Diisi" });
      }

      const referenceCaptionsRaw = req.body.referenceCaptions;
      let referenceCaptions: string[] = [];
      if (typeof referenceCaptionsRaw === "string") {
        try { referenceCaptions = JSON.parse(referenceCaptionsRaw); } catch (_) { referenceCaptions = [referenceCaptionsRaw]; }
      } else if (Array.isArray(referenceCaptionsRaw)) {
        referenceCaptions = referenceCaptionsRaw;
      }

      const files = req.files as { [fieldname: string]: Express.Multer.File[] };
      const uploadedRefItems: { url: string; caption?: string }[] = [];

      if (files?.splFile?.[0]) {
        const singleUrl = await processSingleUpload(files.splFile[0], "overtimeSPL", `SPL_${date}`);
        if (singleUrl) uploadedRefItems.push({ url: singleUrl, caption: referenceCaptions[0] || "Gambar Referensi" });
      }
      if (files?.splFiles && files.splFiles.length > 0) {
        for (let i = 0; i < files.splFiles.length; i++) {
          const multiUrl = await processSingleUpload(files.splFiles[i], "overtimeSPL", `SPL_${date}`);
          if (multiUrl) uploadedRefItems.push({ url: multiUrl, caption: referenceCaptions[i] || `Gambar Referensi #${i + 1}` });
        }
      }

      const startDateObj = new Date(`${date}T${startTime}:00+07:00`);
      let endDateObj: Date | null = null;
      if (endTime) {
        let tempEnd = new Date(`${date}T${endTime}:00+07:00`);
        if (tempEnd < startDateObj) {
          // Detect likely AM/PM typo: if endHour < 12 AND startHour >= 6
          // this is almost certainly a PM typo (e.g. "03:30" meant "15:30")
          const endHour = parseInt((endTime || "").split(":")[0] || "0", 10);
          const startHour = parseInt((startTime || "").split(":")[0] || "0", 10);
          if (endHour < 12 && startHour >= 6) {
            return res.status(400).json({
              message: `Format jam selesai "${endTime}" terdeteksi sebagai ${endTime} Subuh (dini hari), ` +
                `sehingga lebih awal dari jam mulai "${startTime}". ` +
                `Jika maksud Anda ${endHour}:${endTime.split(":")[1] || "00"} Sore, ` +
                `gunakan format 24 jam: "${String(endHour + 12).padStart(2, "0")}:${endTime.split(":")[1] || "00"}". ` +
                `Silakan koreksi dan coba lagi.`
            });
          }
          // Genuine overnight shift → advance to next day
          tempEnd.setDate(tempEnd.getDate() + 1);
        }
        endDateObj = tempEnd;
      }

      const createdRecords: number[] = [];

      for (const targetId of targetUserIds) {
        const targetUser = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
        if (!targetUser.length) continue;

        let attRecord = await db.select().from(attendance).where(and(eq(attendance.userId, targetId), eq(attendance.date, date))).limit(1);
        let attendanceId: number;
        if (attRecord.length === 0) {
          const ownShiftForSpl = await resolveUserOwnShift(targetId);
          const insertRes: any = await db.insert(attendance).values({
            userId: targetId,
            date: date,
            status: "present",
            checkIn: null,
            shiftId: ownShiftForSpl.shiftId,
            shift: ownShiftForSpl.shiftName,
            notes: "Penugasan Lembur SPL"
          });
          attendanceId = insertRes[0]?.insertId || insertRes?.insertId;
          if (!attendanceId) {
            const [createdAtt] = await db.select().from(attendance).where(and(eq(attendance.userId, targetId), eq(attendance.date, date))).limit(1);
            attendanceId = createdAtt?.id;
          }
        } else {
          attendanceId = attRecord[0].id;
        }

        // Cancel any previous uncompleted overtimes for this attendanceId to prevent stale ongoing state
        await db.update(overtimes)
          .set({ status: "cancelled", employeeApproval: "rejected", rejectionReason: "Digantikan oleh penugasan SPL baru" })
          .where(
            and(
              eq(overtimes.attendanceId, attendanceId),
              ne(overtimes.status, "completed")
            )
          );

        const splNum = `SPL/MIP/${date.replace(/-/g, '')}/${Math.floor(1000 + Math.random() * 9000)}`;

        const finalSplUrl = await generateAndSaveSplDocument({
          splNumber: splNum,
          employeeName: targetUser[0].fullName || "Karyawan",
          employeeNik: targetUser[0].username,
          employeePosition: targetUser[0].position,
          employeeBranch: targetUser[0].branch,
          date: date,
          startTime: startTime,
          endTime: endTime || "Selesai",
          description: description || "Surat Perintah Lembur (SPL)",
          assignedBy: (req.user as any)?.fullName || "Manajemen PT MIP",
          referenceItems: uploadedRefItems
        });

        const insertOtRes: any = await (db.insert(overtimes) as any).values({
          attendanceId: attendanceId,
          startTime: startDateObj,
          endTime: endDateObj,
          description: description || "Surat Perintah Lembur (SPL)",
          splDocumentUrl: finalSplUrl,
          status: "pending",
          employeeApproval: "pending",
          splNumber: splNum,
          assignedBy: (req.user as any)?.id || (req.session as any)?.userId
        });

        const newOtId = insertOtRes[0]?.insertId || insertOtRes?.insertId;
        if (newOtId) createdRecords.push(newOtId);

        sendPushToUser(targetId, {
          title: "⚡ SURAT PERINTAH LEMBUR (SPL)",
          body: `Anda menerima Surat Perintah Lembur (SPL) tanggal ${date} jam ${startTime}. Silakan buka aplikasi untuk menyetujui.`,
          url: "/dashboard"
        });
      }

      res.json({ message: `Penugasan Lembur (SPL) berhasil dikirim untuk ${createdRecords.length} karyawan`, count: createdRecords.length });
    } catch (e: any) {
      console.error("Assign overtime error:", e);
      res.status(500).json({ message: e.message || "Internal server error" });
    }
  });

  // API Tambah & Edit Lembur Manual oleh Admin
  app.post("/api/admin/overtimes/manual", isAuthenticated, isAdmin, async (req: Request, res: Response) => {
    try {
      const { userId, date, attendanceId, startTime, endTime, description, finalDescription, status, employeeApproval, initialProofUrl, finalProofUrl } = req.body;
      let targetAttId = attendanceId ? Number(attendanceId) : null;

      if (!targetAttId) {
        if (!userId || (!date && !startTime)) {
          return res.status(400).json({ message: "Pilih Karyawan, Tanggal, dan Jam Mulai Wajib Diisi" });
        }
        const otDate = date || (startTime ? startTime.split('T')[0] : getAdminDate());
        let attRecord = await db.select().from(attendance).where(and(eq(attendance.userId, Number(userId)), eq(attendance.date, otDate))).limit(1);
        if (attRecord.length === 0) {
          const ownShiftForManualOt = await resolveUserOwnShift(Number(userId));
          const insertRes: any = await db.insert(attendance).values({
            userId: Number(userId),
            date: otDate,
            status: "present",
            checkIn: null,
            shiftId: ownShiftForManualOt.shiftId,
            shift: ownShiftForManualOt.shiftName,
            notes: "Lembur Manual Admin"
          });
          targetAttId = insertRes[0]?.insertId || insertRes?.insertId;
          if (!targetAttId) {
            const [createdAtt] = await db.select().from(attendance).where(and(eq(attendance.userId, Number(userId)), eq(attendance.date, otDate))).limit(1);
            targetAttId = createdAtt?.id;
          }
        } else {
          targetAttId = attRecord[0].id;
        }
      }

      if (!targetAttId || !startTime) {
        return res.status(400).json({ message: "Attendance ID dan Jam Mulai Wajib Diisi" });
      }

      const splDateStr = (date || (typeof startTime === 'string' ? startTime.split('T')[0] : safeFormatDate(new Date(), 'yyyy-MM-dd'))).replace(/-/g, '');
      const splNum = `SPL/MIP/${splDateStr}/${Math.floor(1000 + Math.random() * 9000)}`;

      const finalStatus = status || (endTime ? "completed" : "ongoing");
      const finalApproval = employeeApproval || (status === "pending" ? "pending" : "approved");

      const [newOt] = await (db.insert(overtimes) as any).values({
        attendanceId: targetAttId,
        startTime: new Date(startTime),
        endTime: endTime ? new Date(endTime) : null,
        description: description || "Lembur Manual Admin",
        finalDescription: finalDescription || null,
        status: finalStatus,
        employeeApproval: finalApproval,
        splNumber: splNum,
        assignedBy: (req.user as any)?.id,
        initialProofUrl: initialProofUrl || null,
        finalProofUrl: finalProofUrl || null,
      });
      const createdOtId = newOt?.insertId || newOt;
      if (req.body.breakHours !== undefined && createdOtId) {
        try {
          const [cfg] = await db.select().from(systemConfigs).where(eq(systemConfigs.key, "overtimeBreakMap")).limit(1);
          const breakMap = cfg?.value ? JSON.parse(cfg.value) : {};
          breakMap[`ot_${createdOtId}`] = Math.max(0, Number(req.body.breakHours) || 0);
          if (cfg) {
            await db.update(systemConfigs).set({ value: JSON.stringify(breakMap) }).where(eq(systemConfigs.key, "overtimeBreakMap"));
          } else {
            await db.insert(systemConfigs).values({ key: "overtimeBreakMap", value: JSON.stringify(breakMap) });
          }
        } catch (_) {}
      }
      res.json({ message: "Lembur manual berhasil ditambahkan", id: createdOtId });
    } catch (e: any) {
      console.error("Manual overtime error:", e);
      res.status(500).json({ message: e.message || "Internal server error" });
    }
  });

  app.put("/api/admin/overtimes/:id", isAuthenticated, isAdmin, async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const { startTime, endTime, description, finalDescription, status, employeeApproval, splNumber, isAutoCompleted, missedReason, userId } = req.body;
      const updateData: any = {};
      if (startTime) updateData.startTime = new Date(startTime);
      if (endTime !== undefined) updateData.endTime = endTime ? new Date(endTime) : null;
      if (description !== undefined) updateData.description = description;
      if (finalDescription !== undefined) updateData.finalDescription = finalDescription;
      if (status) updateData.status = status;
      if (employeeApproval) updateData.employeeApproval = employeeApproval;
      if (splNumber) updateData.splNumber = splNumber;
      if (isAutoCompleted !== undefined) updateData.isAutoCompleted = isAutoCompleted;
      if (missedReason !== undefined) updateData.missedReason = missedReason;

      await db.update(overtimes).set(updateData).where(eq(overtimes.id, id));

      // Sinkronisasi record attendance jika tanggal atau userId diperbarui
      if (startTime || userId) {
        const existingOt = await db.select().from(overtimes).where(eq(overtimes.id, id)).limit(1);
        if (existingOt.length > 0 && existingOt[0].attendanceId) {
          const attUpdates: any = {};
          if (startTime) attUpdates.date = new Date(startTime);
          if (userId) attUpdates.userId = Number(userId);
          await db.update(attendance).set(attUpdates).where(eq(attendance.id, existingOt[0].attendanceId));
        }
      }

      if (req.body.breakHours !== undefined && id) {
        try {
          const [cfg] = await db.select().from(systemConfigs).where(eq(systemConfigs.key, "overtimeBreakMap")).limit(1);
          const breakMap = cfg?.value ? JSON.parse(cfg.value) : {};
          breakMap[`ot_${id}`] = Math.max(0, Number(req.body.breakHours) || 0);
          if (cfg) {
            await db.update(systemConfigs).set({ value: JSON.stringify(breakMap) }).where(eq(systemConfigs.key, "overtimeBreakMap"));
          } else {
            await db.insert(systemConfigs).values({ key: "overtimeBreakMap", value: JSON.stringify(breakMap) });
          }
        } catch (_) {}
      }

      res.json({ message: "Data lembur berhasil diperbarui" });
    } catch (e: any) {
      res.status(500).json({ message: e.message || "Internal server error" });
    }
  });

  app.post("/api/admin/overtimes/break-hours", isAuthenticated, isAdmin, async (req: Request, res: Response) => {
    try {
      const { key, breakHours } = req.body || {};
      if (!key) return res.status(400).json({ message: "Key diperlukan" });
      const [cfg] = await db.select().from(systemConfigs).where(eq(systemConfigs.key, "overtimeBreakMap")).limit(1);
      const breakMap = cfg?.value ? JSON.parse(cfg.value) : {};
      const hrs = Math.max(0, Number(breakHours) || 0);
      if (hrs > 0) {
        breakMap[String(key)] = hrs;
      } else {
        delete breakMap[String(key)];
      }
      if (cfg) {
        await db.update(systemConfigs).set({ value: JSON.stringify(breakMap) }).where(eq(systemConfigs.key, "overtimeBreakMap"));
      } else {
        await db.insert(systemConfigs).values({ key: "overtimeBreakMap", value: JSON.stringify(breakMap) });
      }
      res.json({ message: "Potongan jam istirahat lembur berhasil disimpan", overtimeBreakMap: breakMap });
    } catch (e: any) {
      res.status(500).json({ message: e.message || "Internal server error" });
    }
  });

  app.delete("/api/admin/overtimes/:id", isAuthenticated, isAdmin, async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      await db.delete(overtimes).where(eq(overtimes.id, id));
      res.json({ message: "Data lembur berhasil dihapus" });
    } catch (e: any) {
      res.status(500).json({ message: e.message || "Internal server error" });
    }
  });

  // Helper to check if an unclosed session is a forgotten checkout from a previous shift/day
  const isForgottenCheckoutSession = (rec: any, currentAdminDate: string): boolean => {
    if (!rec || !rec.checkIn || rec.checkOut) return false;
    const recDateStr = rec.date instanceof Date
      ? rec.date.toISOString().split("T")[0]
      : String(rec.date).split("T")[0];
    const elapsedHours = (Date.now() - new Date(rec.checkIn).getTime()) / (1000 * 60 * 60);
    if (elapsedHours >= 16) return true;
    if (recDateStr < currentAdminDate && elapsedHours >= 13) return true;
    return false;
  };

  app.get("/api/attendance/pending-forgotten-checkout", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const userId = Number((req.user as any)?.id || (req.session as any)?.userId);
      const userShift = await getEffectiveShiftForUser(userId);
      const adminDate = getAdminDate(userShift?.checkInTime);

      const openSessions = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.userId, userId),
            isNotNull(attendance.checkIn),
            isNull(attendance.checkOut),
            inArray(attendance.status, ["present", "late"])
          )
        )
        .orderBy(desc(attendance.date), desc(attendance.id));

      const forgotten = openSessions.find(s => isForgottenCheckoutSession(s, adminDate));
      if (!forgotten) {
        return res.json({ pendingCheckout: null });
      }

      let defaultCheckOutTime = userShift?.checkOutTime || "17:00";
      if (forgotten.shiftId && Number(forgotten.shiftId) > 0) {
        const [sRec] = await db.select().from(shifts).where(eq(shifts.id, Number(forgotten.shiftId))).limit(1);
        if (sRec?.checkOutTime) defaultCheckOutTime = sRec.checkOutTime;
      }

      return res.json({
        pendingCheckout: {
          id: forgotten.id,
          date: forgotten.date,
          checkIn: forgotten.checkIn,
          shift: forgotten.shift || userShift?.name || "Shift Reguler",
          defaultCheckOutTime: defaultCheckOutTime.slice(0, 5),
        }
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/attendance/resolve-forgotten-checkout", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const userId = Number((req.user as any)?.id || (req.session as any)?.userId);
      const { attendanceId, checkOutTime } = req.body || {};

      if (!attendanceId || !checkOutTime || !/^\d{2}:\d{2}$/.test(String(checkOutTime).trim())) {
        return res.status(400).json({ message: "Pilih jam pulang terakhir dengan format HH:mm (contoh 17:00)." });
      }

      const [rec] = await db
        .select()
        .from(attendance)
        .where(and(eq(attendance.id, Number(attendanceId)), eq(attendance.userId, userId)))
        .limit(1);

      if (!rec) {
        return res.status(404).json({ message: "Data sesi absensi tidak ditemukan." });
      }

      const recDateStr = rec.date instanceof Date
        ? rec.date.toISOString().split("T")[0]
        : String(rec.date).split("T")[0];
      const cleanTime = String(checkOutTime).trim();
      const checkOutDate = new Date(`${recDateStr}T${cleanTime}:00+07:00`);

      if (rec.checkIn && checkOutDate.getTime() <= new Date(rec.checkIn).getTime()) {
        checkOutDate.setDate(checkOutDate.getDate() + 1);
      }

      const noteSuffix = `(Lupa Absen Pulang - Konfirmasi Jam Pulang: ${cleanTime})`;
      const newNotes = rec.notes ? `${rec.notes}\n${noteSuffix}` : noteSuffix;

      // Tutup sesi tersebut (serta sesi duplikat di tanggal yang sama jika ada)
      await db
        .update(attendance)
        .set({
          checkOut: checkOutDate,
          notes: newNotes,
        })
        .where(
          and(
            eq(attendance.userId, userId),
            isNull(attendance.checkOut),
            sql`DATE(${attendance.date}) = ${recDateStr}`
          )
        );

      res.json({ message: "Jam pulang berhasil disimpan. Silakan lanjutkan absensi hari ini." });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/attendance/today", isAuthenticated, async (req: Request, res: Response) => {
    await autoCloseExpiredSessions((req.user as any).id);
    const userId = (req.user as any).id;
    const userShift = await getEffectiveShiftForUser(userId);
    const adminDate = getAdminDate(userShift?.checkInTime);

    try {
      const todaySessions = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.userId, userId),
            isNotNull(attendance.checkIn),
            or(
              sql`DATE(${attendance.date}) = ${adminDate}`,
              isNull(attendance.checkOut)
            )
          )
        )
        .orderBy(attendance.sessionNumber);

      res.json(todaySessions.filter(s => !isForgottenCheckoutSession(s, adminDate)));
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 8. Get Personal Attendance History
  app.get("/api/attendance/history", isAuthenticated, async (req: Request, res: Response) => {
    await autoCloseExpiredSessions((req.user as any).id);
    const userId = (req.user as any).id;
    try {
      const list = await db
        .select()
        .from(attendance)
        .where(and(eq(attendance.userId, userId), isNotNull(attendance.checkIn)))
        .orderBy(desc(attendance.date), desc(attendance.sessionNumber));

      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 9. Employee Leave Requests
  app.get("/api/leave-requests", isAuthenticated, async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    try {
      const list = await db
        .select()
        .from(leaveRequests)
        .where(eq(leaveRequests.userId, userId))
        .orderBy(desc(leaveRequests.createdAt));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/leave-requests", isAuthenticated, async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    const { startDate, endDate, selectedDates, reason } = req.body;

    if (!startDate || !endDate || !reason) {
      return res.status(400).json({ message: "Data tidak lengkap" });
    }

    try {
      const datesStr = Array.isArray(selectedDates) ? selectedDates.join(",") : (selectedDates || startDate);
      await db.insert(leaveRequests).values({
        userId,
        startDate,
        endDate,
        selectedDates: datesStr,
        reason,
        status: "pending",
      });
      res.status(201).json({ message: "Pengajuan cuti berhasil diajukan" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/leave-requests/:id/cancel", isAuthenticated, async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    const targetId = Number(req.params.id);
    try {
      const [reqRecord] = await db.select().from(leaveRequests).where(and(eq(leaveRequests.id, targetId), eq(leaveRequests.userId, userId))).limit(1);
      if (!reqRecord) {
        return res.status(404).json({ message: "Pengajuan tidak ditemukan" });
      }
      await db.update(leaveRequests).set({ status: "cancelled" }).where(eq(leaveRequests.id, targetId));
      res.json({ message: "Pengajuan cuti berhasil dibatalkan" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/leave-balance", isAuthenticated, async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    try {
      // Find all approved leave requests
      const approvedRequests = await db
        .select()
        .from(leaveRequests)
        .where(and(eq(leaveRequests.userId, userId), eq(leaveRequests.status, "approved")));

      let used = 0;
      approvedRequests.forEach(req => {
        if (req.selectedDates) {
          used += req.selectedDates.split(",").length;
        } else if (req.startDate && req.endDate) {
          const diffTime = Math.abs(new Date(req.endDate).getTime() - new Date(req.startDate).getTime());
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
          used += diffDays;
        }
      });

      const limit = 12; // Standard jatah cuti limit
      const remaining = Math.max(0, limit - used);

      res.json({
        used,
        remaining,
        limit
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 10. Employee Complaints & Upload
  app.get("/api/employee/complaints", isAuthenticated, async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    try {
      // Find complaints and link their photos
      const userComplaints = await db
        .select()
        .from(complaints)
        .where(eq(complaints.userId, userId))
        .orderBy(desc(complaints.createdAt));

      const response = [];
      for (const comp of userComplaints) {
        const photos = await db
          .select()
          .from(complaintPhotos)
          .where(eq(complaintPhotos.complaintId, comp.id));
        response.push({ ...comp, photos });
      }

      res.json(response);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/employee/complaints", isAuthenticated, async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    const { title, description, photos } = req.body;

    if (!title || !description) {
      return res.status(400).json({ message: "Data tidak lengkap" });
    }

    try {
      // Insert complaint
      const [insertResult] = await (db.insert(complaints) as any).values({
        userId,
        title,
        description,
        status: "pending",
        createdAt: new Date(),
      });

      const complaintId = insertResult.insertId;

      // Insert photos
      if (photos && Array.isArray(photos) && photos.length > 0) {
        for (const photo of photos) {
          await db.insert(complaintPhotos).values({
            complaintId,
            photoUrl: photo.url,
            caption: photo.caption || null,
          });
        }
      }

      // Fetch the newly created complaint so we can return it
      const [newComplaint] = await db.select().from(complaints).where(eq(complaints.id, complaintId));

      const photosData = await db.select().from(complaintPhotos).where(eq(complaintPhotos.complaintId, complaintId));

      res.status(201).json({ 
        message: "Pengaduan berhasil diajukan",
        complaint: { ...newComplaint, photos: photosData }
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/employee/complaints/:id", isAuthenticated, async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    const targetId = parseInt(req.params.id);
    
    try {
      // Pastikan pengaduan milik user ini
      const [complaint] = await db.select().from(complaints).where(and(eq(complaints.id, targetId), eq(complaints.userId, userId)));
      if (!complaint) return res.status(404).json({ message: "Pengaduan tidak ditemukan" });

      await db.delete(complaintPhotos).where(eq(complaintPhotos.complaintId, targetId));
      await db.delete(complaints).where(eq(complaints.id, targetId));

      res.json({ message: "Pengaduan berhasil dihapus" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/employee/documents/all", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const userId = Number((req.user as any)?.id || (req.session as any)?.userId);

      // Clean up any unapproved dummy SPs if any exist
      try {
        await db.delete(warningLetters).where(ne(warningLetters.status, 'approved'));
      } catch (_) {}

      const splList = await db.select({
        id: overtimes.id,
        attendanceId: overtimes.attendanceId,
        startTime: overtimes.startTime,
        endTime: overtimes.endTime,
        splDocumentUrl: overtimes.splDocumentUrl,
        description: overtimes.description,
        status: overtimes.status,
        employeeApproval: overtimes.employeeApproval,
        rejectionReason: overtimes.rejectionReason,
        splNumber: overtimes.splNumber,
        createdAt: overtimes.createdAt,
        date: attendance.date
      })
      .from(overtimes)
      .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
      .where(eq(attendance.userId, userId))
      .orderBy(desc(overtimes.createdAt));

      const sp = await db
        .select()
        .from(warningLetters)
        .where(and(eq(warningLetters.userId, userId), eq(warningLetters.status, 'approved')))
        .orderBy(desc(warningLetters.createdAt));

      const mut = await db
        .select()
        .from(mutations)
        .where(and(eq(mutations.userId, userId), eq(mutations.status, 'approved')))
        .orderBy(desc(mutations.createdAt));

      const resg = await db
        .select()
        .from(resignations)
        .where(and(eq(resignations.userId, userId), eq(resignations.status, 'approved')))
        .orderBy(desc(resignations.createdAt));

      res.json({
        spl: splList,
        warningLetters: sp,
        mutations: mut,
        resignations: resg,
      });
    } catch (err: any) {
      console.error("Fetch all employee documents error:", err);
      res.status(500).json({ message: err.message });
    }
  });

  // 11. Employee popup notification checking
  // Cutoff date is 2026-06-10T04:00:00.000Z UTC (11:00 WIB)
  app.get("/api/employee/documents", isAuthenticated, async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    const cutoff = new Date("2026-06-10T04:00:00.000Z");

    try {
      const sp = await db
        .select()
        .from(warningLetters)
        .where(and(
            eq(warningLetters.userId, userId), 
            eq(warningLetters.status, 'approved'),
            gte(warningLetters.createdAt, cutoff)
        ));

      const mut = await db
        .select()
        .from(mutations)
        .where(and(
            eq(mutations.userId, userId), 
            eq(mutations.status, 'approved'),
            gte(mutations.createdAt, cutoff)
        ));

      const resg = await db
        .select()
        .from(resignations)
        .where(and(
            eq(resignations.userId, userId), 
            eq(resignations.status, 'approved'),
            gte(resignations.createdAt, cutoff)
        ));

      res.json({
        warningLetters: sp,
        mutations: mut,
        resignations: resg,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });


  // ================= ANNOUNCEMENTS (Info Board) =================

  // GET all announcements (public for authenticated users)
  app.get("/api/announcements", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const list = await db.select().from(announcements).orderBy(desc(announcements.createdAt));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // POST create announcement (admin only)
  app.post("/api/announcements", isAdmin, upload.single("image"), async (req: Request, res: Response) => {
    try {
      const { title, content, expiresAt } = req.body;
      if (!title || !content) {
        return res.status(400).json({ message: "Judul dan konten wajib diisi" });
      }

      let imageUrl: string | null = null;
      if (req.file) {
        const username = (req.user as any).username;
        imageUrl = await processSingleUpload(req.file, "document", username);
      }

      const authorId = (req.user as any).id;
      await (db.insert(announcements) as any).values({
        title,
        content,
        imageUrl,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        authorId,
      });

      res.status(201).json({ message: "Informasi berhasil diterbitkan" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // PATCH update announcement (admin only)
  app.patch("/api/announcements/:id", isAdmin, upload.single("image"), async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const { title, content, expiresAt } = req.body;

      const updates: any = {};
      if (title) updates.title = title;
      if (content) updates.content = content;
      if (expiresAt) updates.expiresAt = new Date(expiresAt);
      if (req.file) {
        const username = (req.user as any).username;
        updates.imageUrl = await processSingleUpload(req.file, "document", username);
      }

      await db.update(announcements).set(updates).where(eq(announcements.id, id));
      res.json({ message: "Informasi berhasil diperbarui" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // DELETE announcement (admin only)
  app.delete("/api/announcements/:id", isAdmin, async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      await db.delete(announcements).where(eq(announcements.id, id));
      res.json({ message: "Informasi berhasil dihapus" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // ================= ADMIN & SUPERADMIN =================

  // Dashboard Stats: total employees + present today
  app.get("/api/admin/stats", isAdmin, async (req: Request, res: Response) => {
    try {
      const adminDate = getAdminDate();
      // Count all approved employees
      const allEmployees = await db
        .select()
        .from(users)
        .where(and(eq(users.role, "employee"), eq(users.registrationStatus, "approved")));
      const totalEmployees = allEmployees.length;

      // Count unique employees who clocked in today
      const todayAttendance = await db
        .select()
        .from(attendance)
        .where(sql`DATE(${attendance.date}) = ${adminDate}`);
      const presentUserIds = new Set(todayAttendance.map(a => a.userId));
      const presentToday = presentUserIds.size;

      res.json({ totalEmployees, presentToday });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Dashboard Stats: pending complaints count
  app.get("/api/admin/complaints/stats", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db
        .select()
        .from(complaints)
        .where(eq(complaints.status, "pending"));
      res.json({ pendingCount: list.length });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 1. Unverified employees list (+ auto-clean Zz Probe bot spam)
  app.get("/api/admin/unverified-employees", isAdmin, async (req: Request, res: Response) => {
    try {
      // Auto-clean pending bot spam accounts (e.g. "ZZ PROBE")
      await db
        .delete(users)
        .where(
          and(
            eq(users.registrationStatus, "pending"),
            sql`UPPER(${users.fullName}) LIKE '%ZZ PROBE%'`
          )
        );

      const list = await db
        .select()
        .from(users)
        .where(eq(users.registrationStatus, "pending"));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 1b. Bulk delete pending/unverified employees
  app.post("/api/admin/unverified-employees/bulk-delete", isAdmin, async (req: Request, res: Response) => {
    try {
      const { userIds } = req.body || {};
      if (!Array.isArray(userIds) || userIds.length === 0) {
        return res.status(400).json({ message: "Pilih minimal 1 pendaftaran untuk dihapus" });
      }
      let deletedCount = 0;
      for (const id of userIds) {
        const numId = Number(id);
        if (!isNaN(numId)) {
          await db.delete(users).where(and(eq(users.id, numId), ne(users.registrationStatus, "approved")));
          deletedCount++;
        }
      }
      res.json({ message: `${deletedCount} pendaftaran berhasil dihapus permanen.`, deletedCount });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });
  app.get("/api/admin/unverified-employees-legacy", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db
        .select()
        .from(users)
        .where(eq(users.registrationStatus, "pending"));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 2. Approve/reject employee
  app.post("/api/admin/verify-employee/:id", isAdmin, async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    const { action } = req.body; // "approve" or "reject"

    try {
      const status = action === "approve" ? "approved" : "rejected";
      await db
        .update(users)
        .set({ registrationStatus: status })
        .where(eq(users.id, targetId));

      res.json({ message: `Tenaga Kerja berhasil di-${action}` });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 3. Get all active approved employees
  app.get("/api/admin/employees", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db
        .select()
        .from(users)
        .where(and(eq(users.role, "employee"), eq(users.registrationStatus, "approved")));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Get all users for admin list
  app.get("/api/admin/users", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db
        .select()
        .from(users);
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Get activity logs (restricted to superadmin)
  app.get("/api/admin/activity-logs", isAdmin, async (req: Request, res: Response) => {
    if ((req.user as any).role !== "superadmin") {
      return res.status(403).json({ message: "Akses ditolak: Khusus Super Admin" });
    }
    try {
      const list = await db
        .select({
          id: activityLogs.id,
          userId: activityLogs.userId,
          action: activityLogs.action,
          details: activityLogs.details,
          createdAt: activityLogs.createdAt,
          userFullName: users.fullName,
          userRole: users.role,
        })
        .from(activityLogs)
        .leftJoin(users, eq(activityLogs.userId, users.id))
        .orderBy(desc(activityLogs.createdAt));

      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Create admin/employee user
  app.post("/api/admin/users", isAdmin, upload.fields([
    { name: "photo", maxCount: 1 },
    { name: "ktpPhoto", maxCount: 1 },
    { name: "bpjsPhoto", maxCount: 1 },
    { name: "npwpPhoto", maxCount: 1 },
    { name: "kkPhoto", maxCount: 1 },
  ]), async (req: Request, res: Response) => {
    try {
      const { 
        fullName, username, password, role, nik, branch, position, email,
        phoneNumber, religion, npwp, bpjs, birthPlace, birthDate, gender,
        address, joinDate, employmentStatus, shift, registrationStatus, kkNumber
      } = req.body;
      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;

      if (!fullName || !username || !password || !role) {
        return res.status(400).json({ message: "Semua kolom wajib diisi" });
      }

      // Check if username already exists
      const [existingUser] = await db
        .select()
        .from(users)
        .where(eq(users.username, username))
        .limit(1);

      if (existingUser) {
        return res.status(400).json({ message: "Username sudah digunakan" });
      }

      const hashedPassword = await hashPassword(password);
      
      const insertData: any = {
        fullName,
        username,
        password: hashedPassword,
        role,
        nik: nik || null,
        branch: branch || null,
        position: position || null,
        email: email || null,
        phoneNumber: phoneNumber || null,
        religion: religion || null,
        npwp: npwp || null,
        bpjs: bpjs || null,
        birthPlace: birthPlace || null,
        birthDate: birthDate || null,
        gender: gender || "Laki-laki",
        address: address || null,
        joinDate: joinDate || null,
        employmentStatus: employmentStatus || null,
        shift: shift || null,
        registrationStatus: registrationStatus || "approved",
        kkNumber: kkNumber || null,
      };

      const uploadName = nik || username;
      if (files?.photo?.[0]) {
        insertData.photoUrl = await processSingleUpload(files.photo[0], "profile", uploadName, "Profil");
      }
      if (files?.ktpPhoto?.[0]) {
        insertData.ktpPhotoUrl = await processSingleUpload(files.ktpPhoto[0], "document", uploadName, "KTP");
      }
      if (files?.bpjsPhoto?.[0]) {
        insertData.bpjsPhotoUrl = await processSingleUpload(files.bpjsPhoto[0], "document", uploadName, "BPJS");
      }
      if (files?.npwpPhoto?.[0]) {
        insertData.npwpPhotoUrl = await processSingleUpload(files.npwpPhoto[0], "document", uploadName, "NPWP");
      }
      if (files?.kkPhoto?.[0]) {
        insertData.kkPhotoUrl = await processSingleUpload(files.kkPhoto[0], "document", uploadName, "KK");
      }

      const [newUser] = await db.insert(users).values(insertData);

      res.status(201).json(newUser);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Update admin/employee user
  app.patch("/api/admin/users/:id", isAdmin, upload.fields([
    { name: "photo", maxCount: 1 },
    { name: "ktpPhoto", maxCount: 1 },
    { name: "bpjsPhoto", maxCount: 1 },
    { name: "npwpPhoto", maxCount: 1 },
    { name: "kkPhoto", maxCount: 1 },
  ]), async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    try {
      const { 
        fullName, username, password, role, nik, branch, position, email,
        phoneNumber, religion, npwp, bpjs, birthPlace, birthDate, gender,
        address, joinDate, employmentStatus, shift, registrationStatus, kkNumber
      } = req.body;
      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;

      const updateData: any = {};
      if (fullName) updateData.fullName = fullName;
      if (username) {
        const [existingUser] = await db.select().from(users).where(eq(users.username, username)).limit(1);
        if (existingUser && existingUser.id !== targetId) {
          return res.status(400).json({ message: "Username sudah digunakan oleh user lain" });
        }
        updateData.username = username;
      }
      if (role) updateData.role = role;
      if (password && password.trim().length > 0) {
        updateData.password = await hashPassword(password);
      }
      
      // Additional employee fields
      if (nik !== undefined) updateData.nik = nik;
      if (branch !== undefined) updateData.branch = branch;
      if (position !== undefined) updateData.position = position;
      if (email !== undefined) updateData.email = email;
      if (phoneNumber !== undefined) updateData.phoneNumber = phoneNumber;
      if (religion !== undefined) updateData.religion = religion;
      if (npwp !== undefined) updateData.npwp = npwp;
      if (bpjs !== undefined) updateData.bpjs = bpjs;
      if (birthPlace !== undefined) updateData.birthPlace = birthPlace;
      if (birthDate !== undefined) updateData.birthDate = birthDate || null;
      if (gender !== undefined) updateData.gender = gender;
      if (address !== undefined) updateData.address = address;
      if (joinDate !== undefined) updateData.joinDate = joinDate;
      if (employmentStatus !== undefined) updateData.employmentStatus = employmentStatus;
      if (shift !== undefined) updateData.shift = shift;
      if (registrationStatus !== undefined) updateData.registrationStatus = registrationStatus;
      if (kkNumber !== undefined) updateData.kkNumber = kkNumber;

      // Handle photos
      const uploadName = nik || username || `user_${targetId}`;
      if (files?.photo?.[0]) {
        updateData.photoUrl = await processSingleUpload(files.photo[0], "profile", uploadName, "Profil");
      }
      if (files?.ktpPhoto?.[0]) {
        updateData.ktpPhotoUrl = await processSingleUpload(files.ktpPhoto[0], "document", uploadName, "KTP");
      }
      if (files?.bpjsPhoto?.[0]) {
        updateData.bpjsPhotoUrl = await processSingleUpload(files.bpjsPhoto[0], "document", uploadName, "BPJS");
      }
      if (files?.npwpPhoto?.[0]) {
        updateData.npwpPhotoUrl = await processSingleUpload(files.npwpPhoto[0], "document", uploadName, "NPWP");
      }

      await db.update(users).set(updateData).where(eq(users.id, targetId));
      const [updatedUser] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      res.json(updatedUser);
    } catch (err: any) {
      console.error("Update user error:", err);
      res.status(500).json({ message: err.message });
    }
  });

  // 4. Delete user permanently
  app.delete("/api/admin/users/:id", isAdmin, async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    try {
      // 1. Delete complaint photos
      const userComplaints = await db.select({ id: complaints.id }).from(complaints).where(eq(complaints.userId, targetId));
      if (userComplaints.length > 0) {
        const complaintIds = userComplaints.map(c => c.id);
        await db.delete(complaintPhotos).where(inArray(complaintPhotos.complaintId, complaintIds));
      }

      // 2. Delete all other related records
      await Promise.all([
        db.delete(complaints).where(eq(complaints.userId, targetId)),
        db.delete(attendance).where(eq(attendance.userId, targetId)),
        db.delete(leaveRequests).where(eq(leaveRequests.userId, targetId)),
        db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, targetId)),
        db.delete(resignations).where(eq(resignations.userId, targetId)),
        db.delete(mutations).where(eq(mutations.userId, targetId)),
        db.delete(warningLetters).where(eq(warningLetters.userId, targetId)),
        db.delete(activityLogs).where(eq(activityLogs.userId, targetId)),
      ]);

      // 3. Delete user
      await db.delete(users).where(eq(users.id, targetId));
      res.json({ message: "User berhasil dihapus secara permanen beserta seluruh datanya" });
    } catch (err: any) {
      console.error("Error deleting user:", err);
      res.status(500).json({ message: err.message });
    }
  });

  // 4.1 Get user documents
  app.get("/api/admin/users/:id/documents", isAdmin, async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    try {
      const [user] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const documents = [];

      if (user.ktpPhotoUrl) documents.push({ name: "KTP", url: user.ktpPhotoUrl, type: "Profil" });
      if (user.npwpPhotoUrl) documents.push({ name: "NPWP", url: user.npwpPhotoUrl, type: "Profil" });
      if (user.bpjsPhotoUrl) documents.push({ name: "BPJS", url: user.bpjsPhotoUrl, type: "Profil" });
      if (user.kkPhotoUrl) documents.push({ name: "KK", url: user.kkPhotoUrl, type: "Profil" });

      const userMutations = await db.select().from(mutations).where(eq(mutations.userId, targetId));
      for (const m of userMutations) {
        if (m.documentUrl) {
          documents.push({ name: `Surat ${m.type} (${m.createdAt?.toLocaleDateString()})`, url: m.documentUrl, type: "Mutasi" });
        }
      }

      const userWarningLetters = await db.select().from(warningLetters).where(eq(warningLetters.userId, targetId));
      for (const w of userWarningLetters) {
        if (w.documentUrl) {
          documents.push({ name: `Surat Peringatan ${w.type} (${w.startDate})`, url: w.documentUrl, type: "Peringatan" });
        }
      }

      const userResignations = await db.select().from(resignations).where(eq(resignations.userId, targetId));
      for (const r of userResignations) {
        if (r.documentUrl) {
          documents.push({ name: `Surat Resign (${r.resignDate})`, url: r.documentUrl, type: "Resign" });
        }
      }
      
      const userComplaints = await db.select().from(complaints).where(eq(complaints.userId, targetId));
      for (const c of userComplaints) {
        if (c.feedbackDocumentUrl) {
          documents.push({ name: `Dokumen Pengaduan: ${c.title}`, url: c.feedbackDocumentUrl, type: "Pengaduan" });
        }
      }

      res.json(documents);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 5. Shift management
  app.get("/api/shifts", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const list = await db.select().from(shifts);
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/admin/shifts", isAdmin, async (req: Request, res: Response) => {
    const { name, checkInTime, checkOutTime, description } = req.body;
    if (!name || !checkInTime || !checkOutTime) {
      return res.status(400).json({ message: "Data shift tidak lengkap" });
    }
    try {
      await db.insert(shifts).values({
        name,
        checkInTime,
        checkOutTime,
        description: description || null,
      });
      res.status(201).json({ message: "Shift berhasil dibuat" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.patch("/api/admin/shifts/:id", isAdmin, async (req: Request, res: Response) => {
    const { name, checkInTime, checkOutTime, description } = req.body;
    try {
      await db.update(shifts)
        .set({
          ...(name && { name }),
          ...(checkInTime && { checkInTime }),
          ...(checkOutTime && { checkOutTime }),
          ...(description !== undefined && { description: description || null }),
        })
        .where(eq(shifts.id, Number(req.params.id)));
      res.json({ message: "Shift berhasil diperbarui" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/admin/shifts/:id", isAdmin, async (req: Request, res: Response) => {
    try {
      await db.delete(shifts).where(eq(shifts.id, Number(req.params.id)));
      res.json({ message: "Shift berhasil dihapus" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 6. Mutasi, Promosi, Demosi
  app.get("/api/admin/mutations", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db.select().from(mutations).orderBy(desc(mutations.createdAt));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/admin/mutations", isAdmin, upload.single("document"), async (req: Request, res: Response) => {
    const { userId, type, oldBranch, newBranch, oldPosition, newPosition, notes } = req.body;
    if (!userId || !type) {
      return res.status(400).json({ message: "Data tidak lengkap" });
    }

    try {
      const username = (req.user as any).username;
      const userRole = (req.user as any).role;
      // Only superadmin can upload documents
      const docUrl = (req.file && userRole === 'superadmin') ? await processSingleUpload(req.file, "document", username) : null;
      
      const newMutation = {
        userId: Number(userId),
        type,
        oldBranch: oldBranch || null,
        newBranch: newBranch || null,
        oldPosition: oldPosition || null,
        newPosition: newPosition || null,
        documentUrl: docUrl,
        status: docUrl ? "approved" : "pending",
        notes: notes || null,
      };

      await db.insert(mutations).values(newMutation);

      // If approved, instantly update employee branch and position
      if (newMutation.status === "approved") {
        const updates: any = {};
        if (newBranch) updates.branch = newBranch;
        if (newPosition) updates.position = newPosition;
        if (Object.keys(updates).length > 0) {
          await db.update(users).set(updates).where(eq(users.id, Number(userId)));
        }
      }

      res.status(201).json({ message: docUrl ? "Mutasi berhasil disetujui" : "Pengajuan Mutasi berhasil dicatat (Menunggu Persetujuan)" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.patch("/api/admin/mutations/:id", isAdmin, upload.single("document"), async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    const { type, newBranch, newPosition, notes, status } = req.body;
    
    try {
      const [existing] = await db.select().from(mutations).where(eq(mutations.id, targetId)).limit(1);
      if (!existing) return res.status(404).json({ message: "Data tidak ditemukan" });

      const updates: any = {};
      if (type) updates.type = type;
      if (newBranch) updates.newBranch = newBranch;
      if (newPosition) updates.newPosition = newPosition;
      if (notes) updates.notes = notes;

      const userRole = (req.user as any).role;
      
      if (status) {
        if (userRole !== 'superadmin' && status !== 'pending') {
          return res.status(403).json({ message: "Hanya Super Admin yang dapat menyetujui" });
        }
        updates.status = status;
      }

      if (req.file) {
        if (userRole !== 'superadmin') {
           return res.status(403).json({ message: "Hanya Super Admin yang dapat mengunggah SK" });
        }
        const username = (req.user as any).username;
        updates.documentUrl = await processSingleUpload(req.file, "document", username);
        updates.status = "approved"; // Automatically approve if document is uploaded
      }

      await db.update(mutations).set(updates).where(eq(mutations.id, targetId));

      // Apply the branch/position change if just approved
      if (updates.status === "approved" || existing.status === "approved") {
         const userUpdates: any = {};
         if (updates.newBranch || existing.newBranch) userUpdates.branch = updates.newBranch || existing.newBranch;
         if (updates.newPosition || existing.newPosition) userUpdates.position = updates.newPosition || existing.newPosition;
         if (Object.keys(userUpdates).length > 0) {
            await db.update(users).set(userUpdates).where(eq(users.id, existing.userId));
         }
      }

      res.json({ message: "Data Mutasi berhasil diperbarui" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/admin/mutations/:id", isAdmin, async (req: Request, res: Response) => {
    try {
      await db.delete(mutations).where(eq(mutations.id, Number(req.params.id)));
      res.json({ message: "Data Mutasi berhasil dihapus" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/admin/warning-letters", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db
        .select({
          id: warningLetters.id,
          userId: warningLetters.userId,
          type: warningLetters.type,
          startDate: warningLetters.startDate,
          endDate: warningLetters.endDate,
          status: warningLetters.status,
          documentUrl: warningLetters.documentUrl,
          notes: warningLetters.notes,
          createdAt: warningLetters.createdAt,
          user: {
            fullName: users.fullName,
            nik: users.nik,
          },
        })
        .from(warningLetters)
        .leftJoin(users, eq(warningLetters.userId, users.id))
        .orderBy(desc(warningLetters.createdAt));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/admin/warning-letters", isAdmin, upload.single("document"), async (req: Request, res: Response) => {
    const { userId, type, startDate, endDate, notes } = req.body;
    if (!userId || !type || !startDate || !endDate) {
      return res.status(400).json({ message: "Data tidak lengkap" });
    }

    try {
      const username = (req.user as any).username;
      const docUrl = req.file ? await processSingleUpload(req.file, "document", username) : null;
      await db.insert(warningLetters).values({
        userId: Number(userId),
        type,
        startDate,
        endDate,
        documentUrl: docUrl,
        notes: notes || null,
        status: "pending", // Initially pending for Super Admin approval
      });
      res.status(201).json({ message: "Surat Peringatan berhasil dibuat (Menunggu Persetujuan Super Admin)" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.patch("/api/admin/warning-letters/:id", isAdmin, upload.single("document"), async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    const { type, startDate, endDate, notes, status } = req.body;
    
    try {
      const updates: any = {};
      if (type) updates.type = type;
      if (startDate) updates.startDate = startDate;
      if (endDate) updates.endDate = endDate;
      if (notes !== undefined) updates.notes = notes;
      
      // Only super admin can approve/reject
      if (status) {
        if ((req.user as any).role !== 'superadmin' && status !== 'pending') {
          return res.status(403).json({ message: "Hanya Super Admin yang dapat mengubah status persetujuan" });
        }
        updates.status = status;
      }

      if (req.file) {
        const username = (req.user as any).username;
        updates.documentUrl = await processSingleUpload(req.file, "document", username);
      }

      await db.update(warningLetters).set(updates).where(eq(warningLetters.id, targetId));
      res.json({ message: "Data Surat Peringatan berhasil diperbarui" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/admin/warning-letters/:id", isAdmin, async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    try {
      await db.delete(warningLetters).where(eq(warningLetters.id, targetId));
      res.json({ message: "Surat Peringatan berhasil dihapus" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 8. Resignations
  app.get("/api/admin/resignations", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db
        .select({
          id: resignations.id,
          userId: resignations.userId,
          resignDate: resignations.resignDate,
          reason: resignations.reason,
          status: resignations.status,
          documentUrl: resignations.documentUrl,
          createdAt: resignations.createdAt,
          user: {
            fullName: users.fullName,
            nik: users.nik,
            branch: users.branch,
            position: users.position,
          },
        })
        .from(resignations)
        .leftJoin(users, eq(resignations.userId, users.id))
        .orderBy(desc(resignations.createdAt));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/admin/resignations", isAdmin, upload.single("document"), async (req: Request, res: Response) => {
    const { userId, resignDate, reason } = req.body;
    if (!userId || !resignDate || !reason) {
      return res.status(400).json({ message: "Data tidak lengkap" });
    }

    try {
      const username = (req.user as any).username;
      const userRole = (req.user as any).role;
      const docUrl = (req.file && userRole === 'superadmin') ? await processSingleUpload(req.file, "document", username) : null;
      
      const newResignation = {
        userId: Number(userId),
        resignDate,
        reason,
        documentUrl: docUrl,
        status: docUrl ? "approved" : "pending",
      };
      
      await db.insert(resignations).values(newResignation);

      // Otomatis ubah status keaktifan tenaga kerja menjadi Resign
      await db.update(users).set({ employmentStatus: "Resign" }).where(eq(users.id, Number(userId)));

      res.status(201).json({ message: docUrl ? "Data Resign disetujui" : "Pengajuan Resign berhasil dicatat (Menunggu Persetujuan Super Admin)" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.patch("/api/admin/resignations/:id", isAdmin, upload.single("document"), async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    const { resignDate, reason, status } = req.body;
    
    try {
      const [existing] = await db.select().from(resignations).where(eq(resignations.id, targetId)).limit(1);
      if (!existing) return res.status(404).json({ message: "Data tidak ditemukan" });

      const updates: any = {};
      if (resignDate) updates.resignDate = resignDate;
      if (reason) updates.reason = reason;
      
      // Only super admin can approve/reject
      if (status) {
        if ((req.user as any).role !== 'superadmin' && status !== 'pending') {
          return res.status(403).json({ message: "Hanya Super Admin yang dapat menyetujui pengajuan" });
        }
        updates.status = status;
      }

      if (req.file) {
        if ((req.user as any).role !== 'superadmin') {
           return res.status(403).json({ message: "Hanya Super Admin yang dapat mengunggah dokumen" });
        }
        const username = (req.user as any).username;
        updates.documentUrl = await processSingleUpload(req.file, "document", username);
        updates.status = "approved"; // Automatically approve if document is uploaded
      }

      await db.update(resignations).set(updates).where(eq(resignations.id, targetId));
      
      // Ubah status keaktifan tenaga kerja menjadi Resign
      await db.update(users).set({ employmentStatus: "Resign" }).where(eq(users.id, existing.userId));

      res.json({ message: "Data Resign berhasil diperbarui" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/admin/resignations/:id", isAdmin, async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    try {
      const [existing] = await db.select().from(resignations).where(eq(resignations.id, targetId)).limit(1);
      if (!existing) return res.status(404).json({ message: "Data tidak ditemukan" });

      await db.delete(resignations).where(eq(resignations.id, targetId));
      
      // Jika tidak ada data resignasi lain untuk user ini, pulihkan status keaktifan ke Kontrak
      const remaining = await db.select().from(resignations).where(eq(resignations.userId, existing.userId));
      if (remaining.length === 0) {
        await db.update(users).set({ employmentStatus: "Kontrak" }).where(eq(users.id, existing.userId));
      }

      res.json({ message: "Data Resign berhasil dihapus. Status keaktifan tenaga kerja dipulihkan." });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 9. Leave requests validation
  app.get("/api/admin/leave-requests", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db.select().from(leaveRequests).orderBy(desc(leaveRequests.createdAt));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // GET /api/admin/leave-quota — list all employees with leave quota & usage
  app.get("/api/admin/leave-quota", isAdmin, async (req: Request, res: Response) => {
    try {
      const allUsers = await db.select().from(users).where(eq(users.role, "employee"));
      const allLeaves = await db.select().from(leaveRequests);
      
      const year = new Date().getFullYear();
      
      const result = allUsers.map(u => {
        const userLeaves = allLeaves.filter(lr => 
          lr.userId === u.id && 
          lr.status === 'approved' &&
          new Date(lr.createdAt!).getFullYear() === year
        );
        
        let usedDays = 0;
        userLeaves.forEach(lr => {
          if (lr.selectedDates) {
            usedDays += lr.selectedDates.split(',').length;
          } else {
            const start = new Date(lr.startDate);
            const end = new Date(lr.endDate);
            usedDays += Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
          }
        });
        
        const quota = (u as any).leaveQuota ?? 12;
        const remaining = Math.max(0, quota - usedDays);
        
        return {
          ...u,
          leaveQuota: quota,
          usedDays,
          remainingDays: remaining,
        };
      });
      
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // PATCH /api/admin/leave-quota/:userId — set custom leave quota for a user
  app.patch("/api/admin/leave-quota/:userId", isAdmin, async (req: Request, res: Response) => {
    const targetUserId = Number(req.params.userId);
    const { leaveQuota } = req.body;
    
    if (typeof leaveQuota !== 'number' || leaveQuota < 0 || leaveQuota > 365) {
      return res.status(400).json({ message: "Nilai jatah cuti tidak valid (0-365)" });
    }
    
    try {
      await db.update(users).set({ leaveQuota } as any).where(eq(users.id, targetUserId));
      res.json({ success: true, message: "Jatah cuti berhasil diperbarui" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });



  const updateLeaveStatus = async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    const { status } = req.body; // "approved", "rejected", "cancelled"

    try {
      // Get the leave request first
      const [leaveReq] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, targetId)).limit(1);
      if (!leaveReq) {
        return res.status(404).json({ message: "Pengajuan cuti tidak ditemukan" });
      }

      await db
        .update(leaveRequests)
        .set({ status })
        .where(eq(leaveRequests.id, targetId));

      // If approved, insert attendance logs for those dates as status = "cuti"
      if (status === "approved") {
        const datesToMark: string[] = [];
        if (leaveReq.selectedDates) {
          // If comma-separated dates are present
          datesToMark.push(...leaveReq.selectedDates.split(",").map(d => d.trim()));
        } else {
          // Add all dates from startDate to endDate
          const start = new Date(leaveReq.startDate);
          const end = new Date(leaveReq.endDate);
          for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
            datesToMark.push(d.toISOString().split("T")[0]);
          }
        }

        for (const dateStr of datesToMark) {
          const [exists] = await db
            .select()
            .from(attendance)
            .where(and(eq(attendance.userId, leaveReq.userId), sql`DATE(${attendance.date}) = ${dateStr}`))
            .limit(1);

          if (!exists) {
            await db.insert(attendance).values({
              userId: leaveReq.userId,
              date: dateStr,
              status: "cuti",
              notes: `Cuti Disetujui: ${leaveReq.reason}`,
              sessionNumber: 1,
            });
          } else {
            await db
              .update(attendance)
              .set({ status: "cuti", notes: `Cuti Disetujui: ${leaveReq.reason}` })
              .where(and(eq(attendance.userId, leaveReq.userId), sql`DATE(${attendance.date}) = ${dateStr}`));
          }
        }
      }

      res.json({ message: "Status cuti berhasil diperbarui" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  };

  app.patch("/api/admin/leave-requests/:id", isAdmin, updateLeaveStatus);
  app.put("/api/admin/leave-requests/:id", isAdmin, updateLeaveStatus);

  app.delete("/api/admin/leave-requests/:id", isAdmin, async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    try {
      await db.delete(leaveRequests).where(eq(leaveRequests.id, targetId));
      res.json({ message: "Pengajuan cuti berhasil dihapus" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // 10. General Attendance logs retrieval (for rekap filters)
  app.get("/api/admin/attendance", isAdmin, async (req: Request, res: Response) => {
    const { startDate, endDate } = req.query;

    try {
      let query = db.select().from(attendance);
      
      const filters = [];
      if (startDate) {
        filters.push(sql`DATE(${attendance.date}) >= ${startDate}`);
      }
      if (endDate) {
        filters.push(sql`DATE(${attendance.date}) <= ${endDate}`);
      }

      if (filters.length > 0) {
        query = query.where(and(...filters)) as any;
      }

      const list = await query.orderBy(desc(attendance.date), desc(attendance.sessionNumber));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // General Attendance listing endpoint (used widely in frontend)
  app.get("/api/attendance", isAuthenticated, async (req: Request, res: Response) => {
    const { userId: qUserId, month: monthStr, startDate, endDate } = req.query;
    
    // Check role
    const isUserAdmin = (req.user as any).role === "admin" || (req.user as any).role === "superadmin" || (req.user as any).isAdmin === true;
    
    const parsedUserId = qUserId ? Number(Array.isArray(qUserId) ? qUserId[0] : qUserId) : undefined;
    const targetUserId = isUserAdmin ? parsedUserId : (req.user as any).id;

    try {
      let query = db.select().from(attendance);
      const filters = [];

      if (targetUserId) {
        filters.push(eq(attendance.userId, targetUserId));
      }

      if (startDate) {
        filters.push(sql`DATE(${attendance.date}) >= ${startDate}`);
      }
      if (endDate) {
        filters.push(sql`DATE(${attendance.date}) <= ${endDate}`);
      } else if (monthStr) {
        const prefix = String(monthStr);
        filters.push(sql`DATE_FORMAT(${attendance.date}, '%Y-%m') = ${prefix}`);
      }

      if (filters.length > 0) {
        query = query.where(and(...filters)) as any;
      }

      const list = await query.orderBy(desc(attendance.date), desc(attendance.sessionNumber));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // POST: Add manual attendance record (admin override)
  app.post("/api/admin/attendance/manual", isAdmin, async (req: Request, res: Response) => {
    try {
      const { userId, date, status, notes, shift, checkIn, checkOut, breakStart, breakEnd } = req.body;
      if (!userId || !date || !status) {
        return res.status(400).json({ message: "Data tidak lengkap" });
      }

      const parsedUserId = Number(userId);

      // Check if record exists for this user and date
      const [existing] = await db
        .select()
        .from(attendance)
        .where(and(eq(attendance.userId, parsedUserId), sql`DATE(${attendance.date}) = ${date}`))
        .limit(1);

      const toDate = (dateStr: string, timeStr: string | undefined): Date | null => {
        if (!timeStr || timeStr.trim() === '') return null;
        return new Date(`${dateStr}T${timeStr}:00+07:00`);
      };

      let record;
      if (existing) {
        const updatePayload: any = {
          status,
          notes: notes || null,
          shift: shift || existing.shift,
        };
        if (checkIn) updatePayload.checkIn = new Date(`${date}T${checkIn}:00+07:00`);
        if (checkOut) updatePayload.checkOut = toDate(date, checkOut);
        if (breakStart) updatePayload.breakStart = toDate(date, breakStart);
        if (breakEnd) updatePayload.breakEnd = toDate(date, breakEnd);

        await db.update(attendance).set(updatePayload).where(eq(attendance.id, existing.id));
        [record] = await db.select().from(attendance).where(eq(attendance.id, existing.id)).limit(1);
      } else {
        const [user] = await db.select().from(users).where(eq(users.id, parsedUserId)).limit(1);
        const insertPayload: any = {
          userId: parsedUserId,
          date: date,
          status,
          notes: notes || "",
          shift: shift || user?.shift || '-',
          sessionNumber: 1,
        };
        if (checkIn) insertPayload.checkIn = new Date(`${date}T${checkIn}:00+07:00`);
        if (checkOut) insertPayload.checkOut = toDate(date, checkOut);
        if (breakStart) insertPayload.breakStart = toDate(date, breakStart);
        if (breakEnd) insertPayload.breakEnd = toDate(date, breakEnd);

        const [result] = await db.insert(attendance).values(insertPayload);
        const insertId = result.insertId;
        [record] = await db.select().from(attendance).where(eq(attendance.id, insertId)).limit(1);
      }

      res.json(record);
    } catch (err: any) {
      console.error("Manual Attendance Error:", err);
      res.status(500).json({ message: "Gagal memproses data absensi" });
    }
  });

  // POST: Bulk import/update attendance from fingerprint text/file
  app.post("/api/admin/attendance/bulk-import", isAdmin, async (req: Request, res: Response) => {
    try {
      const { items, mode = "insert_only" } = req.body || {};
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ message: "Tidak ada data absensi untuk diimport" });
      }

      const toWibDate = (dateStr: string, timeStr: string | null | undefined, addOneDay = false): Date | null => {
        if (!timeStr || timeStr.trim() === "") return null;
        const d = new Date(`${dateStr}T${timeStr.trim()}:00+07:00`);
        if (isNaN(d.getTime())) return null;
        if (addOneDay) d.setDate(d.getDate() + 1);
        return d;
      };

      let inserted = 0;
      let updated = 0;
      let skipped = 0;
      const operations: any[] = [];

      // Cache user shifts
      const allUsers = await db.select({ id: users.id, shift: users.shift }).from(users);
      const userShiftMap = new Map<number, string>();
      allUsers.forEach(u => userShiftMap.set(u.id, u.shift || "-"));

      for (const item of items) {
        const userId = Number(item.userId);
        const date = String(item.date || "").trim();
        const status = String(item.status || "").trim();
        if (!userId || !date || !status) {
          skipped++;
          continue;
        }
        const dayOfWeek = new Date(`${date}T12:00:00+07:00`).getDay();
        if (dayOfWeek === 0 || dayOfWeek === 6) {
          skipped++;
          continue;
        }

        const checkInStr = item.checkIn ? String(item.checkIn).trim() : null;
        const checkOutStr = item.checkOut ? String(item.checkOut).trim() : null;
        const isCrossMidnight = !!(checkInStr && checkOutStr && checkOutStr < checkInStr);

        const checkInDate = toWibDate(date, checkInStr, false);
        const checkOutDate = toWibDate(date, checkOutStr, isCrossMidnight);
        const notes = item.notes ? String(item.notes).trim() : null;

        const [existing] = await db
          .select()
          .from(attendance)
          .where(and(eq(attendance.userId, userId), sql`DATE(${attendance.date}) = ${date}`))
          .limit(1);

        if (existing) {
          const prevSnapshot = {
            status: existing.status,
            checkIn: existing.checkIn ? new Date(existing.checkIn).toISOString() : null,
            checkOut: existing.checkOut ? new Date(existing.checkOut).toISOString() : null,
            notes: existing.notes ?? null,
          };

          if (mode === "insert_only") {
            // Hanya tambahkan absensi pada tanggal yang BELUM ada datanya sama sekali.
            // Tanggal yang sudah punya absensi (baik tgl sebelumnya maupun tgl sesudahnya) TIDAK ditimpa.
            const hasExistingAttendance =
              Boolean(existing.checkIn) ||
              Boolean(existing.checkOut) ||
              ["present", "late", "sick", "permission", "cuti", "off"].includes(existing.status || "");
            if (hasExistingAttendance) {
              skipped++;
              continue;
            }
            const patch: any = { status };
            if (checkInDate) patch.checkIn = checkInDate;
            if (checkOutDate) patch.checkOut = checkOutDate;
            if (notes) patch.notes = notes;
            await db.update(attendance).set(patch).where(eq(attendance.id, existing.id));
            operations.push({ action: "restore", id: existing.id, prev: prevSnapshot });
            updated++;
          } else if (mode === "fill_missing") {
            const hasStatus = ["sick", "permission", "cuti", "off"].includes(existing.status || "");
            const hasFullClock = !!(existing.checkIn && existing.checkOut);
            if (hasStatus || hasFullClock) {
              skipped++;
              continue;
            }
            const patch: any = {};
            if (existing.checkIn && !existing.checkOut && checkOutDate) {
              patch.checkOut = checkOutDate;
              if (notes && !existing.notes) patch.notes = notes;
            } else if (!existing.checkIn && !hasStatus) {
              patch.status = status;
              if (checkInDate) patch.checkIn = checkInDate;
              if (checkOutDate) patch.checkOut = checkOutDate;
              if (notes) patch.notes = notes;
            }
            if (Object.keys(patch).length > 0) {
              await db.update(attendance).set(patch).where(eq(attendance.id, existing.id));
              operations.push({ action: "restore", id: existing.id, prev: prevSnapshot });
              updated++;
            } else {
              skipped++;
            }
          } else {
            // overwrite_all
            const patch: any = { status };
            if (notes !== null) patch.notes = notes;
            if (checkInDate) patch.checkIn = checkInDate;
            if (checkOutDate) patch.checkOut = checkOutDate;
            await db.update(attendance).set(patch).where(eq(attendance.id, existing.id));
            operations.push({ action: "restore", id: existing.id, prev: prevSnapshot });
            updated++;
          }
        } else {
          const insertPayload: any = {
            userId,
            date,
            status,
            notes: notes || "",
            shift: userShiftMap.get(userId) || "-",
            sessionNumber: 1,
          };
          if (checkInDate) insertPayload.checkIn = checkInDate;
          if (checkOutDate) insertPayload.checkOut = checkOutDate;
          const [resInsert] = await db.insert(attendance).values(insertPayload);
          if (resInsert?.insertId) {
            operations.push({ action: "delete", id: resInsert.insertId });
          }
          inserted++;
        }
      }

      if (operations.length > 0) {
        const snapshotVal = JSON.stringify({
          timestamp: new Date().toISOString(),
          mode,
          inserted,
          updated,
          operations,
        });
        const [existingCfg] = await db.select().from(systemConfigs).where(eq(systemConfigs.key, "lastBulkImportUndo")).limit(1);
        if (existingCfg) {
          await db.update(systemConfigs).set({ value: snapshotVal }).where(eq(systemConfigs.key, "lastBulkImportUndo"));
        } else {
          await db.insert(systemConfigs).values({ key: "lastBulkImportUndo", value: snapshotVal });
        }
      }

      res.json({ inserted, updated, skipped, total: items.length, canUndo: operations.length > 0 });
    } catch (err: any) {
      console.error("Bulk Import Attendance Error:", err);
      res.status(500).json({ message: err.message || "Gagal mengimport data absensi massal" });
    }
  });

  // GET: Check if there is an undoable bulk import
  app.get("/api/admin/attendance/bulk-import/undo-status", isAdmin, async (_req: Request, res: Response) => {
    try {
      const [cfg] = await db.select().from(systemConfigs).where(eq(systemConfigs.key, "lastBulkImportUndo")).limit(1);
      if (!cfg?.value) return res.json({ canUndo: false });
      const parsed = JSON.parse(cfg.value);
      if (!parsed?.operations?.length) return res.json({ canUndo: false });
      res.json({
        canUndo: true,
        timestamp: parsed.timestamp,
        inserted: parsed.inserted || 0,
        updated: parsed.updated || 0,
        mode: parsed.mode || "fill_missing",
      });
    } catch (_) {
      res.json({ canUndo: false });
    }
  });

  // POST: Undo last bulk attendance import
  app.post("/api/admin/attendance/bulk-import/undo", isAdmin, async (_req: Request, res: Response) => {
    try {
      const [cfg] = await db.select().from(systemConfigs).where(eq(systemConfigs.key, "lastBulkImportUndo")).limit(1);
      if (!cfg?.value) {
        return res.status(400).json({ message: "Tidak ada riwayat import terakhir untuk di-undo" });
      }
      const parsed = JSON.parse(cfg.value);
      const ops: any[] = Array.isArray(parsed?.operations) ? parsed.operations : [];
      if (ops.length === 0) {
        return res.status(400).json({ message: "Tidak ada perubahan yang bisa di-undo" });
      }

      let restoredCount = 0;
      let deletedCount = 0;

      for (let i = ops.length - 1; i >= 0; i--) {
        const op = ops[i];
        if (op.action === "delete" && op.id) {
          await db.delete(attendance).where(eq(attendance.id, Number(op.id)));
          deletedCount++;
        } else if (op.action === "restore" && op.id && op.prev) {
          await db.update(attendance).set({
            status: op.prev.status,
            checkIn: op.prev.checkIn ? new Date(op.prev.checkIn) : null,
            checkOut: op.prev.checkOut ? new Date(op.prev.checkOut) : null,
            notes: op.prev.notes ?? null,
          }).where(eq(attendance.id, Number(op.id)));
          restoredCount++;
        }
      }

      await db.update(systemConfigs).set({ value: "" }).where(eq(systemConfigs.key, "lastBulkImportUndo"));
      res.json({ restoredCount, deletedCount });
    } catch (err: any) {
      console.error("Undo Bulk Import Error:", err);
      res.status(500).json({ message: err.message || "Gagal melakukan undo import" });
    }
  });

  // PUT: Edit existing attendance record (admin override)
  app.put('/api/admin/attendance/:id', isAdmin, async (req: Request, res: Response) => {
    const id = parseInt(req.params.id);
    const { status, notes, checkIn, checkOut, breakStart, breakEnd, date } = req.body;

    const toDate = (dateStr: string | undefined, timeStr: string | undefined): Date | null => {
      if (!timeStr || timeStr.trim() === '') return null;
      return new Date(`${dateStr}T${timeStr}:00+07:00`);
    };

    try {
      const updatePayload: any = {};
      if (status) updatePayload.status = status;
      updatePayload.notes = notes || null;
      if (checkIn) updatePayload.checkIn = new Date(`${date}T${checkIn}:00+07:00`);
      if (checkOut !== undefined) updatePayload.checkOut = toDate(date, checkOut);
      if (breakStart !== undefined) updatePayload.breakStart = toDate(date, breakStart);
      if (breakEnd !== undefined) updatePayload.breakEnd = toDate(date, breakEnd);

      await db.update(attendance).set(updatePayload).where(eq(attendance.id, id));
      
      const [updated] = await db.select().from(attendance).where(eq(attendance.id, id)).limit(1);
      res.json(updated);
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  // DELETE: Remove an attendance record
  app.delete('/api/admin/attendance/:id', isAdmin, async (req: Request, res: Response) => {
    const id = parseInt(req.params.id);
    try {
      await db.delete(overtimes).where(eq(overtimes.attendanceId, id));
      await db.delete(attendance).where(eq(attendance.id, id));
      res.json({ message: "Data absensi berhasil dihapus", id });
    } catch (e: any) {
      res.status(500).json({ message: e.message || "Gagal menghapus data absensi" });
    }
  });

  // --- Push Notifications ---
  app.get("/api/push/public-key", (req: Request, res: Response) => {
    if (!vapidPublicKey) {
      return res.status(500).json({ message: "VAPID key is not configured" });
    }
    res.json({ publicKey: vapidPublicKey });
  });

  app.post("/api/push/subscribe", async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);

    try {
      const subscription = req.body;
      if (!subscription || !subscription.endpoint || !subscription.keys) {
        return res.status(400).json({ message: "Invalid subscription data" });
      }

      // Check if subscription already exists for this user and endpoint
      const [existing] = await db
        .select()
        .from(pushSubscriptions)
        .where(and(eq(pushSubscriptions.userId, req.user!.id), eq(pushSubscriptions.endpoint, subscription.endpoint)))
        .limit(1);

      if (!existing) {
        await db.insert(pushSubscriptions).values({
          userId: req.user!.id,
          endpoint: subscription.endpoint,
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
        });
      }

      res.status(201).json({ message: "Subscription saved." });
    } catch (e) {
      console.error("Push Subscribe Error:", e);
      res.status(500).json({ message: "Server error" });
    }
  });

  // 11. Complaints listing for admin
  app.get("/api/admin/fix-complaints-time", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db.select().from(complaints);
      let fixed = 0;
      for (const comp of list) {
        if (comp.createdAt) {
          // If the time is 8 hours ahead, subtract 8 hours.
          // Wait, if real time is 0:53, and DB has 08:53, it's exactly 8 hours ahead.
          // But I'll just subtract 8 hours from any complaint created BEFORE July 14 2026 12:00
          // to be safe.
          const date = new Date(comp.createdAt);
          if (date.getTime() > Date.now()) { // If it's in the future (like 8 hours ahead)
             const newDate = new Date(date.getTime() - 8 * 60 * 60 * 1000);
             await db.update(complaints).set({ createdAt: newDate }).where(eq(complaints.id, comp.id));
             fixed++;
          }
        }
      }
      res.json({ fixed });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/admin/complaints", isAdmin, async (req: Request, res: Response) => {
    try {
      const list = await db.select().from(complaints).orderBy(desc(complaints.createdAt));
      
      const response = [];
      for (const comp of list) {
        const photos = await db.select().from(complaintPhotos).where(eq(complaintPhotos.complaintId, comp.id));
        // Also fetch user info
        const [userInfo] = await db.select({ fullName: users.fullName, nik: users.nik }).from(users).where(eq(users.id, comp.userId)).limit(1);
        response.push({ ...comp, photos, userFullName: userInfo?.fullName || null });
      }
      res.json(response);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.put("/api/admin/complaints/:id", isAdmin, async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    const { status } = req.body; // "pending", "reviewed", "resolved"
    try {
      await db.update(complaints).set({ status }).where(eq(complaints.id, targetId));
      res.json({ message: "Status komplain diperbarui" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // PATCH alias for client compatibility
  app.patch("/api/admin/complaints/:id/status", isAdmin, async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    const { status, adminFeedback, feedbackDocumentUrl } = req.body; 
    try {
      if (!["pending", "reviewed", "resolved"].includes(status)) {
        return res.status(400).json({ message: "Status tidak valid" });
      }
      
      const updateData: any = { status };
      if (status === "resolved") {
        updateData.resolvedAt = new Date();
        if (adminFeedback !== undefined) updateData.adminFeedback = adminFeedback;
        if (feedbackDocumentUrl !== undefined) updateData.feedbackDocumentUrl = feedbackDocumentUrl;
      }

      await db.update(complaints).set(updateData).where(eq(complaints.id, targetId));
      res.json({ message: "Status komplain diperbarui" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/admin/complaints/:id", isAdmin, async (req: Request, res: Response) => {
    const targetId = Number(req.params.id);
    try {
      // Delete associated photos first
      await db.delete(complaintPhotos).where(eq(complaintPhotos.complaintId, targetId));
      // Delete the complaint
      await db.delete(complaints).where(eq(complaints.id, targetId));
      res.json({ message: "Pengaduan berhasil dihapus" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Multer configuration for SQL files
  const sqlUpload = multer({
    dest: "uploads/",
    fileFilter: (req, file, cb) => {
      if (path.extname(file.originalname).toLowerCase() === ".sql") {
        cb(null, true);
      } else {
        cb(new Error("Hanya file SQL yang diperbolehkan") as any, false);
      }
    }
  });

  // Database Backup Listing
  app.get("/api/admin/backups", isAuthenticated, isSuperAdmin, (req: Request, res: Response) => {
    const backupDir = path.resolve(process.cwd(), "backups");
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    try {
      const files = fs.readdirSync(backupDir);
      const backupList = files
        .filter(f => f.endsWith(".sql"))
        .map(f => {
          const stats = fs.statSync(path.join(backupDir, f));
          return {
            fileName: f,
            sizeBytes: stats.size,
            createdAt: stats.mtime,
          };
        })
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

      res.json(backupList);
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  // Database Manual Backup Creation
  app.post("/api/admin/backup", isAuthenticated, isSuperAdmin, async (req: Request, res: Response) => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      return res.status(500).json({ success: false, message: "DATABASE_URL tidak dikonfigurasi" });
    }

    const backupDir = path.resolve(process.cwd(), "backups");
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    try {
      const regex = /mysql:\/\/([^:]+):([^@]+)@([^/:]+)(?::(\d+))?\/(.+)/;
      const matches = dbUrl.match(regex);
      if (!matches) {
        return res.status(500).json({ success: false, message: "Format DATABASE_URL tidak dikenal" });
      }

      const [_, user, password, host, portStr, database] = matches;
      const port = portStr || "3306";
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const fileName = `backup-${database}-${timestamp}.sql`;
      const outputFile = path.join(backupDir, fileName);

      const cmd = `mysqldump -h ${host} -P ${port} -u ${user} -p"${password}" ${database} > "${outputFile}"`;

      exec(cmd, (error) => {
        if (error) {
          console.error(`[Manual Backup] Failed: ${error.message}`);
          return res.status(500).json({ success: false, message: `Gagal membuat backup: ${error.message}` });
        } else {
          console.log(`[Manual Backup] Success: ${fileName}`);
          return res.json({ success: true, message: "Backup database berhasil dibuat", fileName });
        }
      });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e.message });
    }
  });

  // Download SQL Backup File
  app.get("/api/admin/backups/download/:fileName", isAuthenticated, isSuperAdmin, (req: Request, res: Response) => {
    const backupDir = path.resolve(process.cwd(), "backups");
    const filePath = path.join(backupDir, req.params.fileName);

    if (!filePath.startsWith(backupDir)) {
      return res.status(403).json({ message: "Akses ditolak" });
    }

    if (fs.existsSync(filePath)) {
      res.download(filePath);
    } else {
      res.status(404).json({ message: "File backup tidak ditemukan" });
    }
  });

  // Import SQL Database file
  app.post("/api/admin/backups/import", isAuthenticated, isSuperAdmin, sqlUpload.single("file"), async (req: Request, res: Response) => {
    if (!req.file) {
      return res.status(400).json({ message: "File SQL wajib diunggah" });
    }

    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      return res.status(500).json({ message: "DATABASE_URL tidak dikonfigurasi" });
    }

    const filePath = req.file.path;

    try {
      const regex = /mysql:\/\/([^:]+):([^@]+)@([^/:]+)(?::(\d+))?\/(.+)/;
      const matches = dbUrl.match(regex);
      if (!matches) {
        return res.status(500).json({ message: "Format DATABASE_URL tidak dikenal" });
      }

      const [_, user, password, host, portStr, database] = matches;
      const port = portStr || "3306";

      const cmd = `mysql -h ${host} -P ${port} -u ${user} -p"${password}" ${database} < "${filePath}"`;

      exec(cmd, (error) => {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }

        if (error) {
          console.error(`[Restore Database] Failed: ${error.message}`);
          return res.status(500).json({ message: `Gagal memulihkan database: ${error.message}` });
        } else {
          console.log(`[Restore Database] Success restoration`);
          return res.json({ success: true, message: "Database berhasil di-import/dipulihkan!" });
        }
      });
    } catch (e: any) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      res.status(500).json({ message: e.message });
    }
  });

  // Scheduled Shift-Based Session Reset (minimal 1 jam sebelum mulai shift)
  // misal: Shift 1 (07:00 - 17:00) -> reset pukul 06:00 WIB
  //        Shift 2 (12:00 - 23:00) -> reset pukul 11:00 WIB
  const lastResetByShift = new Map<number, string>();
  let lastDefaultResetDate = "";

  setInterval(async () => {
    try {
      const now = new Date();
      // WIB is UTC+7
      const nowWib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
      const wibHours = nowWib.getUTCHours();
      const wibMinutes = nowWib.getUTCMinutes();
      const todayStr = `${nowWib.getFullYear()}-${String(nowWib.getMonth() + 1).padStart(2, "0")}-${String(nowWib.getDate()).padStart(2, "0")}`;

      const yesterdayWib = new Date(nowWib);
      yesterdayWib.setDate(yesterdayWib.getDate() - 1);
      const yesterdayStr = `${yesterdayWib.getFullYear()}-${String(yesterdayWib.getMonth() + 1).padStart(2, "0")}-${String(yesterdayWib.getDate()).padStart(2, "0")}`;

      const allShifts = await db.select().from(shifts);
      const shiftMap = new Map(allShifts.map(s => [s.id, s]));

      // 1. Reset per-shift: dijalankan tepat 1 jam sebelum masing-masing shift dimulai
      for (const s of allShifts) {
        const { hour: resetH, minute: resetM, timeStr: resetTimeStr } = getShiftResetTime(s.checkInTime);

        if (wibHours === resetH && wibMinutes === resetM && lastResetByShift.get(s.id) !== todayStr) {
          lastResetByShift.set(s.id, todayStr);
          console.log(`[RESET SHIFT - ${s.name}] Executing reset at ${resetTimeStr} WIB (1 jam sebelum mulai ${s.checkInTime}) for ${todayStr}...`);

          // 1a. Cap sesi lembur ONGOING khusus untuk shift ini yang belum ditutup
          const ongoingOvertimes = await db.select({
            id: overtimes.id,
            finalDescription: overtimes.finalDescription,
          })
          .from(overtimes)
          .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
          .where(and(
            eq(overtimes.status, "ongoing"),
            or(
              eq(attendance.shiftId, s.id),
              eq(attendance.shift, s.name)
            )
          ));

          for (const ot of ongoingOvertimes) {
            await db.update(overtimes).set({
              endTime: now,
              status: "completed",
              isAutoCompleted: true,
              finalDescription: (ot.finalDescription || "") + ` (Auto-selesai: sesi lembur tidak ditutup sebelum reset shift ${s.name} ${resetTimeStr} WIB)`
            }).where(eq(overtimes.id, ot.id));
          }
          if (ongoingOvertimes.length > 0) {
            console.log(`[RESET SHIFT - ${s.name}] Capped ${ongoingOvertimes.length} ongoing overtime sessions.`);
          }

          // 1b. Tandai missed untuk SPL pending yang tidak pernah dimulai dari hari sebelumnya
          const missedPendingSpls = await db.select({
            id: overtimes.id,
          })
          .from(overtimes)
          .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
          .where(and(
            eq(overtimes.status, "pending"),
            eq(overtimes.employeeApproval, "approved"),
            sql`DATE(${attendance.date}) <= ${yesterdayStr}`,
            or(
              eq(attendance.shiftId, s.id),
              eq(attendance.shift, s.name)
            )
          ));

          for (const ot of missedPendingSpls) {
            await db.update(overtimes).set({
              status: "completed",
              isAutoCompleted: true,
              missedReason: "Karyawan tidak memulai sesi lembur sesuai penugasan SPL",
              finalDescription: `Lembur tidak dimulai oleh karyawan — ditandai otomatis saat reset shift ${s.name} (${resetTimeStr} WIB).`
            }).where(eq(overtimes.id, ot.id));
          }
          if (missedPendingSpls.length > 0) {
            console.log(`[RESET SHIFT - ${s.name}] Marked ${missedPendingSpls.length} unstarted (pending) SPLs as missed.`);
          }

          // 1c. Batalkan SPL yang tidak direspons karyawan dari hari sebelumnya
          const abandonedSpls = await db.select({ id: overtimes.id })
          .from(overtimes)
          .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
          .where(and(
            eq(overtimes.status, "pending"),
            eq(overtimes.employeeApproval, "pending"),
            sql`DATE(${attendance.date}) <= ${yesterdayStr}`,
            or(
              eq(attendance.shiftId, s.id),
              eq(attendance.shift, s.name)
            )
          ));

          for (const ot of abandonedSpls) {
            await db.update(overtimes).set({
              status: "cancelled",
              finalDescription: `SPL dibatalkan otomatis: karyawan tidak merespons penugasan lembur (reset shift ${s.name}).`
            }).where(eq(overtimes.id, ot.id));
          }
          if (abandonedSpls.length > 0) {
            console.log(`[RESET SHIFT - ${s.name}] Cancelled ${abandonedSpls.length} unresponded SPLs.`);
          }

          // 1d. Auto-checkout untuk karyawan yang lupa absen pulang pada shift ini
          try {
            const forgottenCheckouts = await db.select({
              id: attendance.id,
              userId: attendance.userId,
              date: attendance.date,
              shiftId: attendance.shiftId,
              notes: attendance.notes,
            })
            .from(attendance)
            .where(and(
              sql`DATE(${attendance.date}) = ${yesterdayStr}`,
              isNotNull(attendance.checkIn),
              isNull(attendance.checkOut),
              inArray(attendance.status, ["present", "late"]),
              or(
                eq(attendance.shiftId, s.id),
                eq(attendance.shift, s.name)
              )
            ));

            const yesterdayOvertimes = await db.select({
              id: overtimes.id,
              attendanceId: overtimes.attendanceId,
              status: overtimes.status,
              employeeApproval: overtimes.employeeApproval,
            })
            .from(overtimes)
            .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
            .where(sql`DATE(${attendance.date}) = ${yesterdayStr}`);

            const overtimesByAttendance = new Map<number, typeof yesterdayOvertimes>();
            for (const ot of yesterdayOvertimes) {
              if (!overtimesByAttendance.has(ot.attendanceId)) {
                overtimesByAttendance.set(ot.attendanceId, []);
              }
              overtimesByAttendance.get(ot.attendanceId)!.push(ot);
            }

            let autoCheckoutCount = 0;
            if (false) for (const rec of forgottenCheckouts) {
              const otList = overtimesByAttendance.get(rec.id) || [];
              const hasOngoingOT = otList.some(ot => ot.status === "ongoing");
              if (hasOngoingOT) continue;

              const hasApprovedOT = otList.some(ot => ot.employeeApproval === "approved");
              const [shiftHour, shiftMin] = (s.checkOutTime || "17:00").split(":").map(Number);
              const checkOutWib = new Date(`${yesterdayStr}T${String(shiftHour).padStart(2,"0")}:${String(shiftMin).padStart(2,"0")}:00+07:00`);

              const autoNote = hasApprovedOT
                ? "Lupa Absen Pulang (Lembur Disetujui)"
                : "Lupa Absen Pulang";
              const newNotes = rec.notes
                ? `${rec.notes}
(${autoNote})`
                : `(${autoNote})`;

              await db.update(attendance).set({
                checkOut: checkOutWib,
                notes: newNotes,
              }).where(eq(attendance.id, rec.id));

              autoCheckoutCount++;
            }
            if (autoCheckoutCount > 0) {
              console.log(`[RESET SHIFT - ${s.name}] Auto-checkout: ${autoCheckoutCount} karyawan diisi jam pulang otomatis.`);
            }
          } catch (autoErr) {
            console.error(`[RESET SHIFT - ${s.name} AUTO-CHECKOUT ERROR]`, autoErr);
          }

          console.log(`[RESET SHIFT - ${s.name}] Daily reset completed for ${todayStr}.`);
        }
      }

      // 2. Default sweep jam 06:00 WIB untuk absensi tanpa shift (legacy / orphan)
      if (wibHours === 6 && wibMinutes === 0 && lastDefaultResetDate !== todayStr) {
        lastDefaultResetDate = todayStr;
        console.log(`[DEFAULT 06:00 WIB RESET] Executing general reset for orphan records on ${todayStr}...`);

        const orphanOngoing = await db.select({
          id: overtimes.id,
          finalDescription: overtimes.finalDescription,
        })
        .from(overtimes)
        .innerJoin(attendance, eq(overtimes.attendanceId, attendance.id))
        .where(and(
          eq(overtimes.status, "ongoing"),
          isNull(attendance.shiftId)
        ));

        for (const ot of orphanOngoing) {
          await db.update(overtimes).set({
            endTime: now,
            status: "completed",
            isAutoCompleted: true,
            finalDescription: (ot.finalDescription || "") + " (Auto-selesai: sesi lembur tidak ditutup sebelum reset harian 06:00 WIB)"
          }).where(eq(overtimes.id, ot.id));
        }

        const orphanForgotten = await db.select({
          id: attendance.id,
          userId: attendance.userId,
          notes: attendance.notes,
        })
        .from(attendance)
        .where(and(
          sql`DATE(${attendance.date}) = ${yesterdayStr}`,
          isNotNull(attendance.checkIn),
          isNull(attendance.checkOut),
          inArray(attendance.status, ["present", "late"]),
          isNull(attendance.shiftId)
        ));

        if (false) for (const rec of orphanForgotten) {
          const checkOutWib = new Date(`${yesterdayStr}T17:00:00+07:00`);
          const newNotes = rec.notes ? `${rec.notes}\n(Lupa Absen Pulang)` : "(Lupa Absen Pulang)";
          await db.update(attendance).set({
            checkOut: checkOutWib,
            notes: newNotes,
          }).where(eq(attendance.id, rec.id));
        }
      }
    } catch (err) {
      console.error("[SHIFT RESET SCHEDULER ERROR]", err);
    }
  }, 60000);
}
