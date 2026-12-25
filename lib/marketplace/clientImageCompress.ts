// Location: lib/marketplace/clientImageCompress.ts
// Client-side mobile photo compressor (resizes S23 / smartphone camera photos
// to <= 960px JPEG under the 350 KB inline media guard ceiling).

import { MAX_MEDIA_DATA_URI_BYTES } from "@/lib/marketplace/commerceGuards";

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_DIMENSION_PX = 960;

export async function compressImageFileToDataUri(file: File): Promise<{
  ok: true;
  dataUri: string;
} | {
  ok: false;
  error: string;
}> {
  if (!ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    return {
      ok: false,
      error: "Only JPEG, PNG, or WebP photos are supported.",
    };
  }

  return await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () =>
      resolve({ ok: false, error: "Could not read selected image file." });
    reader.onload = () => {
      const src = typeof reader.result === "string" ? reader.result : "";
      if (!src) {
        resolve({ ok: false, error: "Empty image file." });
        return;
      }

      const img = new Image();
      img.onerror = () =>
        resolve({ ok: false, error: "Invalid or corrupted image file." });
      img.onload = () => {
        try {
          const scale = Math.min(
            1,
            MAX_DIMENSION_PX / Math.max(img.width || 1, img.height || 1)
          );
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));

          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve({ ok: false, error: "Canvas image compression unavailable." });
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);

          let quality = 0.8;
          let dataUri = canvas.toDataURL("image/jpeg", quality);
          while (
            dataUri.length * 0.75 > MAX_MEDIA_DATA_URI_BYTES &&
            quality > 0.35
          ) {
            quality -= 0.15;
            dataUri = canvas.toDataURL("image/jpeg", quality);
          }

          if (dataUri.length * 0.75 > MAX_MEDIA_DATA_URI_BYTES) {
            resolve({
              ok: false,
              error: "Image still exceeds 350 KB after compression; pick a smaller photo.",
            });
            return;
          }

          resolve({ ok: true, dataUri });
        } catch {
          resolve({ ok: false, error: "Image compression failed." });
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}
