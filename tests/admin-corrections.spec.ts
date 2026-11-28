import "dotenv/config";
import { test, expect } from "@playwright/test";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { hashPassword } from "better-auth/crypto";
import { db } from "../src/server/db";

if (!process.env.INVENTORY_DATABASE_URL?.includes("inventory_test"))
  throw Error("Isolated test database required");
const prefix = "fix-ui-" + randomUUID().slice(0, 8),
  password = randomBytes(20).toString("base64url");
const shots = ".impeccable/review/admin-corrections";
let itemId: string, toolId: string, tag: string, categoryId: string;

test.beforeAll(async () => {
  await mkdir(shots, { recursive: true });
  const hashed = await hashPassword(password);
  for (const role of ["ADMIN", "WAREHOUSE"]) {
    const id = prefix + role.toLowerCase();
    await db.user.create({
      data: {
        id,
        username: id,
        name: "Petugas uji koreksi",
        email: id + "@test.invalid",
        role,
        mustChangePassword: false,
        accounts: {
          create: {
            id,
            accountId: id,
            providerId: "credential",
            password: hashed,
          },
        },
      },
    });
  }
  const rack = await db.master.create({
    data: { kind: "location", code: prefix, name: "Rak komponen A1" },
  });
  const cat = await db.master.create({
    data: { kind: "category", code: prefix, name: "Komponen IoT" },
  });
  const newCat = await db.master.create({
    data: {
      kind: "category",
      code: prefix + "-new",
      name: "Elektronik prototipe",
    },
  });
  categoryId = newCat.id;
  const unit = await db.master.findUniqueOrThrow({
    where: { kind_code: { kind: "unit", code: "PCS" } },
  });
  const consumable = await db.master.findUniqueOrThrow({
    where: { kind_code: { kind: "type", code: "CONSUMABLE" } },
  });
  const equipment = await db.master.findUniqueOrThrow({
    where: { kind_code: { kind: "type", code: "EQUIPMENT" } },
  });
  const item = await db.item.create({
    data: {
      sku: prefix + "-PCB",
      name: "PCB prototipe IoT",
      typeId: consumable.id,
      tracking: "quantity",
      categoryId: cat.id,
      unitId: unit.id,
      locationId: rack.id,
      balances: { create: { locationId: rack.id, onHand: 10 } },
    },
  });
  itemId = item.id;
  const tool = await db.item.create({
    data: {
      sku: prefix + "-TOOL",
      name: "Obeng presisi",
      typeId: equipment.id,
      tracking: "serialized",
      categoryId: cat.id,
      unitId: unit.id,
      locationId: rack.id,
    },
  });
  toolId = tool.id;
  tag = "MTC-" + prefix.toUpperCase() + "-001";
  await db.asset.create({
    data: { itemId: tool.id, tag, locationId: rack.id },
  });
});
test.afterAll(async () => {
  await db.$disconnect();
});

