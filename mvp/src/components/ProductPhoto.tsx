import { useEffect, useState } from "react";
import type { Product } from "../domain";
import { fetchProductPhoto } from "../api";
import { photoSizes, photoUrl } from "../productPhotos";

type Props = {
  product: Pick<Product, "id" | "name" | "imageId" | "photo">;
  sizes?: string;
  eager?: boolean;
  className?: string;
};

export function ProductPhoto({
  product,
  sizes = "(max-width: 550px) 90vw, 360px",
  eager = false,
  className,
}: Props) {
  const id = product.imageId ?? product.id;
  const size = photoSizes.get(id);
  const [failedId, setFailedId] = useState<string>();
  if (product.photo) {
    return (
      <UploadedPhoto
        key={product.photo}
        hash={product.photo}
        name={product.name}
        className={className}
      />
    );
  }
  if (product.photo === null || !size || failedId === id)
    return <span className="photo-placeholder">Фото пока нет</span>;

  const [width, height] = size;
  return (
    <img
      className={className}
      src={photoUrl(id)}
      srcSet={`${photoUrl(id, true)} ${Math.ceil(width / 2)}w, ${photoUrl(id)} ${width}w`}
      sizes={sizes}
      alt={product.name}
      width={width}
      height={height}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailedId(id)}
    />
  );
}

function UploadedPhoto({
  hash,
  name,
  className,
}: {
  hash: string;
  name: string;
  className?: string;
}) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    fetchProductPhoto(hash, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [hash]);
  if (failed) return <span className="photo-placeholder">Фото недоступно</span>;
  if (!src) return <span className="photo-placeholder">Загрузка фото…</span>;
  return (
    <img
      className={className}
      src={src}
      alt={name}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
