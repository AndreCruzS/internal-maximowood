"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { ALL_BRANDS_COLOR, companyColor, companyInk, companyName, type Tool } from "@/lib/intranet";
import { useI18n } from "@/components/I18nProvider";
import { toolText } from "@/lib/i18n/text";
import StarButton from "@/components/StarButton";

/** A tool as a row (Quick links) or a card (department pages), with a ☆ to pin it. */
export default function ToolLink({ tool, variant = "row" }: { tool: Tool; variant?: "row" | "card" }) {
  const { t } = useI18n();
  const Icon = tool.icon;
  const text = toolText(t, tool);
  const external = tool.external ? { target: "_blank", rel: "noopener noreferrer" } : {};
  const Trail = tool.external ? ArrowUpRight : ChevronRight;
  const star = <StarButton title={text.name} href={tool.href} external={tool.external} />;
  // Tools for every brand get a purple "All brands" tag instead of one brand's color and name.
  const brandLabel = tool.allBrands ? t.department.allBrands : companyName(tool.company);

  if (variant === "card") {
    const color = tool.allBrands ? ALL_BRANDS_COLOR.color : companyColor(tool.company);
    const ink = tool.allBrands ? ALL_BRANDS_COLOR.ink : companyInk(tool.company);
    return (
      <Link
        href={tool.href}
        {...external}
        className="group relative block overflow-hidden rounded-xl border border-gray-200 bg-white p-5 pt-6 shadow-sm transition-all hover:shadow-md"
        style={{ borderTop: `4px solid ${color}` }}
      >
        <div className="flex items-start justify-between">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg" style={{ background: `${color}1a` }}>
            <Icon className="h-5 w-5" style={{ color: ink }} />
          </span>
          <span className="flex items-center gap-1">
            {star}
            <Trail className="h-4 w-4 text-gray-300 group-hover:text-gray-500" />
          </span>
        </div>
        <p className="mt-4 font-bold text-gray-900">{text.name}</p>
        <p className="text-sm text-gray-500">{text.description}</p>
        <p className="mt-3 text-[11px] font-bold uppercase tracking-wider" style={{ color: ink }}>{brandLabel}</p>
      </Link>
    );
  }

  return (
    <Link href={tool.href} {...external} className="group flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-gray-50">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: "rgba(0,159,103,0.1)" }}>
        <Icon className="h-4 w-4 text-[#00704a]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-gray-900">{text.name}</span>
        <span className={`block truncate text-xs ${tool.allBrands ? "" : "text-gray-500"}`} style={tool.allBrands ? { color: ALL_BRANDS_COLOR.ink } : undefined}>
          {brandLabel}
        </span>
      </span>
      {star}
      <Trail className="h-4 w-4 shrink-0 text-gray-300 group-hover:text-gray-500" />
    </Link>
  );
}
