import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, Prisma } from "../src/server/db";
import { execute } from "../src/server/inventory";

if (!process.env.INVENTORY_DATABASE_URL?.includes("inventory_test"))
  throw Error("Isolated test database required");

test("admin corrections preserve ledger/history, reject stale, reserved, frozen and unauthorized changes, and post retries once", async () => {
  const prefix = "correction-" + randomUUID();
  const actors = await Promise.all(
    ["ADMIN", "WAREHOUSE", "TECHNICIAN", "AUDITOR"].map((role) =>
      db.user.create({
        data: {
          id: prefix + role,
          role,
          name: role,
          email: prefix + role + "@test.invalid",
          mustChangePassword: false,
        },
      }),
    ),
  );
  const [admin, warehouse, tech, auditor] = actors;
  const master = (kind: string, code: string, details = {}) =>
    db.master.create({
      data: { kind, code: prefix + code, name: code, details },
    });
  const rack = await master("location", "rack"),
    other = await master("location", "other"),
    category = await master("category", "category"),
    unit = await master("unit", "pcs", { fractional: false }),
    unit2 = await master("unit", "packs", { fractional: false });
  const types = await db.master.findMany({
    where: {
      kind: "type",
      code: { in: ["CONSUMABLE", "EQUIPMENT", "PRODUCT"] },
    },
  });
  const create = (name: string, tracking = "quantity") =>
    db.item.create({
      data: {
        sku: prefix + name,
        name,
        tracking,
        typeId: types.find(
          (t) =>
            t.code === (tracking === "quantity" ? "CONSUMABLE" : "PRODUCT"),
        )!.id,
        categoryId: category.id,
        unitId: unit.id,
        locationId: rack.id,
      },
    });
  const item = await create("PCB"),
    tool = await create("sensor", "serialized"),
    unused = await create("unused");
  const run = (
    action: string,
    input: unknown,
    actor = admin,
    key = randomUUID(),
  ) => execute(actor, key, action, input) as Promise<{ id: string }>;
  const version = async (id: string) =>
    (await db.item.findUniqueOrThrow({ where: { id } })).version;
  const base = async (id = item.id) => ({
    id,
    version: await version(id),
    reason: "Koreksi salah input awal",
  });
  try {
    const receipt = await run("receipt", {
      purpose: "Saldo pembukaan latihan",
      lines: [{ itemId: item.id, locationId: rack.id, quantity: "10" }],
    });
    await run("post-receipt", { id: receipt.id });
    const draft = await run("receipt", {
      purpose: "Barang belum diposting",
      lines: [{ itemId: item.id, locationId: rack.id, quantity: "1" }],
    });
    await assert.rejects(
      run("admin-adjust-stock", {
        ...(await base()),
        locationId: rack.id,
        target: "7",
        expected: "10",
      }),
      /draft/,
    );
    await run("cancel", { id: draft.id, reason: "Batalkan draft latihan" });
    for (const actor of [warehouse, tech, auditor])
      await assert.rejects(
        run(
          "admin-adjust-stock",
          {
            ...(await base()),
            locationId: rack.id,
            target: "7",
            expected: "10",
          },
          actor,
        ),
        /izin/,
      );
    await assert.rejects(
      run("admin-adjust-stock", {
        ...(await base()),
        locationId: rack.id,
        target: "7.5",
        expected: "10",
      }),
      /bulat/,
    );
    await assert.rejects(
      run("admin-adjust-stock", {
        ...(await base()),
        reason: "x",
        locationId: rack.id,
        target: "7",
        expected: "10",
      }),
      /lima/,
    );
    const adjustment = {
      ...(await base()),
      locationId: rack.id,
      target: "7",
      expected: "10",
    };
    const key = randomUUID();
    await Promise.all([
      run("admin-adjust-stock", adjustment, admin, key),
      run("admin-adjust-stock", adjustment, admin, key),
    ]);
    assert.equal(
      await db.audit.count({
        where: { entityId: item.id, action: "ADMIN_STOCK_ADJUSTED" },
      }),
      1,
    );
    assert.equal(
      (
        await db.balance.findFirstOrThrow({ where: { itemId: item.id } })
      ).onHand.toString(),
      "7",
    );
    assert.equal(
      (
        await db.ledger.aggregate({
          where: { itemId: item.id },
          _sum: { quantity: true },
        })
      )._sum.quantity!.toString(),
      "7",
    );
    await assert.rejects(
      run("admin-adjust-stock", adjustment),
      /Barang berubah/,
    );
    await assert.rejects(
      run("admin-adjust-stock", {
        ...(await base()),
        locationId: rack.id,
        target: "8",
        expected: "10",
      }),
      /Saldo berubah/,
    );
    await db.balance.updateMany({
      where: { itemId: item.id },
      data: { reserved: 1 },
    });
    await assert.rejects(
      run("admin-adjust-stock", {
        ...(await base()),
        locationId: rack.id,
        target: "8",
        expected: "7",
      }),
      /reservasi/,
    );
    await assert.rejects(
      run("admin-archive-item", { ...(await base()), confirmation: item.sku }),
      /reservasi/,
    );
    await db.balance.updateMany({
      where: { itemId: item.id },
      data: { reserved: 0 },
    });
    const frozen = await run("stocktake", {
      locationId: rack.id,
      reason: "Hitung stok latihan",
    });
    await assert.rejects(
      run("admin-adjust-stock", {
        ...(await base()),
        locationId: rack.id,
        target: "8",
        expected: "7",
      }),
      /hitung stok|draft/,
    );
    await run("cancel-stocktake", {
      id: frozen.id,
      reason: "Batalkan hitung latihan",
    });
    const race = { ...(await base()), locationId: rack.id, expected: "7" };
    const outcomes = await Promise.allSettled([
      run("admin-adjust-stock", { ...race, target: "8" }),
      run("admin-adjust-stock", { ...race, target: "9" }),
    ]);
    assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
    const quantity = (
      await db.balance.findFirstOrThrow({ where: { itemId: item.id } })
    ).onHand.toString();
    await run("admin-adjust-stock", {
      ...(await base()),
      locationId: rack.id,
      expected: quantity,
      target: "0",
    });
    await run("admin-adjust-stock", {
      ...(await base()),
      locationId: other.id,
      expected: "0",
      target: "3",
    });
    const edit = {
      ...item,
      photoId: "",
      minStock: "0",
      version: await version(item.id),
      unitId: unit2.id,
      reason: "Satuan dipilih salah",
    };
    await assert.rejects(
      run("item", edit),
      /tidak dapat diganti lewat Edit Barang/,
    );
    await run("item", {
      ...unused,
      photoId: "",
      minStock: "0",
      unitId: unit2.id,
      reason: "Satuan dipilih salah",
    });
    assert.equal(
      (await db.item.findUniqueOrThrow({ where: { id: unused.id } })).unitId,
      unit2.id,
    );
    await assert.rejects(
      run("admin-archive-item", { ...(await base()), confirmation: "wrong" }),
      /SKU/,
    );
    const archive = { ...(await base()), confirmation: item.sku },
      archiveKey = randomUUID();
    await run("admin-archive-item", archive, admin, archiveKey);
    await run("admin-archive-item", archive, admin, archiveKey);
    assert.equal(
      (await db.item.findUniqueOrThrow({ where: { id: item.id } })).active,
      false,
    );
    assert.equal(
      (
        await db.ledger.aggregate({
          where: { itemId: item.id },
          _sum: { quantity: true },
        })
      )._sum.quantity!.toString(),
      "0",
    );
    assert.equal(
      (await db.line.count({ where: { itemId: item.id } })) > 0,
      true,
    );
    assert.equal(
      await db.audit.count({
        where: { entityId: item.id, action: "ADMIN_ITEM_ARCHIVED" },
      }),
      1,
    );
    assert.equal(
      await db.balance.count({
        where: { itemId: item.id, onHand: { not: new Prisma.Decimal(0) } },
      }),
      0,
    );
    const asset = await db.asset.create({
      data: { itemId: tool.id, tag: prefix + "-001", locationId: rack.id },
    });
    await assert.rejects(
      run("admin-adjust-stock", {
        ...(await base(tool.id)),
        locationId: rack.id,
        expected: "0",
        target: "1",
      }),
      /per jumlah/,
    );
    await db.asset.update({
      where: { id: asset.id },
      data: { availability: "borrowed" },
    });
    await assert.rejects(
      run("admin-void-unit", { ...(await base(tool.id)), assetId: asset.id }),
      /dipinjam/,
    );
    await db.asset.update({
      where: { id: asset.id },
      data: { availability: "available" },
    });
    await run("admin-void-unit", {
      ...(await base(tool.id)),
      assetId: asset.id,
    });
    assert.equal(
      (await db.asset.findUniqueOrThrow({ where: { id: asset.id } }))
        .availability,
      "voided",
    );
    await assert.rejects(
      run("maintenance", {
        assetId: asset.id,
        result: "pass",
        reason: "Coba aktifkan kembali",
      }),
      /dibatalkan/,
    );
    await run("admin-archive-item", {
      ...(await base(tool.id)),
      confirmation: tool.sku,
    });
  } finally {
    await db.$disconnect();
  }
});
