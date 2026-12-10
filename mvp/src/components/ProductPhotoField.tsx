import { useEffect, useId, useRef, useState } from "react";
import type { Product } from "../domain";
import { photoSizes } from "../productPhotos";
import { prepareProductPhoto } from "../prepareProductPhoto";
import { ProductPhoto } from "./ProductPhoto";

type Props = {
  product?: Product;
  value: string | null | undefined;
  disabled: boolean;
  onChange: (value: string | null | undefined) => void;
  onBlocked: (blocked: boolean) => void;
};

export function ProductPhotoField({
  product,
  value,
  disabled,
  onChange,
  onBlocked,
}: Props) {
  const hint = useId();
  const picker = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const hasSavedPhoto =
    !!product &&
    (product.photo === undefined
      ? photoSizes.has(product.imageId ?? product.id)
      : !!product.photo);
  const hasPhoto = value === undefined ? hasSavedPhoto : value !== null;
  useEffect(() => () => task.current?.abort(), []);

  function reset(next: null | undefined) {
    task.current?.abort();
    setLoading(false);
    setError("");
    onChange(next);
    onBlocked(false);
  }

  async function choose(file: File) {
    task.current?.abort();
    const current = new AbortController();
    task.current = current;
    setError("");
    setLoading(true);
    onBlocked(true);
    try {
      const preview = await prepareProductPhoto(file, current.signal);
      if (!current.signal.aborted) {
        onChange(preview);
        onBlocked(false);
      }
    } catch (reason) {
      if (!current.signal.aborted)
        setError(
          reason instanceof Error
            ? reason.message
            : "Не удалось подготовить фото. Выберите другой файл.",
        );
    } finally {
      if (!current.signal.aborted) setLoading(false);
    }
  }

  return (
    <fieldset className="product-photo-field" disabled={disabled}>
      <legend>Фото товара</legend>
      <div className="editor-photo-layout">
        <div className="editor-photo-preview">
          {typeof value === "string" ? (
            <img src={value} alt="Предпросмотр нового фото" />
          ) : value === undefined && product ? (
            <ProductPhoto product={product} sizes="112px" eager />
          ) : (
            <span className="photo-placeholder">Фото пока нет</span>
          )}
        </div>
        <div className="editor-photo-controls">
          <button
            type="button"
            className="btn secondary"
            onClick={() => picker.current?.click()}
            aria-describedby={error ? hint + " " + hint + "-error" : hint}
          >
            {hasPhoto ? "Заменить фото" : "Выбрать фото"}
          </button>
          <input
            type="file"
            ref={picker}
            hidden
            name="photoFile"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            aria-label="Файл фото товара"
            aria-describedby={error ? hint + " " + hint + "-error" : hint}
            aria-invalid={!!error}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void choose(file);
            }}
          />
          <p id={hint}>JPEG, PNG или WebP, до 10 МБ.</p>
          <div className="editor-photo-actions">
            {hasPhoto && (
              <button
                className="work-link"
                type="button"
                onClick={() => reset(null)}
              >
                Удалить фото
              </button>
            )}
            {(value !== undefined || loading || error) && (
              <button
                className="work-link"
                type="button"
                onClick={() => reset(undefined)}
              >
                Отменить изменение фото
              </button>
            )}
          </div>
        </div>
      </div>
      {loading && <p role="status">Подготавливаем фото…</p>}
      {error && (
        <p role="alert" id={hint + "-error"} className="field-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}
