import SignatureHub from "@/components/SignatureHub";
import { getSignaturePage } from "@/server/signatureProfile";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email Signature · GMX Group Intranet" };

export default async function SignaturesPage() {
  const { profile, config } = await getSignaturePage();
  return <SignatureHub profile={profile} config={config} />;
}
