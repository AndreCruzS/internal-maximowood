import { redirect } from "next/navigation";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getDict } from "@/lib/i18n/server";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import FaqList, { type Faq } from "@/components/help/FaqList";
import { askMaiaEnabled } from "@/lib/askMaia";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: `${t.faq.title} · GMX Group Intranet` };
}

export default async function HelpPage() {
  const supabase = await getSupabaseServer();
  if (!supabase) redirect("/login");
  const [{ t }, { data }] = await Promise.all([getDict(), supabase.from("faqs").select("*")]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-gray-900">{t.faq.title}</h1>
        <p className="text-gray-500">{t.faq.subtitle}</p>
      </div>
      {askMaiaEnabled() && (
        <Link href="/ask-maia" className="flex items-center gap-3 rounded-xl border border-[#009f67]/30 bg-[#009f67]/5 px-4 py-3 hover:bg-[#009f67]/10">
          <Sparkles className="h-5 w-5 shrink-0 text-[#009f67]" />
          <span>
            <span className="block font-semibold text-gray-900">{t.askMaia.title}</span>
            <span className="block text-sm text-gray-600">{t.askMaia.subtitle}</span>
          </span>
        </Link>
      )}
      <FaqList faqs={(data as Faq[] | null) ?? []} searchable />
    </div>
  );
}
