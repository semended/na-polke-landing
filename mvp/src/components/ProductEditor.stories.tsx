import { useState, type ComponentProps } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ShopFixture } from "../../tests/storyFixtures";
import type { Product } from "../domain";
import { photoUrl } from "../productPhotos";
import { products } from "../products";
import { ProductEditor } from "./ProductEditor";

function EditorExample(props: ComponentProps<typeof ProductEditor>) {
  const [saved, setSaved] = useState<{ product: Product; image?: string }>();
  const [cancelled, setCancelled] = useState(false);
  if (saved || cancelled) {
    return (
      <section className="work-panel">
        <h3>{saved ? "Товар сохранён" : "Редактирование отменено"}</h3>
        {saved && (
          <>
            <p>{saved.product.name}</p>
            {saved.image ? (
              <img src={saved.image} alt={saved.product.name} width="120" />
            ) : (
              <p>Фото пока нет</p>
            )}
          </>
        )}
        <button
          className="btn secondary"
          onClick={() => {
            setSaved(undefined);
            setCancelled(false);
          }}
        >
          Повторить пример
        </button>
      </section>
    );
  }
  return (
    <ProductEditor
      {...props}
      onSaveProduct={async ({ updated, photoUpload }) => {
        const originalImage =
          props.product && photoUrl(props.product.imageId ?? props.product.id);
        setSaved({
          product: updated,
          image:
            photoUpload ?? (updated.photo === null ? undefined : originalImage),
        });
      }}
      onCancel={() => {
        props.onCancel();
        setCancelled(true);
      }}
    />
  );
}

async function samplePhoto() {
  const response = await fetch(photoUrl("maltesers", true));
  if (!response.ok) throw new Error("Не загрузилась фотография для примера.");
  return new File([await response.blob()], "maltesers.webp", {
    type: "image/webp",
  });
}

const meta = {
  title: "Кабинет сотрудника/Редактор товара",
  component: ProductEditor,
  args: { onSaved: fn(), onCancel: fn() },
  render: (args) => <EditorExample {...args} />,
  decorators: [
    (Story) => (
      <ShopFixture overrides={{ session: "staff" }}>
        <Story />
      </ShopFixture>
    ),
  ],
} satisfies Meta<typeof ProductEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NewProduct: Story = {
  name: "Создание товара с фото",
  play: async ({ args, canvas, userEvent }) => {
    const name = "Шоколадное драже";
    await userEvent.type(canvas.getByLabelText("Название"), name);
    await userEvent.type(canvas.getByLabelText("Фасовка"), "100 г");
    await userEvent.type(canvas.getByLabelText("Цена, ₽"), "150");
    await userEvent.upload(
      canvas.getByLabelText("Файл фото товара"),
      await samplePhoto(),
    );
    await canvas.findByRole("img", { name: "Предпросмотр нового фото" });
    await userEvent.click(
      canvas.getByRole("button", { name: "Сохранить товар" }),
    );
    await canvas.findByRole("heading", { name: "Товар сохранён" });
    const image = await canvas.findByRole("img", { name });
    await waitFor(() =>
      expect((image as HTMLImageElement).naturalWidth).toBeGreaterThan(0),
    );
    await expect(image).toHaveAttribute(
      "src",
      expect.stringMatching(/^data:image\/(webp|png);base64,/),
    );
    await expect(args.onSaved).toHaveBeenCalledWith(name);
  },
};

export const Editing: Story = {
  name: "Редактирование и отмена",
  args: { product: products[0] },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByLabelText("Название")).toHaveValue(
      "Haribo Phantasia",
    );
    await userEvent.click(canvas.getByRole("button", { name: "Отмена" }));
    await canvas.findByRole("heading", { name: "Редактирование отменено" });
    await expect(args.onCancel).toHaveBeenCalledOnce();
  },
};

export const ReplacingPhoto: Story = {
  name: "Замена фотографии",
  args: { product: products[0] },
  play: async ({ canvas, userEvent }) => {
    const name = "Haribo Phantasia";
    const original = canvas.getByRole("img", { name }).getAttribute("src");
    await userEvent.upload(
      canvas.getByLabelText("Файл фото товара"),
      await samplePhoto(),
    );
    const preview = await canvas.findByRole("img", {
      name: "Предпросмотр нового фото",
    });
    const selected = preview.getAttribute("src");
    await expect(selected).toMatch(/^data:image\/(webp|png);base64,/);
    await userEvent.click(
      canvas.getByRole("button", { name: "Сохранить товар" }),
    );
    await canvas.findByRole("heading", { name: "Товар сохранён" });
    const result = canvas.getByRole("img", { name });
    await expect(result).toHaveAttribute("src", selected);
    await expect(result).not.toHaveAttribute("src", original);
  },
};

export const RemovingPhoto: Story = {
  name: "Удаление фотографии",
  args: { product: products[0] },
  play: async ({ canvas, userEvent }) => {
    const name = "Haribo Phantasia";
    await expect(canvas.getByRole("img", { name })).toBeVisible();
    const remove = () =>
      userEvent.click(canvas.getByRole("button", { name: "Удалить фото" }));
    await remove();
    await userEvent.click(
      canvas.getByRole("button", { name: "Отменить изменение фото" }),
    );
    await expect(canvas.getByRole("img", { name })).toBeVisible();
    await remove();
    await userEvent.click(
      canvas.getByRole("button", { name: "Сохранить товар" }),
    );
    await canvas.findByRole("heading", { name: "Товар сохранён" });
    await expect(canvas.getByText("Фото пока нет")).toBeVisible();
    await expect(canvas.queryByRole("img", { name })).toBeNull();
  },
};
