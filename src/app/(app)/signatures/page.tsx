import SignatureHub from "@/components/SignatureHub";
import { getSignatureProfile } from "@/server/signatureProfile";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email Signature · GMX Group Intranet" };

export default async function SignaturesPage() {
  const profile = await getSignatureProfile();
  return <SignatureHub profile={profile} />;
}
