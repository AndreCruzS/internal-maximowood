import { notFound } from "next/navigation";
import { getDict } from "@/lib/i18n/server";
import { askMaiaEnabled } from "@/lib/askMaia";
import AskMaia from "@/components/askMaia/AskMaia";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: `${t.askMaia.title} · GMX Group Intranet` };
}

export default function AskMaiaPage() {
  if (!askMaiaEnabled()) notFound();
  return <AskMaia />;
}
