"use client";

import dynamic from "next/dynamic";

/** Admin → Wallet → Digital Services (0351): each tab its own chunk, fetched only when shown. */
const loading = () => <p className="text-xs text-muted-foreground">Loading…</p>;
export const SupplierFinanceTabLazy = dynamic(() => import("./digital-services").then((m) => m.SupplierFinanceTab), { ssr: false, loading });
export const StoreProductsTabLazy = dynamic(() => import("./digital-services").then((m) => m.StoreProductsTab), { ssr: false, loading });
export const StoreOrdersTabLazy = dynamic(() => import("./digital-services").then((m) => m.StoreOrdersTab), { ssr: false, loading });
export const FinanceOverviewTabLazy = dynamic(() => import("./digital-services").then((m) => m.FinanceOverviewTab), { ssr: false, loading });
