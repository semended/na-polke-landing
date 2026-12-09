import { expect, test, type Page } from "@playwright/test";

test("Гость оформляет заказ, сотрудник открывает его из своего кабинета", async ({
  page,
  browser,
  baseURL,
}) => {
  const product = "Haribo Phantasia";
  const customer = "Тестовый покупатель";
  const comment = "Самовывоз после шести";
  await page.goto("./");
  await page.getByRole("textbox", { name: /поиск/i }).fill(product);
  await page.getByRole("link", { name: product, exact: true }).click();
  await page
    .getByRole("button", { name: "Добавить " + product + " в корзину" })
    .click();
  await page
    .getByRole("link", { name: /^корзина/i })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Увеличить количество " + product })
    .click();
  await expect(page.getByTestId("quantity-value")).toHaveText("2");
  await page.getByRole("link", { name: /к оформлению/i }).click();
  await page.getByLabel("Имя", { exact: true }).fill(customer);
  await page.getByLabel("Телефон", { exact: true }).fill("+7 900 000-00-00");
  await page.getByLabel("Комментарий", { exact: true }).fill(comment);
  const [submission] = await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/orders") &&
        response.request().method() === "POST",
    ),
    page
      .getByRole("button", { name: /оформить заказ|отправить заявку/i })
      .click(),
  ]);
  expect(submission.status()).toBe(201);
  const { id } = await submission.json();
  expect(typeof id).toBe("string");
  expect(id.length).toBeGreaterThan(0);
  await expect(
    page.getByRole("heading", { name: "Заказ получен" }),
  ).toBeVisible();
  const receiptURL = page.url();
  expect(decodeURIComponent(new URL(receiptURL).hash)).toBe("#/orders/" + id);

  async function checkReceipt(view: Page) {
    const receipt = view.locator("main");
    await expect(receipt).toContainText(customer);
    await expect(receipt).toContainText(comment);
    await expect(receipt).toContainText(/458\s*₽/);
    const item = receipt.getByTestId("order-item").filter({ hasText: product });
    await expect(item.getByTestId("quantity-value")).toHaveText("2");
  }
  await checkReceipt(page);

  const employeeContext = await browser.newContext({ baseURL });
  try {
    const employee = await employeeContext.newPage();
    await employee.goto("./");
    await employee.getByRole("link", { name: "Вход для сотрудника" }).click();
    await employee
      .getByLabel(/пароль/i)
      .fill(process.env.TEST_STAFF_PASSWORD || "stage4-test-staff");
    await employee.getByRole("button", { name: "Войти как сотрудник" }).click();
    await expect(
      employee.getByRole("heading", { name: "Кабинет сотрудника" }),
    ).toBeVisible();
    await employee
      .getByRole("link")
      .filter({ hasText: String(id) })
      .click();
    await expect(employee).toHaveURL(receiptURL);
    await checkReceipt(employee);
  } finally {
    await employeeContext.close();
  }
});
