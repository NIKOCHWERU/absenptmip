import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { format } from "date-fns";
import { id } from "date-fns/locale";

export const toTitleCase = (str: string | null | undefined) => {
  if (!str) return "-";
  return str.toLowerCase().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
};

export const toCapsLock = (str: string | null | undefined) => {
  if (!str) return "-";
  return str.toUpperCase();
};

export const formatAddress = (addr: string | null | undefined) => {
  if (!addr) return "-";

  // Standardize to Title Case first
  let result = addr.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());

  // Administrative abbreviations optimization
  const fixes = [
    { reg: /\bkp\.?\b/gi, res: "Kp." },
    { reg: /\brt\.?\b/gi, res: "RT" },
    { reg: /\brw\.?\b/gi, res: "RW" },
    { reg: /\brt\/rw\.?\b/gi, res: "RT/RW" },
    { reg: /\bdesa\.?\b/gi, res: "Desa" },
    { reg: /\bdes\.?\b/gi, res: "Desa" },
    { reg: /\bkecamatan\.?\b/gi, res: "Kecamatan" },
    { reg: /\bkec\.?\b/gi, res: "Kec." },
    { reg: /\bkabupaten\.?\b/gi, res: "Kabupaten" },
    { reg: /\bkab\.?\b/gi, res: "Kab." },
    { reg: /RT\/RW\.?(\d+)/gi, res: "RT/RW $1" },
    { reg: /Kab\.(\w+)/gi, res: "Kab. $1" }
  ];

  fixes.forEach(f => {
    result = result.replace(f.reg, f.res);
  });

  return result;
};

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Compresses an image file using Canvas.
 * Returns a Blob that can be appended to FormData.
 */
export async function compressImage(
  file: File, 
  options: { maxWidth?: number; maxHeight?: number; quality?: number } = {}
): Promise<Blob | File> {
  const { maxWidth = 1280, maxHeight = 1280, quality = 0.7 } = options;

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        // Calculate new dimensions
        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error("Could not get canvas context"));

        
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error("Canvas toBlob failed"));
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => reject(new Error("Failed to load image for compression"));
    };
    reader.onerror = () => reject(new Error("Failed to read file for compression"));
  });
}

/**
 * Safely compresses an image. If the compression fails (e.g., due to canvas limits on older devices),
 * it gracefully falls back to returning the original file instead of throwing an error.
 */
export async function safeCompressImage(
  file: File,
  options: { maxWidth?: number; maxHeight?: number; quality?: number } = {}
): Promise<Blob | File> {
  try {
    return await compressImage(file, options);
  } catch (err) {
    console.warn("Image compression failed, falling back to original file:", err);
    return file;
  }
}

/**
 * Prepares a file for reliable mobile FormData upload:
 * - Images are resized & compressed to JPEG via Canvas (shrinking multi-MB phone photos to ~150-300KB).
 * - Non-image files (e.g. PDF) and compression fallbacks are copied into an in-memory File so mobile
 *   OS temporary content:// URIs cannot expire (preventing ERR_UPLOAD_FILE_CHANGED / Failed to fetch).
 */
export async function prepareUploadFile(
  file: File,
  options: { maxWidth?: number; maxHeight?: number; quality?: number } = {}
): Promise<File> {
  const { maxWidth = 1280, maxHeight = 1280, quality = 0.78 } = options;
  const rawName = file.name || "dokumen";
  const baseName = rawName.replace(/\.[^/.]+$/, "") || "dokumen";

  const copyToMemory = async (src: File): Promise<File> => {
    try {
      const buf = await src.arrayBuffer();
      return new File([buf], src.name || "dokumen", {
        type: src.type || "application/octet-stream",
        lastModified: Date.now(),
      });
    } catch {
      return src;
    }
  };

  const isImage =
    file.type.startsWith("image/") ||
    (!file.type && /\.(jpe?g|png|webp|bmp|gif)$/i.test(rawName));

  if (!isImage) {
    return copyToMemory(file);
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          let width = img.naturalWidth || img.width;
          let height = img.naturalHeight || img.height;

          if (width > height) {
            if (width > maxWidth) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            }
          } else {
            if (height > maxHeight) {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }

          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);

          const ctx = canvas.getContext("2d");
          if (!ctx) {
            reject(new Error("Could not get canvas context"));
            return;
          }

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error("Canvas toBlob failed"))),
            "image/jpeg",
            quality
          );
        };
        img.onerror = () => reject(new Error("Failed to decode image"));
        img.src = objectUrl;
      });

      if (blob.size < file.size || file.size > 500 * 1024) {
        return new File([blob], `${baseName}.jpg`, {
          type: "image/jpeg",
          lastModified: Date.now(),
        });
      }
      return copyToMemory(file);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch (err) {
    console.warn("Image preparation failed, copying original to memory:", err);
    return copyToMemory(file);
  }
}

