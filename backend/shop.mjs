import { createHash, randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { isDeepStrictEqual } from "node:util";
import { canBuy, normalizePhone, validateCheckout } from "../mvp/src/domain.ts";
import { categories } from "../mvp/src/products.ts";
import { photoHashPattern, maxPhotoBytes, photoMime } from "./photos.mjs";

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export async function productById(db, id) {
  const [row] = await db.rows(
    "SELECT data FROM na_polke.products WHERE id=$1",
    [id],
  );
  return row?.data;
}

const shortText = (value, limit) =>
  typeof value === "string" && value.length <= limit;

async function savePhoto(db, upload) {
  const match =
    typeof upload === "string" &&
    /^data:(image\/(?:webp|png));base64,/.exec(upload);
  if (!match) fail(400, "Выберите фото в формате WebP или PNG.");
  const encoded = upload.slice(match[0].length);
  if (encoded.length > 4 * Math.ceil(maxPhotoBytes / 3))
    fail(413, "Размер фото превышает 220 КиБ.");
  const data = Buffer.from(encoded, "base64");
  if (data.length > maxPhotoBytes) fail(413, "Размер фото превышает 220 КиБ.");
  if (data.toString("base64") !== encoded || photoMime(data) !== match[1])
    fail(400, "Файл фотографии повреждён или имеет другой формат.");
  const hash = createHash("sha256").update(data).digest("hex");
  await db.rows(
    "INSERT INTO na_polke.product_photos(hash,data) VALUES ($1,$2) ON CONFLICT (hash) DO NOTHING",
    [hash, data],
  );
  return hash;
}

export async function saveProduct(db, input, id, original) {
  const p = input ?? {};
  if (
    typeof p.id !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,95}$/.test(p.id) ||
    Object.hasOwn(Object.prototype, p.id) ||
    (id && p.id !== id) ||
    (p.imageId !== undefined &&
      (typeof p.imageId !== "string" ||
        !/^[a-z0-9][a-z0-9-]{0,95}$/.test(p.imageId))) ||
    (p.photo !== undefined &&
      p.photo !== null &&
      (typeof p.photo !== "string" || !photoHashPattern.test(p.photo))) ||
    !shortText(p.name, 120) ||
    !p.name.trim() ||
    !shortText(p.size, 60) ||
    !p.size.trim() ||
    !categories.slice(1).includes(p.category) ||
    !Number.isSafeInteger(p.price) ||
    p.price < 1 ||
    p.price > 10000000 ||
    !shortText(p.flavor, 120) ||
    !shortText(p.description, 1000) ||
    !["cream", "green", "blue", "pink", "yellow", "lilac"].includes(p.tone) ||
    ["archived", "available"].some(
      (k) => p[k] !== undefined && typeof p[k] !== "boolean",
    )
  ) {
    fail(400, "Проверьте название, цену и параметры товара.");
  }
  const [row] = await db.rows(
    "SELECT data FROM na_polke.products WHERE id=$1 FOR UPDATE",
    [p.id],
  );
  const current = row?.data;
  if (id && !current) fail(404, "Товар не найден.");
  if (!id && current) fail(409, "Товар с таким номером уже существует.");
  if (original && !isDeepStrictEqual(current, original))
    fail(409, "Карточка изменилась. Откройте её заново.");
  const product = {
    id: p.id,
    name: p.name.trim(),
    category: p.category,
    size: p.size.trim(),
    price: p.price,
    flavor: p.flavor.trim(),
    description: p.description.trim(),
    tone: p.tone,
    available: p.available ?? true,
    archived: p.archived ?? false,
  };
  const imageId = p.imageId ?? current?.imageId;
  if (imageId !== undefined) product.imageId = imageId;
  if (p.photoUpload !== undefined) {
    product.photo = await savePhoto(db, p.photoUpload);
  } else if (p.photo !== undefined) {
    if (p.photo !== null && p.photo !== current?.photo) {
      const rows = await db.rows(
        "SELECT 1 FROM na_polke.product_photos WHERE hash=$1",
        [p.photo],
      );
      if (!rows.length) fail(400, "Фото не найдено. Выберите файл ещё раз.");
    }
    product.photo = p.photo;
  } else if (current?.photo !== undefined) {
    product.photo = current.photo;
  }
  if (id)
    await db.rows("UPDATE na_polke.products SET data=$2::text::jsonb WHERE id=$1", [
      id,
      JSON.stringify(product),
    ]);
  else
    await db.rows("INSERT INTO na_polke.products (id,data) VALUES ($1,$2::text::jsonb)", [
      p.id,
      JSON.stringify(product),
    ]);
  return product;
}

export async function createOrder(db, session, body, key) {
  const customer = body?.customer;
  if (
    !customer ||
    !["name", "phone", "comment"].every(
      (k) => typeof customer[k] === "string",
    ) ||
    Object.keys(validateCheckout(customer)).length
  )
    fail(400, "Проверьте контактные данные.");
  if (
    !Array.isArray(body.items) ||
    !body.items.length ||
    body.items.length > 200
  )
    fail(400, "Проверьте состав корзины.");
  if (key && !/^[\w-]{1,100}$/.test(key)) fail(400, "Неверный номер запроса.");
  return db.transaction(async (tx) => {
    if (key) {
      await tx.rows("SELECT pg_advisory_xact_lock(hashtext($1))", [
        session.owner + key,
      ]);
      const [previous] = await tx.rows(
        "SELECT data FROM na_polke.orders WHERE owner=$1 AND request_key=$2",
        [session.owner, key],
      );
      if (previous) return previous.data;
    }
    const seen = new Set();
    const items = [];
    for (const line of body.items) {
      if (
        !line ||
        typeof line.id !== "string" ||
        seen.has(line.id) ||
        !Number.isInteger(line.quantity) ||
        line.quantity < 1 ||
        line.quantity > 99 ||
        !Number.isSafeInteger(line.price)
      )
        fail(400, "Проверьте количество и цену товаров.");
      seen.add(line.id);
      const [row] = await tx.rows(
        "SELECT data FROM na_polke.products WHERE id=$1 FOR SHARE",
        [line.id],
      );
      const product = row?.data;
      if (!product || !canBuy(product) || product.price !== line.price)
        fail(409, "Цена или наличие изменились. Проверьте корзину.");
      items.push({ product, quantity: line.quantity });
    }
    const order = {
      id: "IMP-" + randomUUID().toUpperCase(),
      createdAt: new Date().toISOString(),
      owner: session.profile,
      customer: {
        name: customer.name.trim(),
        phone: normalizePhone(customer.phone),
        comment: customer.comment.trim(),
      },
      items,
      total: items.reduce(
        (sum, item) => sum + item.quantity * item.product.price,
        0,
      ),
    };
    await tx.rows(
      "INSERT INTO na_polke.orders (id,owner,request_key,data) VALUES ($1,$2,$3,$4::text::jsonb)",
      [order.id, session.owner, key ?? null, JSON.stringify(order)],
    );
    return order;
  });
}
