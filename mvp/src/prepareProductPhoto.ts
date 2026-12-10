const maxFileSize = 10 * 1024 * 1024;
const maxUploadSize = 220 * 1024;
const maxSide = 1000;

async function supportedImage(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const prefix = (...values: number[]) =>
    values.every((value, index) => bytes[index] === value);
  return (
    prefix(0xff, 0xd8, 0xff) ||
    prefix(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ||
    (prefix(0x52, 0x49, 0x46, 0x46) &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP")
  );
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () =>
      reject(new Error("Не удалось прочитать фото. Выберите файл ещё раз."));
    reader.readAsDataURL(blob);
  });
}

export async function prepareProductPhoto(file: File, signal: AbortSignal) {
  if (file.size > maxFileSize)
    throw new Error("Файл больше 10 МБ. Выберите фото меньшего размера.");
  if (!(await supportedImage(file)))
    throw new Error("Выберите фото в формате JPEG, PNG или WebP.");
  signal.throwIfAborted();
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error("Не удалось открыть изображение. Выберите другой файл.");
    }
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!longest || !context)
      throw new Error("Не удалось подготовить фото. Попробуйте другой файл.");
    let side = Math.min(longest, maxSide);
    let type = "image/webp";
    while (true) {
      signal.throwIfAborted();
      canvas.width = Math.max(
        1,
        Math.round((image.naturalWidth * side) / longest),
      );
      canvas.height = Math.max(
        1,
        Math.round((image.naturalHeight * side) / longest),
      );
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, type, 0.82),
      );
      signal.throwIfAborted();
      if (!blob || !["image/webp", "image/png"].includes(blob.type))
        throw new Error(
          "Браузер не смог подготовить фото. Попробуйте другой браузер.",
        );
      if (blob.size <= maxUploadSize) return await dataUrl(blob);
      if (side <= 128)
        throw new Error(
          "Не удалось уменьшить фото до 220 КБ. Выберите другой файл.",
        );
      // Safari can return PNG when a WebP encoder is unavailable.
      type = blob.type;
      side = Math.max(128, Math.floor(side * 0.75));
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
