import { expect, test, type Page } from "@playwright/test";

async function addHaribo(page: Page) {
  await page.getByRole("textbox", { name: /поиск/i }).fill("Haribo");
  await page
    .getByRole("link", { name: "Haribo Phantasia", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Haribo Phantasia", level: 1 }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Добавить Haribo Phantasia в корзину" })
    .click();
  await page.getByRole("link", { name: /^корзина/i }).click();
  await page
    .getByRole("button", { name: /увеличить количество Haribo/i })
    .click();
  await expect(page.getByTestId("quantity-value")).toHaveText("2");
  await expect(page.locator(".total")).toContainText(/458\s*₽/);
}

async function placeOrder(page: Page, name: string) {
  await page.getByRole("link", { name: /к оформлению/i }).click();
  await page.getByLabel("Имя", { exact: true }).fill(name);
  await page.getByLabel("Телефон", { exact: true }).fill("+7 900 000-00-00");
  await page.getByRole("button", { name: "Оформить заказ" }).click();
  await expect(
    page.getByRole("heading", { name: "Заказ получен" }),
  ).toBeVisible();
  await expect(page.locator("main")).toContainText(name);
  return page.url();
}

async function openProfile(page: Page) {
  await page.getByRole("link", { name: /^Профиль/ }).click();
}

