import type { Metadata } from "next";
import { AdminClient } from "@/components/AdminClient";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import {
  getPersistenceBackend,
  isBlobConfigured,
  readTokenCaConfig,
} from "@/lib/token-config";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Offbook Admin",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminPage() {
  const authenticated = await isAdminAuthenticated();
  const initialConfig = authenticated ? await readTokenCaConfig() : null;
  const initialPersistenceBackend = authenticated
    ? getPersistenceBackend()
    : null;
  const initialBlobConfigured = authenticated ? isBlobConfigured() : false;

  return (
    <AdminClient
      initialAuthenticated={authenticated}
      initialConfig={initialConfig}
      initialPersistenceBackend={initialPersistenceBackend}
      initialBlobConfigured={initialBlobConfigured}
    />
  );
}
