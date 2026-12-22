// Gets a 360° photo ready to upload. Cameras make files of 20 MB and more, which are slow on a phone:
// large ones are shrunk here, in the browser, and get a smaller copy for phones.

const MB = 1024 * 1024;
/** Sharp when zoomed in on a large screen, and as wide as most graphics chips accept. */
const FULL_WIDTH = 8192;
const SMALL_WIDTH = 4096;
const FULL_MAX_BYTES = 8 * MB;
const SMALL_MAX_BYTES = 2 * MB;

async function shrink(image: ImageBitmap, maxWidth: number, quality: number, name: string) {
  const width = Math.min(maxWidth, image.width);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round((image.height * width) / image.width);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
  // Frees the memory now: a canvas this size takes over 100 MB
  canvas.width = canvas.height = 0;
  if (!ctx || !blob) throw new Error("This device couldn't shrink the photo. Try again on a computer.");
  return new File([blob], name, { type: "image/jpeg" });
}

/** The file to upload and, when it's large, a smaller copy for phones. Throws if it isn't a 360° photo. */
export async function preparePanorama(file: File): Promise<{ full: File; small?: File }> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error("This file couldn't be opened as a photo.");
  }
  try {
    // A full 360° photo is exactly twice as wide as it is high; phone panoramas are wider still
    if (image.width / image.height < 1.9) {
      throw new Error("This looks like an ordinary photo. A 360° photo is twice as wide as it is high: export it from your camera's app as a 360° (equirectangular) JPEG.");
    }
    const base = file.name.replace(/\.[^.]*$/, "") || "panorama";
    const full = image.width > FULL_WIDTH || file.size > FULL_MAX_BYTES ? await shrink(image, FULL_WIDTH, 0.85, `${base}.jpg`) : file;
    const small = image.width > SMALL_WIDTH || full.size > SMALL_MAX_BYTES ? await shrink(image, SMALL_WIDTH, 0.8, `${base}-small.jpg`) : undefined;
    return { full, small };
  } finally {
    image.close();
  }
}
