import { createHash } from "node:crypto";
import type { Asset } from "@/generated/prisma/client";

export function conversionFingerprint(assets: Asset[]) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        [...assets]
          .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          .map((a) => [
            a.id,
            a.tag,
            a.locationId,
            a.availability,
            a.condition,
            a.technical,
            a.calibrationRequired,
            a.validUntil,
            a.loanId,
            a.requestId,
            a.custodianId,
          ]),
      ),
    )
    .digest("hex");
}
