import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertUserSchema } from "@shared/schema";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { prepareUploadFile } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { Loader2, ChevronRight, ChevronLeft, Check, Camera, Upload, User, Briefcase, FileText, ImageIcon } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const steps = [
  { id: 1, title: "Data Pribadi", icon: <User className="w-5 h-5" /> },
  { id: 2, title: "Pekerjaan", icon: <Briefcase className="w-5 h-5" /> },
  { id: 3, title: "Administrasi", icon: <FileText className="w-5 h-5" /> },
  { id: 4, title: "Upload", icon: <ImageIcon className="w-5 h-5" /> }
];

export default function RegistrationPage() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();

  const normDate = (v: any) => {
    if (!v) return "";
    const s = String(v);
    return s.includes("T") ? s.split("T")[0] : s;
  };

  const form = useForm({
    defaultValues: {
      fullName: user?.fullName || "",
      nik: user?.nik || "",
      birthPlace: user?.birthPlace || "",
      birthDate: normDate(user?.birthDate),
      gender: user?.gender || "Laki-laki",
      religion: user?.religion || "",
      address: user?.address || "",
      phoneNumber: user?.phoneNumber || "",
      email: user?.email || "",
      position: user?.position || "",
      branch: user?.branch || "",
      joinDate: normDate(user?.joinDate),
      employmentStatus: user?.employmentStatus || "Kontrak",
      npwp: user?.npwp || "",
      bpjs: user?.bpjs || "",
      kkNumber: user?.kkNumber || "",
    }
  });

  const [previews, setPreviews] = useState<{ ktp?: string; profile?: string; bpjs?: string; npwp?: string; kk?: string }>({});
  const [selectedFiles, setSelectedFiles] = useState<{ ktp?: File; profile?: File; bpjs?: File; npwp?: File; kk?: File }>({});
  const [processingFiles, setProcessingFiles] = useState(0);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, type: 'ktp' | 'profile' | 'bpjs' | 'npwp' | 'kk') => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const maxBytes = isPdf ? 15 * 1024 * 1024 : 30 * 1024 * 1024;
    if (file.size > maxBytes) {
      toast({
        title: "File Terlalu Besar",
        description: isPdf ? "Ukuran dokumen PDF maksimal adalah 15MB." : "Ukuran file maksimal adalah 30MB.",
        variant: "destructive"
      });
      e.target.value = "";
      return;
    }

    setProcessingFiles((c) => c + 1);
    try {
      const prepared = await prepareUploadFile(file, { maxWidth: 1280, maxHeight: 1280, quality: 0.78 });
      setSelectedFiles(prev => ({ ...prev, [type]: prepared }));
      if (isPdf || prepared.type === "application/pdf") {
        setPreviews(prev => ({ ...prev, [type]: `pdf:${prepared.name}` }));
      } else {
        setPreviews(prev => ({ ...prev, [type]: URL.createObjectURL(prepared) }));
      }
    } catch {
      toast({
        title: "Gagal Membaca File",
        description: "File tidak dapat diproses. Silakan pilih ulang foto/dokumen.",
        variant: "destructive"
      });
      e.target.value = "";
    } finally {
      setProcessingFiles((c) => Math.max(0, c - 1));
    }
  };

  const nextStep = () => setStep(s => Math.min(s + 1, 4));
  const prevStep = () => setStep(s => Math.max(s - 1, 1));

  const onSubmit = async (values: any) => {
    if (step < 4) {
      nextStep();
      return;
    }

    // Validation Check
    const requiredFields = [
      { key: 'fullName', name: 'Nama Lengkap' },
      { key: 'nik', name: 'NIK' },
      { key: 'birthPlace', name: 'Tempat Lahir' },
      { key: 'birthDate', name: 'Tanggal Lahir' },
      { key: 'religion', name: 'Agama' },
      { key: 'phoneNumber', name: 'No. HP' },
      { key: 'address', name: 'Alamat' },
      { key: 'kkNumber', name: 'Nomor KK' }
    ];

    const emptyFields = requiredFields.filter(f => !values[f.key]);
    
    if (false && emptyFields.length > 0) {
      const fieldNames = emptyFields.map(f => f.name).join(', ');
      toast({
        title: "Peringatan",
        description: `Mohon lengkapi data wajib berikut: ${fieldNames}`,
        variant: "destructive"
      });
      return; 
    }

    if (processingFiles > 0) {
      toast({
        title: "Sedang Memproses Foto",
        description: "Tunggu sebentar hingga foto selesai dikompresi.",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      Object.keys(values).forEach(key => {
        if (values[key]) formData.append(key, typeof values[key] === "string" ? values[key].trim() : values[key]);
      });

      const missingList = emptyFields.map(f => f.name);
      if (!selectedFiles.ktp) missingList.push("Foto KTP");
      if (!selectedFiles.profile) missingList.push("Foto Profil");
      if (!selectedFiles.kk) missingList.push("Dokumen KK");
      if (missingList.length > 0) {
        const proceed = window.confirm(
          `Ada data yang belum diisi:\n• ${missingList.join("\n• ")}\n\nYakin ingin melanjutkan pendaftaran?`
        );
        if (!proceed) {
          setIsSubmitting(false);
          return;
        }
      }

      if (selectedFiles.ktp) formData.append('ktpPhoto', selectedFiles.ktp, selectedFiles.ktp.name);
      if (selectedFiles.profile) formData.append('profilePhoto', selectedFiles.profile, selectedFiles.profile.name);
      if (selectedFiles.bpjs) formData.append('bpjsPhoto', selectedFiles.bpjs, selectedFiles.bpjs.name);
      if (selectedFiles.npwp) formData.append('npwpPhoto', selectedFiles.npwp, selectedFiles.npwp.name);
      if (selectedFiles.kk) formData.append('kkPhoto', selectedFiles.kk, selectedFiles.kk.name);

      let res: Response;
      try {
        res = await fetch("/api/register-data", {
          method: "POST",
          body: formData,
          credentials: "include",
        });
      } catch {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          throw new Error("Koneksi internet terputus. Periksa jaringan Anda lalu coba kirim ulang.");
        }
        throw new Error(
          "Gagal terhubung ke server saat mengirim pendaftaran. Pastikan koneksi internet stabil dan ukuran dokumen tidak terlalu besar, lalu coba lagi."
        );
      }

      if (!res.ok) {
        if (res.status === 413) {
          throw new Error("Ukuran total foto/dokumen terlalu besar. Silakan unggah ulang dokumen dengan ukuran lebih kecil.");
        }
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          throw new Error("Server sedang sibuk atau koneksi timeout. Tunggu beberapa detik lalu coba kirim ulang.");
        }
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.message || `Gagal mendaftar (Kode ${res.status})`);
      }
      
      toast({
        title: "Pendaftaran Berhasil",
        description: "Data Anda telah dikirim dan sedang menunggu verifikasi admin.",
      });

      await queryClient.invalidateQueries({ queryKey: ["/api/user"] });
      setLocation("/employee/pending");
    } catch (err: any) {
      toast({
        title: "Gagal Mengirim data",
        description: err.message || "Terjadi kesalahan saat menyimpan pendaftaran.",
        variant: "destructive"
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const progress = (step / steps.length) * 100;

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl mx-auto">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">Pendaftaran Tenaga Kerja</h1>
          <p className="text-slate-500">Silakan lengkapi data diri Anda untuk keperluan administrasi HR.</p>
        </div>

        {/* Progress Tracker */}
        <div className="mb-8 relative px-4">
          <div className="flex justify-between items-center mb-4 relative z-10">
            {steps.map((s) => (
              <div key={s.id} className="flex flex-col items-center flex-1">
                <div 
                  className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition-all duration-300 border-2 ${
                    step >= s.id ? "bg-primary border-primary text-white shadow-lg shadow-primary/20" : "bg-white border-slate-200 text-slate-400"
                  }`}
                >
                  {step > s.id ? <Check className="w-4 h-4 sm:w-5 sm:h-5" /> : <span className="[&>svg]:w-4 [&>svg]:h-4 sm:[&>svg]:w-5 sm:[&>svg]:h-5">{s.icon}</span>}
                </div>
                <span className={`text-[8px] sm:text-[10px] mt-2 font-bold uppercase tracking-tight text-center ${step >= s.id ? "text-primary" : "text-slate-400"}`}>
                  {s.title}
                </span>
              </div>
            ))}
          </div>
          <Progress value={progress} className="h-1 absolute top-4 sm:top-5 left-10 right-10 bg-slate-200 z-0" />
        </div>

        <Card className="border-none shadow-xl shadow-slate-200/50 overflow-hidden">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)}>
              <CardContent className="p-6 sm:p-8 min-h-[400px]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={step}
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    transition={{ duration: 0.2 }}
                  >
                    {step === 1 && (
                      <div className="space-y-4">
                        <CardTitle className="text-xl mb-4">Biodata Pribadi</CardTitle>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <FormField
                            control={form.control}
                            name="fullName"
                            render={({ field }) => (
                              <FormItem className="col-span-1 sm:col-span-2">
                                <FormLabel>Nama Lengkap</FormLabel>
                                <FormControl><Input {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="nik"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>NIK / Nomor Tenaga Kerja</FormLabel>
                                <FormControl><Input {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="kkNumber"
                            render={({ field }) => (
                              <FormItem className="col-span-1 sm:col-span-2">
                                <FormLabel>Nomor Kartu Keluarga (KK)</FormLabel>
                                <FormControl><Input placeholder="Masukkan Nomor KK" {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="gender"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Jenis Kelamin</FormLabel>
                                <Select onValueChange={field.onChange} defaultValue={field.value}>
                                  <FormControl>
                                    <SelectTrigger>
                                      <SelectValue placeholder="Pilih Jenis Kelamin" />
                                    </SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                    <SelectItem value="Laki-laki">Laki-laki</SelectItem>
                                    <SelectItem value="Perempuan">Perempuan</SelectItem>
                                  </SelectContent>
                                </Select>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="religion"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Agama</FormLabel>
                                <Select onValueChange={field.onChange} defaultValue={field.value}>
                                  <FormControl>
                                    <SelectTrigger>
                                      <SelectValue placeholder="Pilih Agama" />
                                    </SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                    <SelectItem value="Islam">Islam</SelectItem>
                                    <SelectItem value="Kristen Protestan">Kristen Protestan</SelectItem>
                                    <SelectItem value="Katolik">Katolik</SelectItem>
                                    <SelectItem value="Hindu">Hindu</SelectItem>
                                    <SelectItem value="Buddha">Buddha</SelectItem>
                                    <SelectItem value="Khonghucu">Khonghucu</SelectItem>
                                    <SelectItem value="Lainnya">Lainnya</SelectItem>
                                  </SelectContent>
                                </Select>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="birthPlace"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Tempat Lahir</FormLabel>
                                <FormControl><Input {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="birthDate"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Tanggal Lahir</FormLabel>
                                <FormControl><Input type="date" {...field} value={field.value ? String(field.value) : ""} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="phoneNumber"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>No. HP</FormLabel>
                                <FormControl><Input {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="email"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Email</FormLabel>
                                <FormControl><Input type="email" {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                        <FormField
                          control={form.control}
                          name="address"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Alamat Lengkap (KTP)</FormLabel>
                              <FormControl><Textarea className="resize-none" {...field} /></FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    )}

                    {step === 2 && (
                      <div className="space-y-4">
                        <CardTitle className="text-xl mb-4">Informasi Pekerjaan</CardTitle>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <FormField
                            control={form.control}
                            name="position"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Jabatan / Posisi</FormLabel>
                                <FormControl><Input {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="branch"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Cabang</FormLabel>
                                <FormControl><Input {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="joinDate"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Tahun Bergabung Ke Perusahaan</FormLabel>
                                <FormControl><Input type="number" placeholder="Contoh: 2024" {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="employmentStatus"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Status Tenaga Kerja</FormLabel>
                                <Select onValueChange={field.onChange} defaultValue={field.value}>
                                  <FormControl>
                                    <SelectTrigger>
                                      <SelectValue placeholder="Pilih Status" />
                                    </SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                    <SelectItem value="Kontrak">Kontrak</SelectItem>
                                    <SelectItem value="Tetap">Tenaga Kerja Tetap</SelectItem>
                                    <SelectItem value="Probation">Probation</SelectItem>
                                  </SelectContent>
                                </Select>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                        <div className="bg-amber-50 p-4 rounded-lg border border-amber-100 mt-6">
                           <p className="text-xs text-amber-800 font-medium">
                             Catatan: Data pekerjaan akan diverifikasi oleh HR. Pastikan data yang diisi sesuai dengan kontrak Anda.
                           </p>
                        </div>
                      </div>
                    )}

                    {step === 3 && (
                      <div className="space-y-4">
                        <CardTitle className="text-xl mb-4">Data Administrasi</CardTitle>
                        <div className="space-y-4">
                          <FormField
                            control={form.control}
                            name="npwp"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Nomor NPWP</FormLabel>
                                <FormControl><Input placeholder="00.000.000.0-000.000" {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="bpjs"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Nomor BPJS Kesehatan / Ketenagakerjaan</FormLabel>
                                <FormControl><Input {...field} /></FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                      </div>
                    )}

                    {step === 4 && (
                      <div className="space-y-6">
                        <CardTitle className="text-xl">Upload Dokumen</CardTitle>
                        
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                          <div className="space-y-2">
                            <FormLabel className="text-sm font-medium">Foto KTP</FormLabel>
                            <label 
                              htmlFor="ktp-upload" 
                              className="flex flex-col items-center justify-center w-full h-32 sm:h-40 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 hover:border-primary transition-all overflow-hidden"
                            >
                              {previews.ktp ? (
                                <img src={previews.ktp} className="w-full h-full object-cover" />
                              ) : (
                                <>
                                  <Camera className="w-6 h-6 sm:w-8 sm:h-8 text-slate-400 mb-2" />
                                  <span className="text-[10px] sm:text-xs text-slate-500 font-medium">Klik untuk upload KTP</span>
                                </>
                              )}
                              <input id="ktp-upload" type="file" className="hidden" accept="image/*" onChange={(e) => handleFileChange(e, 'ktp')} />
                            </label>
                          </div>

                          <div className="space-y-2">
                            <FormLabel className="text-sm font-medium">Foto Profil</FormLabel>
                            <label 
                              htmlFor="prof-upload" 
                              className="flex flex-col items-center justify-center w-full h-32 sm:h-40 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 hover:border-primary transition-all overflow-hidden"
                            >
                              {previews.profile ? (
                                <img src={previews.profile} className="w-full h-full object-cover" />
                              ) : (
                                <>
                                  <User className="w-6 h-6 sm:w-8 sm:h-8 text-slate-400 mb-2" />
                                  <span className="text-[10px] sm:text-xs text-slate-500 font-medium">Klik untuk upload Foto</span>
                                </>
                              )}
                              <input id="prof-upload" type="file" className="hidden" accept="image/*" onChange={(e) => handleFileChange(e, 'profile')} />
                            </label>
                          </div>

                          <div className="space-y-2">
                            <FormLabel className="text-sm font-medium">Foto BPJS (Opsional)</FormLabel>
                            <label 
                              htmlFor="bpjs-upload" 
                              className="flex flex-col items-center justify-center w-full h-32 sm:h-40 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 hover:border-primary transition-all overflow-hidden"
                            >
                              {previews.bpjs ? (
                                <img src={previews.bpjs} className="w-full h-full object-cover" />
                              ) : (
                                <>
                                  <Upload className="w-6 h-6 sm:w-8 sm:h-8 text-slate-400 mb-2" />
                                  <span className="text-[10px] sm:text-xs text-slate-500 font-medium">Klik untuk upload BPJS</span>
                                </>
                              )}
                              <input id="bpjs-upload" type="file" className="hidden" accept="image/*" onChange={(e) => handleFileChange(e, 'bpjs')} />
                            </label>
                          </div>

                          <div className="space-y-2">
                            <FormLabel className="text-sm font-medium">Foto NPWP (Opsional)</FormLabel>
                            <label 
                              htmlFor="npwp-upload" 
                              className="flex flex-col items-center justify-center w-full h-32 sm:h-40 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 hover:border-primary transition-all overflow-hidden"
                            >
                              {previews.npwp ? (
                                <img src={previews.npwp} className="w-full h-full object-cover" />
                              ) : (
                                <>
                                  <Upload className="w-6 h-6 sm:w-8 sm:h-8 text-slate-400 mb-2" />
                                  <span className="text-[10px] sm:text-xs text-slate-500 font-medium">Klik untuk upload NPWP</span>
                                </>
                              )}
                              <input id="npwp-upload" type="file" className="hidden" accept="image/*" onChange={(e) => handleFileChange(e, 'npwp')} />
                            </label>
                          </div>

                          <div className="space-y-2">
                            <FormLabel className="text-sm font-medium">Dokumen KK (Wajib)</FormLabel>
                            <label 
                              htmlFor="kk-upload" 
                              className="flex flex-col items-center justify-center w-full h-32 sm:h-40 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 hover:border-primary transition-all overflow-hidden"
                            >
                              {previews.kk ? (
                                previews.kk.startsWith('data:application/pdf') || previews.kk.startsWith('pdf:')
                                  ? <div className="flex flex-col items-center justify-center h-full text-primary"><FileText className="w-10 h-10 mb-2" /><span className="text-xs font-bold">PDF Terpilih</span></div>
                                  : <img src={previews.kk} className="w-full h-full object-cover" />
                              ) : (
                                <>
                                  <Upload className="w-6 h-6 sm:w-8 sm:h-8 text-slate-400 mb-2" />
                                  <span className="text-[10px] sm:text-xs text-slate-500 font-medium text-center">Klik untuk upload KK<br/>(Foto / PDF)</span>
                                </>
                              )}
                              <input id="kk-upload" type="file" className="hidden" accept="image/*,application/pdf" onChange={(e) => handleFileChange(e, 'kk')} />
                            </label>
                          </div>
                        </div>

                        <div className="bg-blue-50 p-4 rounded-lg border border-blue-100">
                          <p className="text-xs text-blue-800 leading-relaxed font-medium">
                            Pastikan foto KTP terbaca jelas dan foto profil menghadap ke depan dengan latar belakang polos.
                          </p>
                        </div>
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </CardContent>

              <CardFooter className="p-6 border-t border-slate-100 bg-slate-50/50 flex justify-between gap-4">
                <Button 
                  type="button" 
                  variant="outline" 
                  onClick={prevStep} 
                  disabled={step === 1 || isSubmitting}
                  className="px-6 h-11"
                >
                  <ChevronLeft className="w-4 h-4 mr-2" /> Kembali
                </Button>
                
                <Button 
                  type="submit" 
                  className="px-8 h-11 font-bold shadow-lg shadow-primary/30" 
                  disabled={isSubmitting || processingFiles > 0}
                >
                  {processingFiles > 0 ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Memproses foto...
                    </>
                  ) : isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Mengirim...
                    </>
                  ) : step === 4 ? (
                    <>
                      Kirim Pendaftaran <Check className="w-4 h-4 ml-2" />
                    </>
                  ) : (
                    <>
                      Lanjut <ChevronRight className="w-4 h-4 ml-2" />
                    </>
                  )}
                </Button>
              </CardFooter>
            </form>
          </Form>
        </Card>
      </div>
    </div>
  );
}