/**
 * Uploads a file with progress tracking.
 * Returns the URL of the uploaded file on the server.
 */
export function uploadFileWithProgress(
  file: Blob | File,
  onProgress: (percent: number) => void,
  type?: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const uploadUrl = type ? `/api/upload-direct?type=${type}` : "/api/upload-direct";
    xhr.open("POST", uploadUrl);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percentComplete = Math.round((event.loaded / event.total) * 100);
        onProgress(percentComplete);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const response = JSON.parse(xhr.responseText);
          resolve(response.url);
        } catch (err) {
          reject(new Error("Invalid response from server"));
        }
      } else {
        try {
          const response = JSON.parse(xhr.responseText);
          reject(new Error(response.message || "Upload failed"));
        } catch (err) {
          reject(new Error("Upload failed"));
        }
      }
    };

    xhr.onerror = () => reject(new Error("Network error occurred during upload"));

    const formData = new FormData();
    formData.append("photo", file, (file as File).name || "upload.jpg");
    xhr.send(formData);
  });
}

/**
 * Formats a date into a long string in Indonesian format.
 * Example: Senin, 1 Januari 2026
 */
export const formatLongDate = (date: Date | string | number | null | undefined) => {
  if (!date) return "-";
  try {
    return format(new Date(date), "EEEE, d MMMM yyyy", { locale: id });
  } catch (err) {
    console.error("Error formatting date:", err);
    return "-";
  }
};

/**
 * Resolves a stored photo/document value to a URL suitable for rendering in an <img> src attribute.
 */
export const resolveFileUrl = (value: string | null | undefined): string => {
  if (!value) return "";
  if (value.startsWith("http")) {
    if (value.includes("drive.google.com/file/d/")) {
      const id = value.split("/d/")[1].split("/")[0];
      return `/api/gdrive-img/${id}`;
    }
    return value;
  }
  if (value.startsWith("data:") || value.startsWith("/") || value.startsWith("/api/") || value.startsWith("/uploads/")) {
    return value;
  }
  // If it's a raw Google Drive File ID (a clean string, usually >15 chars, without slashes)
  if (!value.includes("/") && value.length > 15) {
    return `/api/gdrive-img/${value}`; // Proxied through Google Drive proxy or local storage endpoint
  }
  return `/uploads/${value}`;
};

/**
 * Resolves a stored photo/document value to a URL suitable for opening in a new tab.
 */
export const resolveViewUrl = (value: string | null | undefined): string => {
  if (!value) return "#";
  if (value.startsWith("http")) return value;
  if (value.startsWith("/api/") || value.startsWith("/uploads/") || value.startsWith("/")) return value;
  
  // If it's a raw Google Drive File ID
  if (!value.includes("/") && value.length > 15) {
    return `https://drive.google.com/file/d/${value}/view`;
  }
  return `/uploads/${value}`;
};

export function isNonAdminEmployee(user: any): boolean {
  if (!user) return false;
  if (user.isAdmin === true) return false;
  const role = String(user.role || "").trim().toLowerCase();
  if (role === "admin" || role === "superadmin") return false;
  if (String(user.username || "").trim().toLowerCase() === "admin") return false;
  return true;
}

export function isEmployeeResigned(user: any, resignations?: any[]): boolean {
  if (!user) return false;
  const empStatus = String(user.employmentStatus || "").trim().toLowerCase();
  if (empStatus === "resign") return true;
  const st = String(user.status || "").trim().toLowerCase();
  if (st === "resign" || Boolean(user.isResigned)) return true;
  if (
    Array.isArray(resignations) &&
    resignations.some(
      (r: any) =>
        Number(r?.userId) === Number(user.id) &&
        String(r?.status || "approved").trim().toLowerCase() !== "rejected"
    )
  ) {
    return true;
  }
  return false;
}

export function getActiveSortedEmployees<
  T extends { id?: any; fullName?: string | null; username?: string | null }
>(users: T[] | undefined | null, resignations?: any[]): T[] {
  if (!Array.isArray(users)) return [];
  return users
    .filter((u) => isNonAdminEmployee(u) && !isEmployeeResigned(u, resignations))
    .sort((a, b) =>
      String(a.fullName || a.username || "")
        .trim()
        .localeCompare(String(b.fullName || b.username || "").trim(), "id", {
          sensitivity: "base",
        })
    );
}