test("admin corrects category and quantity, then confirms archive; warehouse has no shortcut", async ({
  browser,
}) => {
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-forwarded-for": "192.0.2.91" },
  });
  try {
    const auth = await context.request.post("/api/auth/sign-in/username", {
      data: { username: prefix + "admin", password },
    });
    expect(auth.ok()).toBe(true);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto(`/admin/items/${itemId}`);
    await page
      .getByRole("link", { name: "Koreksi Admin", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Koreksi Admin", exact: true }),
    ).toBeVisible();
    await page.getByLabel(/^Jumlah akhir/).fill("12");
    await page
      .getByLabel(/^Alasan penyesuaian/)
      .fill("Jumlah terinput kurang dua buah");
    await page
      .getByRole("button", { name: "Simpan penyesuaian", exact: true })
      .click();
    await expect(page.getByText(/Saldo saat ini: 12 Pcs/)).toBeVisible();
    await page.locator(".page-loading").waitFor({ state: "hidden" });
    await page.screenshot({ path: shots + "/desktop.png", fullPage: true });
    await page
      .getByRole("link", { name: "Edit detail & kategori", exact: true })
      .click();
    await page.getByLabel(/^Kategori/).selectOption(categoryId);
    await page
      .getByLabel(/^Alasan koreksi/)
      .fill("Kategori input awal tidak sesuai");
    await page.getByRole("button", { name: "Simpan", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await db.item.findUniqueOrThrow({ where: { id: itemId } }))
            .categoryId,
      )
      .toBe(categoryId);
    await page.goto(`/admin/items/${itemId}/correct`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByText("Hapus barang salah input", { exact: true }).click();
    await page.getByLabel(/^Ketik SKU/).fill("salah");
    await page
      .getByLabel(/^Alasan penghapusan/)
      .fill("Barang ganda dimasukkan tidak sengaja");
    await page
      .getByRole("button", { name: "Hapus dari katalog aktif", exact: true })
      .click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Ketik kode SKU" }),
    ).toBeVisible();
    await page
      .getByLabel(/^Ketik SKU/)
      .fill((await db.item.findUniqueOrThrow({ where: { id: itemId } })).sku);
    await page.locator("h1").scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: shots + "/mobile.png", fullPage: true });
    await page
      .getByRole("button", { name: "Hapus dari katalog aktif", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Barang sudah diarsipkan" }),
    ).toBeVisible();
    expect(
      (
        await db.balance.findFirstOrThrow({ where: { itemId } })
      ).onHand.toString(),
    ).toBe("0");
    await page.goto("/admin/items?q=" + prefix + "-PCB");
    await expect(
      page.getByRole("link", { name: /PCB prototipe IoT/ }),
    ).toHaveCount(0);
    await page.goto("/admin/items?archived=1&q=" + prefix + "-PCB");
    await expect(
      page.getByRole("link", { name: /PCB prototipe IoT/ }).first(),
    ).toBeVisible();
  } finally {
    await context.close();
  }
  const warehouse = await browser.newContext({
    extraHTTPHeaders: { "x-forwarded-for": "192.0.2.92" },
  });
  try {
    expect(
      (
        await warehouse.request.post("/api/auth/sign-in/username", {
          data: { username: prefix + "warehouse", password },
        })
      ).ok(),
    ).toBe(true);
    const page = await warehouse.newPage();
    await page.goto(`/admin/items/${toolId}`);
    await expect(
      page.getByRole("link", { name: "Koreksi Admin", exact: true }),
    ).toHaveCount(0);
    expect((await page.goto(`/admin/items/${toolId}/correct`))?.status()).toBe(
      404,
    );
  } finally {
    await warehouse.close();
  }
});

test("serialized correction cancels individual tag without quantity balance and hides old QR", async ({
  browser,
}) => {
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-forwarded-for": "192.0.2.93" },
  });
  try {
    expect(
      (
        await context.request.post("/api/auth/sign-in/username", {
          data: { username: prefix + "admin", password },
        })
      ).ok(),
    ).toBe(true);
    const page = await context.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/admin/items/${toolId}/correct`);
    await page
      .getByLabel(/^Unit yang salah input/)
      .fill(tag + " · Rak komponen A1");
    await page
      .getByLabel(/^Alasan pembatalan unit/)
      .fill("Tag unit tercatat dua kali saat input");
    await page
      .getByRole("button", { name: "Batalkan unit salah input", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await db.asset.findUniqueOrThrow({ where: { tag } })).availability,
      )
      .toBe("voided");
    expect(await db.balance.count({ where: { itemId: toolId } })).toBe(0);
    const scan = await context.request.get(
      "/scan?q=" + encodeURIComponent(tag),
      { maxRedirects: 0 },
    );
    expect(scan.headers().location).toBe("/admin/items?scan=missing");
    await page.goto("/admin/labels?type=ASSET&q=" + encodeURIComponent(tag));
    await expect(page.getByText(tag, { exact: true })).toHaveCount(0);
    await page.goto(`/admin/items/${toolId}/correct`);
    await page.locator(".page-loading").waitFor({ state: "hidden" });
    await page.screenshot({
      path: shots + "/units-mobile.png",
      fullPage: true,
    });
  } finally {
    await context.close();
  }
});
