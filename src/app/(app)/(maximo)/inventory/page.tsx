import { Suspense } from "react";
import Inventory from "@/components/Inventory";

// Inventory reads its tab from the URL (?tab=arrivals), so it renders on the client inside Suspense.
export default function InventoryPage() {
  return (
    <Suspense fallback={null}>
      <Inventory />
    </Suspense>
  );
}
