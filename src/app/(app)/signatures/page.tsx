import SignatureHub from "@/components/SignatureHub";
import { getSignaturePage } from "@/server/signatureProfile";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email Signature · GMX Group Intranet" };

export default async function SignaturesPage() {
  const { profile, config, setupPending } = await getSignaturePage();
  if (setupPending) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-black text-gray-900">Email Signature</h1>
        <p className="rounded-xl border border-dashed border-gray-300 bg-white px-5 py-6 text-sm text-gray-600">
          The Email Signature tool is being set up. Please check back soon.
        </p>
      </div>
    );
  }
  return <SignatureHub profile={profile} config={config} />;
}
