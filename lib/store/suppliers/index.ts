import type { SupplierId } from "@/lib/store/config";

import { aphroGift } from "./aphrogift";
import { dtOne } from "./dtone";
import type { SupplierAdapter } from "./types";

export function supplierAdapter(id: SupplierId): SupplierAdapter {
  return id === "aphrogift" ? aphroGift() : dtOne();
}
