export interface CompressedImageResult {
  dataUrl: string | undefined;
  originalBytes: number;
  compressedBytes: number;
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  return Math.round((base64.length * 3) / 4);
}

/**
 * Reads an image file and returns a compact base64 thumbnail data URL along with
 * before/after size metrics so Demo Sandbox localStorage stays well under quota.
 */
export async function createThumbnailWithStats(
  file: File,
  maxDimension = 720,
  quality = 0.72
): Promise<CompressedImageResult> {
  if (!file.type.startsWith('image/')) {
    return { dataUrl: undefined, originalBytes: file.size, compressedBytes: file.size };
  }
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () =>
      resolve({ dataUrl: undefined, originalBytes: file.size, compressedBytes: file.size });
    reader.onload = () => {
      const img = new Image();
      img.onerror = () =>
        resolve({ dataUrl: undefined, originalBytes: file.size, compressedBytes: file.size });
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: undefined, originalBytes: file.size, compressedBytes: file.size });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        try {
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve({
            dataUrl,
            originalBytes: file.size,
            compressedBytes: estimateDataUrlBytes(dataUrl),
          });
        } catch {
          resolve({ dataUrl: undefined, originalBytes: file.size, compressedBytes: file.size });
        }
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      } else {
        resolve({ dataUrl: undefined, originalBytes: file.size, compressedBytes: file.size });
      }
    };
    reader.readAsDataURL(file);
  });
}

export async function createThumbnailDataUrl(
  file: File,
  maxDimension = 640,
  quality = 0.72
): Promise<string | undefined> {
  const res = await createThumbnailWithStats(file, maxDimension, quality);
  return res.dataUrl;
}

export async function fileToBase64(file: File, maxBytes = 1_500_000): Promise<string | undefined> {
  if (!file.type.startsWith('image/') || file.size > maxBytes) return undefined;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(undefined);
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
    reader.readAsDataURL(file);
  });
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function generateShareToken(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