for (const width of [375, 1440]) {
  test(`покупка с главной страницы при ширине ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("./");
    await expect(page).toHaveURL(/\/na-polke-landing\/mvp\/#\/catalog$/);
    await addHaribo(page);
    await page.reload();
    await expect(page.getByTestId("quantity-value")).toHaveText("2");
    await expect(page.locator(".total")).toContainText(/458\s*₽/);

    const guestOrder = await placeOrder(page, "Демо Гость");
    const guestNumber = new URL(guestOrder).hash.split("/").at(-1) ?? "";
    expect(guestNumber).toMatch(/^IMP-/);
    await page.goto("./");
    await page.getByRole("link", { name: "Вход для сотрудника" }).click();
    await page.getByLabel("Пароль").fill("stage4-test-staff");
    await page.getByRole("button", { name: "Войти как сотрудник" }).click();
    await expect(
      page.getByRole("heading", { name: "Кабинет сотрудника" }),
    ).toBeVisible();
    await page.getByRole("link", { name: new RegExp(guestNumber) }).click();
    await expect(page).toHaveURL(guestOrder);
    await expect(page.locator("main")).toContainText("Демо Гость");
    await expect(page.locator("main")).toContainText(/458\s*₽/);

    await openProfile(page);
    await page.getByLabel("Пароль").fill("stage4-test-anna");
    await page.getByRole("button", { name: "Войти как Анна" }).click();
    await expect(page).toHaveURL(/#\/orders$/);
    await page
      .getByRole("link", { name: "Каталог", exact: true })
      .first()
      .click();
    await expect(
      page.getByRole("link", { name: "Профиль · Анна" }),
    ).toBeVisible();
    await addHaribo(page);
    const annaOrder = await placeOrder(page, "Демо Анна");
    await page
      .locator("header")
      .getByRole("link", { name: "Мои заказы" })
      .click();
    await expect(page.locator("main")).not.toContainText(guestNumber);
    await page
      .getByRole("link", {
        name: new RegExp(new URL(annaOrder).hash.split("/").at(-1)!),
      })
      .click();
    await expect(page).toHaveURL(annaOrder);

    await openProfile(page);
    await page.getByLabel("Пароль").fill("stage4-test-ivan");
    await page.getByRole("button", { name: "Войти как Иван" }).click();
    await expect(
      page.getByRole("link", { name: "Профиль · Иван" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/#\/orders$/);
    await page.goto(annaOrder);
    await expect(
      page.getByRole("heading", { name: "Заказ не найден" }),
    ).toBeVisible();
    await page.reload();
    await expect(page.locator("main")).not.toContainText("Демо Анна");
  });
}

test("количество и сумма в корзине обновляются прямо с витрины", async ({
  page,
}) => {
  await page.goto("./");
  const card = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "Haribo Phantasia", exact: true }),
  });
  const add = card.getByRole("button", {
    name: "Добавить Haribo Phantasia в корзину",
  });
  const decrease = card.getByRole("button", {
    name: "Уменьшить количество Haribo Phantasia",
  });
  const cart = page.locator("header").getByRole("link", { name: /^Корзина/ });
  await add.click();
  await expect(cart).toHaveAccessibleName(/1 шт.*229\s*₽/);
  await add.click();
  await expect(cart).toHaveAccessibleName(/2 шт.*458\s*₽/);
  await decrease.click();
  await expect(cart).toHaveAccessibleName(/1 шт.*229\s*₽/);
  await page.reload();
  await expect(decrease).toBeVisible();
  await decrease.click();
  await expect(decrease).toHaveCount(0);
  await cart.click();
  await expect(
    page.getByRole("heading", { name: "В корзине пока пусто" }),
  ).toBeVisible();
});

test.describe("витрина без JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("корневая страница открывает доступный без скриптов каталог", async ({
    page,
  }) => {
    await page.goto("./");
    await page.getByRole("link", { name: "статическом каталоге" }).click();
    await expect(page).toHaveURL(/about\.html#selection$/);
    const products = page.locator("#selection article");
    await expect(products).toHaveCount(6);
    await products.first().locator("summary").click();
    await expect(products.first().locator("details p")).toBeVisible();
  });
});

test("длинное русское название помещается при ширине 320 px", async ({
  page,
}) => {
  const name =
    "Мармелад с чёрной смородиной и северными лесными ягодами в большой подарочной упаковке";
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("./");
  await page.getByRole("link", { name: "Вход для сотрудника" }).click();
  await page.getByLabel("Пароль").fill("stage4-test-staff");
  await page.getByRole("button", { name: "Войти как сотрудник" }).click();
  await page.getByRole("button", { name: "Добавить товар" }).click();
  await page.getByLabel("Название").fill(name);
  await page.getByLabel("Категория").selectOption({ label: "Мармелад" });
  await page.getByLabel("Фасовка").fill("120 г");
  await page.getByLabel(/цена/i).fill("187");
  await page.getByLabel("Вкус").fill("Смородина");
  await page.getByLabel("Описание").fill("Товар для проверки каталога.");
  await page.getByRole("button", { name: "Сохранить товар" }).click();
  await expect(
    page.getByRole("button", { name: "Редактировать " + name }),
  ).toBeVisible();
  const hasOverflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  expect(await hasOverflow()).toBe(false);
  await page
    .getByRole("link", { name: "Каталог", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Каталог товаров" }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: /поиск/i }).fill(name);
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  expect(await hasOverflow()).toBe(false);
  const href = await page
    .getByRole("link", { name, exact: true })
    .getAttribute("href");
  if (!href) throw new Error("У карточки отсутствует ссылка.");
  const id = new URL(href, page.url()).hash.split("/").pop();
  const token = await page.evaluate(() =>
    sessionStorage.getItem("na-polke:api-token"),
  );
  expect(
    (
      await page.request.delete("/api/products/" + id, {
        headers: { Authorization: "Bearer " + token },
      })
    ).status(),
  ).toBe(204);
});

test("сборка Storybook открывает карточку товара по ссылке", async ({
  page,
}) => {
  const response = await page.request.get("./storybook/index.json");
  expect(response.ok()).toBe(true);
  const { entries } = await response.json();
  const story = Object.values<{ id: string; name: string; title: string }>(
    entries,
  ).find(
    ({ name, title }) =>
      name === "В наличии" && title === "Каталог/Карточка товара",
  );
  if (!story) throw new Error("В сборке нет сторис карточки товара");
  await page.goto("./storybook/iframe.html?id=" + story.id);
  await expect(
    page.getByRole("heading", { name: "Haribo Phantasia" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Haribo Phantasia" }),
  ).toHaveJSProperty("complete", true);
});

test("200 товаров, поиск по всему каталогу и покупка новинок", async ({
  page,
}) => {
  await page.goto("./");
  const cards = page.getByRole("article");
  const more = page.getByRole("button", { name: /показать ещё/i });
  const productNames = () => cards.getByRole("heading").allTextContents();

  await expect(cards).toHaveCount(24);
  const firstPage = new Set(await productNames());
  for (let shown = 24; shown < 200; shown += 24) {
    await more.click();
    await expect(cards).toHaveCount(Math.min(shown + 24, 200));
  }
  await expect(more).toBeHidden();
  const allNames = new Set(await productNames());
  expect(allNames.size).toBe(200);

  const categories = ["Шоколад", "Мармелад", "Газировка", "Драже"];
  const categorized = new Set<string>();
  let lateProduct = "";
  for (const category of categories) {
    const categoryName = new RegExp("^" + category + "(?:\\s*\\(?\\d+\\)?)?$");
    const filter = page
      .getByRole("button", { name: categoryName })
      .or(page.getByRole("link", { name: categoryName }))
      .or(page.getByRole("radio", { name: categoryName }));
    await filter.click();
    await expect(cards).toHaveCount(24);
    await more.click();
    await expect(cards).toHaveCount(48);
    await more.click();
    await expect(cards).toHaveCount(50);
    await expect(more).toBeHidden();
    for (const name of await productNames()) {
      expect(categorized.has(name), name).toBe(false);
      categorized.add(name);
    }
    const sample = cards.last();
    const image = sample.locator("img").first();
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        image.evaluate(
          (node: HTMLImageElement) =>
            node.complete &&
            node.naturalWidth > 0 &&
            node.naturalHeight > 0 &&
            new URL(node.currentSrc).origin === location.origin,
        ),
      )
      .toBe(true);
    const available = cards.filter({
      has: page.getByRole("button", {
        name: /добавить.*в корзину/i,
        disabled: false,
      }),
    });
    const lastAvailable = await available
      .getByRole("heading")
      .allTextContents();
    const candidate = lastAvailable
      .reverse()
      .find((name) => !firstPage.has(name) && !/Fanta Lemon/i.test(name));
    if (candidate) lateProduct = candidate;
  }
  expect(categorized).toEqual(allNames);
  expect(
    lateProduct,
    "В выборке есть доступный товар за пределами первых 24",
  ).toBeTruthy();

  await page.goto("./");
  const search = page.getByRole("textbox", { name: /поиск/i });
  function rubles(text: string) {
    const match = text.match(/([\d\u00a0\u202f ]+)\s*₽/);
    if (!match)
      throw new Error("На витрине отсутствует цена в рублях: " + text);
    return Number(match[1].replace(/\s/g, ""));
  }
  let total = 0;
  let firstPrice = 0;
  const names: string[] = [];
  for (const query of [lateProduct, "Fanta Lemon"]) {
    await search.fill(query);
    const card = cards
      .filter({
        has: page.getByRole("heading", {
          name: query,
          exact: query === lateProduct,
        }),
      })
      .first();
    const name = await card.getByRole("heading").innerText();
    const price = rubles(await card.innerText());
    expect(price).toBeGreaterThan(0);
    if (!names.length) firstPrice = price;
    names.push(name);
    await card
      .getByRole("button", { name: "Добавить " + name + " в корзину" })
      .click();
    total += price;
  }
  await page
    .locator("header")
    .getByRole("link", { name: /^Корзина/ })
    .click();
  const basketTotal = () => page.locator(".total").innerText().then(rubles);
  await expect.poll(basketTotal).toBe(total);
  await page
    .getByRole("button", { name: "Увеличить количество " + names[0] })
    .click();
  await expect.poll(basketTotal).toBe(total + firstPrice);
  await page.reload();
  await expect.poll(basketTotal).toBe(total + firstPrice);
  for (const name of names) {
    await expect(
      page.getByRole("button", { name: "Уменьшить количество " + name }),
    ).toBeVisible();
  }
});

test("сотрудник управляет фото товара, покупатель видит сохранённое изображение после перезагрузки", async ({
  page,
  browser,
  baseURL,
}) => {
  const name = "Шоколад для проверки фотографии";
  const edit = page.getByRole("button", { name: "Редактировать " + name });
  const save = page.getByRole("button", { name: "Сохранить товар" });
  const buyer = await browser.newPage({ baseURL });
  let id: string | undefined;

  async function upload(button: string, filename: string) {
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: button, exact: true }).click(),
    ]);
    await chooser.setFiles("public/products/" + filename + ".webp");
    await expect(
      page.getByRole("img", { name: "Предпросмотр нового фото" }),
    ).toBeVisible();
  }

  async function expectBuyerPhoto(ratio: number) {
    const image = buyer.getByRole("img", { name, exact: true });
    await expect(image).toBeVisible();
    await expect
      .poll(() =>
        image.evaluate(
          (node: HTMLImageElement) => node.naturalWidth / node.naturalHeight,
        ),
      )
      .toBeCloseTo(ratio, 2);
  }

  try {
    await page.goto("./");
    await page.getByRole("link", { name: "Вход для сотрудника" }).click();
    await page.getByLabel("Пароль").fill("stage4-test-staff");
    await page.getByRole("button", { name: "Войти как сотрудник" }).click();
    await page.getByRole("button", { name: "Добавить товар" }).click();
    await page.getByLabel("Название").fill(name);
    await page.getByLabel("Фасовка").fill("100 г");
    await page.getByLabel("Цена, ₽").fill("150");
    await upload("Выбрать фото", "haribo");

    const [created] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname.endsWith("/products"),
      ),
      save.click(),
    ]);
    expect(created.status()).toBe(201);
    id = (await created.json()).id;
    await expect(edit).toBeVisible();

    await buyer.goto("./");
    await buyer.getByRole("textbox", { name: /поиск/i }).fill(name);
    await expectBuyerPhoto(408 / 554);
    await buyer.getByRole("link", { name, exact: true }).click();
    await buyer.reload();
    await expectBuyerPhoto(408 / 554);

    await edit.click();
    await upload("Заменить фото", "maltesers");
    await save.click();
    await expect(edit).toBeVisible();
    await buyer.reload();
    await expectBuyerPhoto(298 / 347);

    await edit.click();
    await page.getByRole("button", { name: "Удалить фото" }).click();
    await page.getByRole("button", { name: "Отмена", exact: true }).click();
    await expect(edit).toBeVisible();
    await buyer.reload();
    await expectBuyerPhoto(298 / 347);

    await edit.click();
    await page.getByRole("button", { name: "Удалить фото" }).click();
    await save.click();
    await expect(edit).toBeVisible();
    await buyer.reload();
    await expect(
      buyer.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect(
      buyer.getByText("Фото пока нет", { exact: true }),
    ).toBeVisible();
    await expect(buyer.getByRole("img", { name, exact: true })).toHaveCount(0);
  } finally {
    await buyer.close();
    if (id) {
      const token = await page.evaluate(() =>
        sessionStorage.getItem("na-polke:api-token"),
      );
      const cleanup = await page.request.delete("/api/products/" + id, {
        headers: { Authorization: "Bearer " + token },
      });
      expect(cleanup.status()).toBe(204);
    }
  }
});
