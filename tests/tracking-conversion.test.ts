import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "../src/server/db";
import { execute } from "../src/server/inventory";
import { conversionFingerprint } from "../src/server/conversion-fingerprint";

if (!process.env.INVENTORY_DATABASE_URL?.includes("inventory_test"))
  throw Error("Isolated database required");
test("Equipment to Consumable conversion preserves physical count, locations, receipts and idempotency while blocking unsafe units and stale previews", async () => {
  const prefix = "convert-" + randomUUID();
  const admin = await db.user.create({
    data: {
      id: prefix,
      email: prefix + "@test.invalid",
      name: "Admin konversi",
      role: "ADMIN",
      mustChangePassword: false,
    },
  });
  const warehouse = await db.user.create({
    data: {
      id: prefix + "w",
      email: prefix + "w@test.invalid",
      name: "Gudang",
      role: "WAREHOUSE",
      mustChangePassword: false,
    },
  });
  const master = (kind: string, code: string) =>
    db.master.create({ data: { kind, code: prefix + code, name: code } });
  const rack = await master("location", "A"),
    rack2 = await master("location", "B"),
    category = await master("category", "Komponen");
  const pcs = await db.master.findUniqueOrThrow({
    where: { kind_code: { kind: "unit", code: "PCS" } },
  });
  const equipment = await db.master.findUniqueOrThrow({
    where: { kind_code: { kind: "type", code: "EQUIPMENT" } },
  });
  const consumable = await db.master.findUniqueOrThrow({
    where: { kind_code: { kind: "type", code: "CONSUMABLE" } },
  });
  const item = await db.item.create({
    data: {
      sku: prefix,
      name: "Kabel konektor",
      typeId: equipment.id,
      categoryId: category.id,
      unitId: pcs.id,
      locationId: rack.id,
      tracking: "serialized",
    },
  });
  const run = (action: string, p: unknown, actor = admin, key = randomUUID()) =>
    execute(actor, key, action, p) as Promise<{ id: string }>;
  const payload = async () => ({
    id: item.id,
    version: 1,
    sku: item.sku,
    name: item.name,
    typeId: consumable.id,
    categoryId: category.id,
    unitId: pcs.id,
    locationId: rack.id,
    minStock: "0",
    reason: "Jenis salah dipilih saat penerimaan awal",
    confirmConversion: true,
    expectedConversion: conversionFingerprint(
      await db.asset.findMany({ where: { itemId: item.id } }),
    ),
  });
  try {
    const receipt = await run("receipt", {
      purpose: "Penerimaan awal kabel",
      lines: [rack, rack, rack2].map((r) => ({
        itemId: item.id,
        locationId: r.id,
        quantity: "1",
      })),
    });
    await run("post-receipt", { id: receipt.id });
    const originalLines = await db.line.findMany({
      where: { documentId: receipt.id },
      orderBy: { id: "asc" },
    });
    const originalAssets = await db.asset.findMany({
      where: { itemId: item.id },
      orderBy: { id: "asc" },
    });
    await assert.rejects(run("item", await payload(), warehouse), /Admin/);
    await assert.rejects(
      run("item", { ...(await payload()), confirmConversion: false }),
      /konfirmasi/,
    );
    await assert.rejects(
      run("item", { ...(await payload()), expectedConversion: "0".repeat(64) }),
      /berubah/,
    );
    for (const availability of [
      "borrowed",
      "reserved",
      "blocked",
      "pending_inspection",
      "installed",
    ]) {
      await db.asset.update({
        where: { id: originalAssets[0].id },
        data: { availability },
      });
      await assert.rejects(run("item", await payload()), /unit tersedia/);
    }
    await db.asset.update({
      where: { id: originalAssets[0].id },
      data: { availability: "available", calibrationRequired: true },
    });
    await assert.rejects(run("item", await payload()), /kalibrasi/);
    await db.asset.update({
      where: { id: originalAssets[0].id },
      data: { calibrationRequired: false },
    });
    const frozen = await run("stocktake", {
      locationId: rack2.id,
      reason: "Hitung stok sementara",
    });
    await assert.rejects(run("item", await payload()), /Selesaikan proses/);
    await run("cancel-stocktake", {
      id: frozen.id,
      reason: "Batal hitung sementara",
    });
    const stale = await payload();
    const extra = await db.asset.create({
      data: {
        itemId: item.id,
        locationId: rack.id,
        tag: prefix + "-EXTRA",
        availability: "voided",
      },
    });
    await assert.rejects(run("item", stale), /berubah/);
    const conversion = await payload(),
      key = randomUUID();
    await Promise.all([
      run("item", conversion, admin, key),
      run("item", conversion, admin, key),
    ]);
    const result = await db.item.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(result.tracking, "quantity");
    assert.equal(result.typeId, consumable.id);
    assert.equal(result.version, 2);
    const balances = await db.balance.findMany({ where: { itemId: item.id } });
    assert.equal(
      balances.find((b) => b.locationId === rack.id)!.onHand.toString(),
      "2",
    );
    assert.equal(
      balances.find((b) => b.locationId === rack2.id)!.onHand.toString(),
      "1",
    );
    assert.equal(
      (
        await db.ledger.aggregate({
          where: { itemId: item.id },
          _sum: { quantity: true },
        })
      )._sum.quantity!.toString(),
      "3",
    );
    assert.equal(
      await db.audit.count({
        where: { entityId: item.id, action: "ITEM_TRACKING_CONVERTED" },
      }),
      1,
    );
    assert.deepEqual(
      await db.line.findMany({
        where: { documentId: receipt.id },
        orderBy: { id: "asc" },
      }),
      originalLines,
    );
    assert.deepEqual(
      (
        await db.asset.findMany({
          where: { itemId: item.id, id: { not: extra.id } },
          orderBy: { id: "asc" },
        })
      ).map((a) => ({ ...a, availability: "available" })),
      originalAssets,
    );
    assert.equal(
      await db.asset.count({
        where: { itemId: item.id, availability: { not: "voided" } },
      }),
      0,
    );
    await assert.rejects(run("item", conversion), /Barang berubah/);
    await assert.rejects(
      run("item", { ...(await payload()), version: 2, typeId: equipment.id }),
      /tidak dapat diganti/,
    );
  } finally {
    await db.$disconnect();
  }
});
