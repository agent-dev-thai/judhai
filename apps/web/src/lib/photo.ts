/**
 * A document photo for the chat, made small in the browser before it is sent: at most 1600 px on the long
 * side, re-encoded as JPEG. The result is a data URL kept in memory only (never stored), sent once with the
 * question it belongs to. See server/doc-reader.ts.
 */

const MAX_SIDE = 1600;
/** Below the server's 2 MB cap, with room to spare. */
const MAX_CHARS = 1_800_000;
const ATTEMPTS: { side: number; quality: number }[] = [
  { side: MAX_SIDE, quality: 0.8 },
  { side: MAX_SIDE, quality: 0.65 },
  { side: 1200, quality: 0.6 },
];

export class PhotoError extends Error {
  override name = "PhotoError";
}

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  // createImageBitmap applies the camera's orientation (EXIF) by default.
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The photo as a JPEG data URL small enough to send. Throws PhotoError when the browser cannot read it. */
export async function photoDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new PhotoError("not an image");
  }
  let decoded;
  try {
    decoded = await decode(file);
  } catch {
    // HEIC on a desktop browser, a broken file.
    throw new PhotoError("cannot decode");
  }
  try {
    for (const { side, quality } of ATTEMPTS) {
      const scale = Math.min(1, side / Math.max(decoded.width, decoded.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(decoded.width * scale));
      canvas.height = Math.max(1, Math.round(decoded.height * scale));
      const context = canvas.getContext("2d");
      if (!context) {
        throw new PhotoError("no canvas");
      }
      // A transparent PNG would turn black as JPEG: paint it on white, like paper.
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", quality);
      if (url.startsWith("data:image/jpeg") && url.length <= MAX_CHARS) {
        return url;
      }
    }
    throw new PhotoError("too large");
  } finally {
    decoded.close();
  }
}

/** The data URL of the first image file part of a message, if it still has one. */
export function messagePhoto(parts: readonly { type: string; mediaType?: string; url?: string }[]): string | undefined {
  for (const part of parts) {
    if (part.type === "file" && part.mediaType?.startsWith("image/") && part.url?.startsWith("data:image/")) {
      return part.url;
    }
  }
  return undefined;
}
