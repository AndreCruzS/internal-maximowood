import { notFound } from "next/navigation";
import { getDict } from "@/lib/i18n/server";
import { ASK_MAIA_MAX_QUESTION, askMaiaEnabled } from "@/lib/askMaia";
import AskMaia from "@/components/askMaia/AskMaia";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: `${t.askMaia.title} · GMX Group Intranet` };
}

export default async function AskMaiaPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  if (!askMaiaEnabled()) notFound();
  const { q } = await searchParams;
  return <AskMaia initialQuestion={(Array.isArray(q) ? q[0] : q ?? "").slice(0, ASK_MAIA_MAX_QUESTION)} />;
}
