import { File as NodeFile } from "node:buffer";
import { afterEach, expect, it, vi } from "vitest";
import { prepareProductPhoto } from "./prepareProductPhoto";

const signal = new AbortController().signal;
const jpeg = () =>
  new NodeFile([Uint8Array.of(255, 216, 255)], "photo.jpg") as unknown as File;

afterEach(() => vi.unstubAllGlobals());

it("отклоняет файл другого формата, даже если у него расширение .jpg", async () => {
  const disguised = new NodeFile(["wrong format"], "photo.jpg", {
    type: "image/jpeg",
  });
  await expect(
    prepareProductPhoto(disguised as unknown as File, signal),
  ).rejects.toThrow("формате JPEG, PNG или WebP");
});

it("отклоняет файл больше 10 МиБ до декодирования", async () => {
  const file = jpeg();
  Object.defineProperty(file, "size", { value: 10 * 1024 * 1024 + 1 });
  await expect(prepareProductPhoto(file, signal)).rejects.toThrow(
    "больше 10 МБ",
  );
});

it("использует настоящий MIME браузера и уменьшает PNG до допустимого размера", async () => {
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", { createObjectURL: () => "blob:test", revokeObjectURL });
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 2400;
      naturalHeight = 1200;
      decode = async () => {};
    },
  );
  const sides: number[][] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    callback,
    type,
  ) {
    sides.push([this.width, this.height]);
    expect(type).toBe(sides.length === 1 ? "image/webp" : "image/png");
    const data = sides.length === 1 ? new Uint8Array(230 * 1024) : "sample";
    callback(new Blob([data], { type: "image/png" }));
  });
  expect(await prepareProductPhoto(jpeg(), signal)).toMatch(
    /^data:image\/png;base64,/,
  );
  expect(sides).toEqual([
    [1000, 500],
    [750, 375],
  ]);
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");
});

it("даёт исправимую ошибку, если содержимое изображения не декодируется", async () => {
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:test",
    revokeObjectURL: vi.fn(),
  });
  vi.stubGlobal(
    "Image",
    class {
      decode = async () => {
        throw new Error("decode failed");
      };
    },
  );
  await expect(prepareProductPhoto(jpeg(), signal)).rejects.toThrow(
    "другой файл",
  );
});
