import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { prepareProductPhoto } from "../prepareProductPhoto";
import { ProductPhotoField } from "./ProductPhotoField";

vi.mock("../prepareProductPhoto", () => ({ prepareProductPhoto: vi.fn() }));

it("отмена во время подготовки отбрасывает поздний результат", async () => {
  let complete!: (data: string) => void;
  const pending = new Promise<string>((resolve) => {
    complete = resolve;
  });
  vi.mocked(prepareProductPhoto).mockReturnValueOnce(pending);
  const onChange = vi.fn(),
    onBlocked = vi.fn();
  render(
    <ProductPhotoField
      value={undefined}
      disabled={false}
      onChange={onChange}
      onBlocked={onBlocked}
    />,
  );
  fireEvent.change(screen.getByLabelText("Файл фото товара"), {
    target: { files: [new File(["sample"], "sample.jpg")] },
  });
  expect(screen.getByRole("status")).toHaveTextContent("Подготавливаем");
  expect(onBlocked).toHaveBeenLastCalledWith(true);
  fireEvent.click(
    screen.getByRole("button", { name: "Отменить изменение фото" }),
  );
  expect(vi.mocked(prepareProductPhoto).mock.calls[0][1].aborted).toBe(true);
  await act(async () => complete("data:image/webp;base64,YQ=="));
  expect(onChange.mock.calls).toEqual([[undefined]]);
  expect(onBlocked).toHaveBeenLastCalledWith(false);
});
