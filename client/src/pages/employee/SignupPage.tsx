import { useState } from "react";
import { useAuth } from "../../hooks/use-auth.js";
import { useToast } from "../../hooks/use-toast.js";
import { prepareUploadFile } from "../../lib/utils.js";
import {
  User, Briefcase, FileText, Camera, Upload,
  CheckCircle, ChevronLeft, ChevronRight, Check, Lock, ShieldCheck, RefreshCw
} from "lucide-react";

const steps = [
  { id: 1, label: "Data Pribadi", icon: User },
  { id: 2, label: "Pekerjaan",    icon: Briefcase },
  { id: 3, label: "Administrasi", icon: FileText },
  { id: 4, label: "Dokumen",      icon: Camera },
];

export default function SignupPage() {
  const { registerMutation, loginMutation } = useAuth();
  const { toast } = useToast();

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [registrationCode, setRegistrationCode] = useState("");
  const [codeVerified, setCodeVerified] = useState(false);
  const [captchaA, setCaptchaA] = useState(() => Math.floor(Math.random() * 8) + 2);
  const [captchaB, setCaptchaB] = useState(() => Math.floor(Math.random() * 8) + 1);
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [verifyingCode, setVerifyingCode] = useState(false);

  const refreshCaptcha = () => {
    setCaptchaA(Math.floor(Math.random() * 8) + 2);
    setCaptchaB(Math.floor(Math.random() * 8) + 1);
    setCaptchaAnswer("");
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registrationCode.trim()) {
      toast({ title: "Kode Wajib Diisi", description: "Masukkan Kode Pendaftaran dari HRD PT MIP.", variant: "destructive" });
      return;
    }
    if (Number(captchaAnswer.trim()) !== captchaA + captchaB) {
      toast({ title: "Verifikasi Captcha Gagal", description: "Jawaban penjumlahan salah, silakan coba lagi.", variant: "destructive" });
      refreshCaptcha();
      return;
    }
    setVerifyingCode(true);
    try {
      const res = await fetch("/api/verify-registration-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: registrationCode.trim().toUpperCase() }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        toast({ title: "Kode Pendaftaran Tidak Valid", description: data.message || "Kode Pendaftaran salah! Hubungi HRD PT MIP.", variant: "destructive" });
        refreshCaptcha();
        setVerifyingCode(false);
        return;
      }
      setCodeVerified(true);
      toast({ title: "Kode Terverifikasi", description: "Silakan lengkapi formulir pendaftaran tenaga kerja.", variant: "success" });
    } catch {
      if (registrationCode.trim().toUpperCase() === "DAFTARPTMIPKRW") {
        setCodeVerified(true);
      } else {
        toast({ title: "Kode Pendaftaran Tidak Valid", description: "Kode Pendaftaran salah! Hubungi HRD PT MIP.", variant: "destructive" });
        refreshCaptcha();
      }
    } finally {
      setVerifyingCode(false);
    }
  };

  // ── DATA PRIBADI ──
  const [fullName,    setFullName]    = useState("");
  const [nik,         setNik]         = useState("");
  const [kkNumber,    setKkNumber]    = useState("");
  const [email,       setEmail]       = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [birthPlace,  setBirthPlace]  = useState("");
  const [birthDate,   setBirthDate]   = useState("");
  const [gender,      setGender]      = useState("Laki-laki");
  const [religion,    setReligion]    = useState("Islam");
  const [address,     setAddress]     = useState("");

  // ── PEKERJAAN ──
  const [position,         setPosition]         = useState("");
  const [branch,           setBranch]           = useState("");
  const [joinDate,         setJoinDate]         = useState("");
  const [employmentStatus, setEmploymentStatus] = useState("Kontrak");

  // ── ADMINISTRASI ──
  const [npwp,        setNpwp]        = useState("");
  const [bpjs,        setBpjs]        = useState("");

  // ── FILE & PREVIEW ──
  const [ktpFile,   setKtpFile]   = useState<File | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [bpjsFile,  setBpjsFile]  = useState<File | null>(null);
  const [npwpFile,  setNpwpFile]  = useState<File | null>(null);
  const [kkFile,    setKkFile]    = useState<File | null>(null);

  const [ktpPrev,   setKtpPrev]   = useState<string | null>(null);
  const [photoPrev, setPhotoPrev] = useState<string | null>(null);
  const [bpjsPrev,  setBpjsPrev]  = useState<string | null>(null);
  const [npwpPrev,  setNpwpPrev]  = useState<string | null>(null);
  const [kkPrev,    setKkPrev]    = useState<string | null>(null);

  const [processingFiles, setProcessingFiles] = useState(0);

  const handleFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setFile: (f: File) => void,
    setPrev: (s: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const maxBytes = isPdf ? 15 * 1024 * 1024 : 30 * 1024 * 1024;
    if (file.size > maxBytes) {
      toast({
        title: "File Terlalu Besar",
        description: isPdf ? "Maksimal ukuran dokumen PDF adalah 15MB." : "Maksimal 30MB per foto.",
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }

    setProcessingFiles((c) => c + 1);
    try {
      const prepared = await prepareUploadFile(file, { maxWidth: 1280, maxHeight: 1280, quality: 0.78 });
      setFile(prepared);
      if (isPdf || prepared.type === "application/pdf") {
        setPrev(`pdf:${prepared.name}`);
      } else {
        setPrev(URL.createObjectURL(prepared));
      }
    } catch {
      toast({
        title: "Gagal Membaca File",
        description: "File tidak dapat diproses. Silakan pilih ulang foto/dokumen.",
        variant: "destructive",
      });
      e.target.value = "";
    } finally {
      setProcessingFiles((c) => Math.max(0, c - 1));
    }
  };

  const validateStep = () => {
    if (step === 1) {
      if (!fullName || !nik || !kkNumber || !phoneNumber || !birthPlace || !birthDate || !address) {
        toast({ title: "Peringatan", description: "Harap lengkapi semua data pribadi.", variant: "destructive" });
        return false;
      }
    }
    if (step === 2) {
      if (!position || !branch || !joinDate) {
        toast({ title: "Peringatan", description: "Harap lengkapi data pekerjaan.", variant: "destructive" });
        return false;
      }
    }
    if (step === 3) {
      // no mandatory fields left in step 3
    }
    if (step === 4) {
      if (!ktpFile || !photoFile || !kkFile) {
        toast({ title: "Dokumen Kurang", description: "Foto KTP, Foto Profil, dan Dokumen KK wajib diunggah.", variant: "destructive" });
        return false;
      }
    }
    return true;
  };

  const checkStepBasic = () => {
    if (step === 1 && (!fullName.trim() || !nik.trim())) {
      toast({ title: "Peringatan", description: "Nama Lengkap dan NIK wajib diisi untuk login akun.", variant: "destructive" });
      return false;
    }
    return true;
  };

  const handleNext = () => { if (checkStepBasic()) setStep(s => s + 1); };
  const handleBack = () => setStep(s => s - 1);

  const handleSubmit = () => {
    if (!fullName.trim() || !nik.trim()) {
      toast({ title: "Peringatan", description: "Nama Lengkap dan NIK wajib diisi untuk login akun.", variant: "destructive" });
      setStep(1);
      return;
    }

    const missingItems: string[] = [];
    if (!kkNumber.trim())    missingItems.push("Nomor KK");
    if (!birthPlace.trim())  missingItems.push("Tempat Lahir");
    if (!birthDate)          missingItems.push("Tanggal Lahir");
    if (!phoneNumber.trim()) missingItems.push("No. HP / WhatsApp");
    if (!address.trim())     missingItems.push("Alamat Lengkap");
    if (!position.trim())    missingItems.push("Jabatan / Posisi");
    if (!branch.trim())      missingItems.push("Cabang / Unit Kerja");
    if (!joinDate)           missingItems.push("Tanggal Bergabung");
    if (!ktpFile)            missingItems.push("Foto KTP");
    if (!photoFile)          missingItems.push("Foto Profil");
    if (!kkFile)             missingItems.push("Dokumen KK");

    if (missingItems.length > 0) {
      const ok = window.confirm(
        `Ada data yang belum diisi:\n• ${missingItems.join("\n• ")}\n\nYakin ingin melanjutkan pendaftaran?`
      );
      if (!ok) return;
    }

    if (false && !validateStep()) return;




    if (processingFiles > 0) {
      toast({ title: "Sedang Memproses Foto", description: "Tunggu sebentar hingga foto selesai dikompresi.", variant: "default" });
      return;
    }

    const cleanNik = nik.trim();
    const cleanFullName = fullName.trim();

    setLoading(true);

    const fd = new FormData();
    fd.append("username",         cleanNik);
    fd.append("password",         cleanNik); // no password for employee - use NIK as password
    fd.append("fullName",         cleanFullName);
    fd.append("nik",              cleanNik);
    fd.append("kkNumber",         kkNumber.trim());
    fd.append("email",            email.trim());
    fd.append("phoneNumber",      phoneNumber.trim());
    fd.append("birthPlace",       birthPlace.trim());
    fd.append("birthDate",        birthDate);
    fd.append("gender",           gender);
    fd.append("religion",         religion);
    fd.append("address",          address.trim());
    fd.append("position",         position.trim());
    fd.append("branch",           branch.trim());
    fd.append("joinDate",         joinDate);
    fd.append("employmentStatus", employmentStatus);
    fd.append("npwp",             npwp.trim());
    fd.append("bpjs",             bpjs.trim());
    fd.append("registrationCode", registrationCode.trim().toUpperCase());

    if (ktpFile)   fd.append("ktpPhoto",  ktpFile,   ktpFile.name);
    if (photoFile) fd.append("photo",     photoFile, photoFile.name);
    if (bpjsFile)  fd.append("bpjsPhoto", bpjsFile,  bpjsFile.name);
    if (npwpFile)  fd.append("npwpPhoto", npwpFile,  npwpFile.name);
    if (kkFile)    fd.append("kkPhoto",   kkFile,    kkFile.name);

    registerMutation.mutate(fd, {
      onError: (err: any) => {
        setLoading(false);
        toast({ title: "Pendaftaran Gagal", description: err.message || "Periksa kembali data Anda.", variant: "destructive" });
      },
      onSuccess: async () => {
        toast({ title: "Pendaftaran Berhasil!", description: "Data sedang diverifikasi oleh HRD.", variant: "success" });
        loginMutation.mutate({ username: cleanNik, password: cleanNik }, { onSettled: () => setLoading(false) });
      },
    });
  };

  const inputCls = "w-full text-sm p-3 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all";
  const labelCls = "block text-xs font-semibold text-slate-600 mb-1";
  const sectionCls = "space-y-4";

  const UploadBox = ({
    id, label, preview, required,
    onFile, isPdfAllowed = false
  }: { id: string; label: string; preview: string | null; required?: boolean; isPdfAllowed?: boolean; onFile: (e: React.ChangeEvent<HTMLInputElement>) => void }) => (
    <div className="space-y-1.5">
      <span className={labelCls}>{label}{required && <span className="text-red-500 ml-0.5">*</span>}</span>
      <label
        htmlFor={id}
        className="flex flex-col items-center justify-center w-full h-36 border-2 border-dashed border-slate-200 rounded-2xl cursor-pointer bg-slate-50 hover:bg-orange-50 hover:border-primary transition-all overflow-hidden group"
      >
        {preview ? (
          preview.startsWith('data:application/pdf') || preview.startsWith('pdf:') ? (
            <div className="flex flex-col items-center text-blue-500"><FileText className="w-8 h-8 mb-2" /> PDF Terpilih</div>
          ) : (
            <img src={preview} className="w-full h-full object-cover" alt={label} />
          )
        ) : (
          <div className="flex flex-col items-center gap-2 text-slate-400 group-hover:text-primary transition-colors">
            <Upload className="w-7 h-7" />
            <span className="text-[11px] font-medium">Klik untuk unggah</span>
            <span className="text-[10px] text-slate-300">Maks. 30MB</span>
          </div>
        )}
        <input id={id} type="file" accept={isPdfAllowed ? "image/*,application/pdf" : "image/*"} className="hidden" onChange={onFile} />
      </label>
    </div>
  );

  if (!codeVerified) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center py-8 px-4">
        <div className="max-w-md w-full bg-white rounded-[2rem] shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
          <div className="text-center mb-6">
            <div className="w-14 h-14 rounded-2xl bg-primary flex items-center justify-center text-white shadow-lg shadow-orange-500/25 mx-auto mb-4">
              <Lock className="w-7 h-7" />
            </div>
            <h1 className="font-heading font-black text-2xl text-slate-800">Kode Pendaftaran</h1>
            <p className="text-xs text-slate-500 mt-1">
              Masukkan Kode Pendaftaran resmi dari HRD / Admin PT MIP untuk membuka formulir pendaftaran tenaga kerja baru.
            </p>
          </div>

          <form onSubmit={handleVerifyCode} className="space-y-4">
            <div>
              <label className={labelCls}>Kode Pendaftaran Karyawan <span className="text-red-500">*</span></label>
              <input
                type="text"
                className={`${inputCls} font-mono font-bold tracking-widest uppercase text-center text-base`}
                value={registrationCode}
                onChange={e => setRegistrationCode(e.target.value.toUpperCase())}
                placeholder="Masukkan Kode Pendaftaran"
                autoFocus
              />
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" /> Verifikasi Anti-Bot (CAPTCHA)
                </span>
                <button
                  type="button"
                  onClick={refreshCaptcha}
                  className="text-xs text-slate-400 hover:text-primary flex items-center gap-1"
                  title="Ganti Soal"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Ganti
                </button>
              </div>
              <div className="flex items-center gap-3">
                <div className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 font-mono font-black text-slate-800 text-base select-none">
                  {captchaA} + {captchaB} = ?
                </div>
                <input
                  type="number"
                  className={`${inputCls} text-center font-bold`}
                  value={captchaAnswer}
                  onChange={e => setCaptchaAnswer(e.target.value)}
                  placeholder="Jawaban"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={verifyingCode}
              className="w-full flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-primary text-white font-bold text-sm shadow-lg shadow-orange-500/20 hover:bg-primary/90 transition-all disabled:opacity-60"
            >
              {verifyingCode ? "Memverifikasi..." : <><CheckCircle className="w-4 h-4" /> Buka Formulir Pendaftaran</>}
            </button>

            <div className="text-center pt-2">
              <a href="/login" className="text-xs text-slate-400 hover:text-primary font-medium">
                Sudah punya akun? <span className="text-primary font-bold">Masuk ke Aplikasi</span>
              </a>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-2xl mx-auto">

        {/* Header */}
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-primary flex items-center justify-center text-white shadow-lg shadow-orange-500/25 mx-auto mb-4">
            <FileText className="w-7 h-7" />
          </div>
          <h1 className="font-heading font-black text-2xl text-slate-800">Pendaftaran Tenaga Kerja</h1>
          <p className="text-sm text-slate-500 mt-1">Lengkapi data diri Anda untuk keperluan administrasi HR</p>
        </div>

        {/* Step Tracker */}
        <div className="relative flex justify-between items-start mb-8 px-4">
          <div className="absolute top-4 left-10 right-10 h-0.5 bg-slate-200 z-0">
            <div
              className="h-full bg-primary transition-all duration-500"
              style={{ width: `${((step - 1) / (steps.length - 1)) * 100}%` }}
            />
          </div>
          {steps.map(s => {
            const Icon = s.icon;
            const done = step > s.id;
            const active = step === s.id;
            return (
              <div key={s.id} className="flex flex-col items-center gap-2 z-10">
                <div className={`w-9 h-9 rounded-full flex items-center justify-center border-2 transition-all duration-300 ${
                  done   ? "bg-primary border-primary text-white shadow-md shadow-primary/30" :
                  active ? "bg-white border-primary text-primary shadow-md" :
                           "bg-white border-slate-200 text-slate-400"
                }`}>
                  {done ? <Check className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                </div>
                <span className={`text-[10px] font-bold uppercase tracking-wide ${active || done ? "text-primary" : "text-slate-400"}`}>
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Card */}
        <div className="bg-white rounded-[2rem] shadow-xl shadow-slate-200/60 border border-slate-100 overflow-hidden">
          <div className="p-6 sm:p-8 min-h-[420px]">

            {/* Step 1: Data Pribadi */}
            {step === 1 && (
              <div className={sectionCls}>
                <h2 className="font-heading font-bold text-lg text-slate-800 pb-2 border-b border-orange-50">Biodata Pribadi</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Nama Lengkap (Sesuai KTP) <span className="text-red-500">*</span></label>
                    <input className={inputCls} value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Masukkan nama lengkap" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>NIK / Nomor Tenaga Kerja <span className="text-red-500">*</span></label>
                    <input className={inputCls} value={nik} onChange={e => setNik(e.target.value)} placeholder="Nomor Induk Tenaga Kerja (digunakan untuk login)" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Nomor Kartu Keluarga (KK) <span className="text-red-500">*</span></label>
                    <input className={inputCls} value={kkNumber} onChange={e => setKkNumber(e.target.value)} placeholder="Masukkan Nomor KK" />
                  </div>
                  <div>
                    <label className={labelCls}>Jenis Kelamin</label>
                    <select className={inputCls} value={gender} onChange={e => setGender(e.target.value)}>
                      <option>Laki-laki</option>
                      <option>Perempuan</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Agama</label>
                    <select className={inputCls} value={religion} onChange={e => setReligion(e.target.value)}>
                      <option>Islam</option>
                      <option>Kristen Protestan</option>
                      <option>Katolik</option>
                      <option>Hindu</option>
                      <option>Buddha</option>
                      <option>Khonghucu</option>
                      <option>Lainnya</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Tempat Lahir <span className="text-red-500">*</span></label>
                    <input className={inputCls} value={birthPlace} onChange={e => setBirthPlace(e.target.value)} placeholder="Kota kelahiran" />
                  </div>
                  <div>
                    <label className={labelCls}>Tanggal Lahir <span className="text-red-500">*</span></label>
                    <input type="date" className={inputCls} value={birthDate} onChange={e => setBirthDate(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>No. HP / WhatsApp <span className="text-red-500">*</span></label>
                    <input className={inputCls} value={phoneNumber} onChange={e => setPhoneNumber(e.target.value)} placeholder="08xxxxxxxxxx" />
                  </div>
                  <div>
                    <label className={labelCls}>Email Aktif</label>
                    <input type="email" className={inputCls} value={email} onChange={e => setEmail(e.target.value)} placeholder="nama@email.com" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Alamat Lengkap (Sesuai KTP) <span className="text-red-500">*</span></label>
                    <textarea rows={3} className={`${inputCls} resize-none`} value={address} onChange={e => setAddress(e.target.value)} placeholder="Jalan, RT/RW, Kelurahan, Kecamatan, Kota, Provinsi" />
                  </div>
                </div>
              </div>
            )}

            {/* Step 2: Pekerjaan */}
            {step === 2 && (
              <div className={sectionCls}>
                <h2 className="font-heading font-bold text-lg text-slate-800 pb-2 border-b border-orange-50">Informasi Pekerjaan</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>Jabatan / Posisi <span className="text-red-500">*</span></label>
                    <input className={inputCls} value={position} onChange={e => setPosition(e.target.value)} placeholder="Contoh: Staff Admin" />
                  </div>
                  <div>
                    <label className={labelCls}>Cabang / Unit Kerja <span className="text-red-500">*</span></label>
                    <input className={inputCls} value={branch} onChange={e => setBranch(e.target.value)} placeholder="Contoh: Kantor Pusat" />
                  </div>
                  <div>
                    <label className={labelCls}>Tanggal Bergabung <span className="text-red-500">*</span></label>
                    <input type="date" className={inputCls} value={joinDate} onChange={e => setJoinDate(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Status Kepegawaian</label>
                    <select className={inputCls} value={employmentStatus} onChange={e => setEmploymentStatus(e.target.value)}>
                      <option value="Kontrak">Kontrak</option>
                      <option value="Tetap">Tenaga Kerja Tetap</option>
                      <option value="Probation">Probation / Percobaan</option>
                      <option value="Magang">Magang</option>
                    </select>
                  </div>
                </div>
                <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 mt-2">
                  <p className="text-xs text-amber-700 font-medium">
                    Catatan: Data pekerjaan akan diverifikasi oleh HR. Pastikan sesuai kontrak Anda.
                  </p>
                </div>
              </div>
            )}

            {/* Step 3: Administrasi */}
            {step === 3 && (
              <div className={sectionCls}>
                <h2 className="font-heading font-bold text-lg text-slate-800 pb-2 border-b border-orange-50">Data Administrasi</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>Nomor NPWP</label>
                    <input className={inputCls} value={npwp} onChange={e => setNpwp(e.target.value)} placeholder="00.000.000.0-000.000" />
                  </div>
                  <div>
                    <label className={labelCls}>Nomor BPJS Kesehatan</label>
                    <input className={inputCls} value={bpjs} onChange={e => setBpjs(e.target.value)} placeholder="Nomor BPJS Anda" />
                  </div>
                </div>
              </div>
            )}

            {/* Step 4: Upload Dokumen */}
            {step === 4 && (
              <div className={sectionCls}>
                <h2 className="font-heading font-bold text-lg text-slate-800 pb-2 border-b border-orange-50">Upload Dokumen</h2>
                <div className="grid grid-cols-2 gap-4">
                  <UploadBox id="ktp-upload"  label="Foto KTP"       preview={ktpPrev}   required onFile={e => handleFile(e, setKtpFile,   setKtpPrev)} />
                  <UploadBox id="prof-upload" label="Foto Profil"    preview={photoPrev} required onFile={e => handleFile(e, setPhotoFile, setPhotoPrev)} />
                  <UploadBox id="kk-upload"   label="Dokumen KK"     preview={kkPrev}    required isPdfAllowed onFile={e => handleFile(e, setKkFile, setKkPrev)} />
                  <UploadBox id="bpjs-upload" label="Kartu BPJS"     preview={bpjsPrev}           onFile={e => handleFile(e, setBpjsFile,  setBpjsPrev)} />
                  <UploadBox id="npwp-upload" label="Kartu NPWP"     preview={npwpPrev}           onFile={e => handleFile(e, setNpwpFile,  setNpwpPrev)} />
                </div>
                <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
                  <p className="text-xs text-blue-700 font-medium leading-relaxed">
                    Pastikan foto KTP terbaca jelas. Foto profil menghadap ke depan dengan latar polos. Format JPG/PNG, maks 30MB.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Footer Navigation */}
          <div className="px-6 sm:px-8 py-5 border-t border-slate-100 bg-slate-50/50 flex justify-between items-center gap-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={handleBack}
                disabled={loading}
                className="flex items-center gap-2 px-5 py-3 rounded-xl border border-slate-200 text-slate-600 hover:bg-white font-semibold text-sm transition-all"
              >
                <ChevronLeft className="w-4 h-4" /> Kembali
              </button>
            ) : (
              <a href="/login" className="text-xs text-slate-400 hover:text-primary font-medium">
                Sudah punya akun? <span className="text-primary font-bold">Masuk</span>
              </a>
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={handleNext}
                className="flex items-center gap-2 px-6 py-3 rounded-xl bg-primary text-white font-bold text-sm shadow-lg shadow-orange-500/20 hover:bg-primary/90 transition-all"
              >
                Lanjut <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={loading || processingFiles > 0 || registerMutation.isPending || loginMutation.isPending}
                className="flex items-center gap-2 px-6 py-3 rounded-xl bg-primary text-white font-bold text-sm shadow-lg shadow-orange-500/20 hover:bg-primary/90 transition-all disabled:opacity-60"
              >
                {processingFiles > 0
                  ? "Memproses foto..."
                  : (loading || registerMutation.isPending || loginMutation.isPending)
                  ? "Mengirim..."
                  : <><CheckCircle className="w-4 h-4" /> Kirim Pendaftaran</>
                }
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
