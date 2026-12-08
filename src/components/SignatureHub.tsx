"use client";

import { useCallback, useEffect, useRef } from "react";
import type { SignatureHubConfig, SignatureProfile } from "@/server/signatureProfile";

/** The hub is a standalone page in public/signature-hub (copied from the Signature Hub project). */
const HUB_PATH = "/signature-hub/index.html";

export default function SignatureHub({ profile, config }: { profile: SignatureProfile | null; config: SignatureHubConfig | null }) {
  const frame = useRef<HTMLIFrameElement>(null);

  // Sends the hub the person's details and its set-up. The banner of every signature links to the
  // intranet's public /signature-link/<brand>.
  const send = useCallback(() => {
    frame.current?.contentWindow?.postMessage(
      {
        type: "intranet-profile",
        ...(profile && { name: profile.name, position: profile.position, phone: profile.phone, brand: profile.brand }),
        config: config && { ...config, linkUrl: `${window.location.origin}/signature-link/` },
      },
      window.location.origin,
    );
  }, [profile, config]);

  useEffect(() => {
    // The hub asks ("hub-ready") once it has booted. It may ask before this page listens, so the
    // iframe's onLoad sends too; the hub keeps only the first answer.
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "hub-ready") send();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [send]);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-2xl font-black text-gray-900">Email Signature</h1>
        <p className="text-sm text-gray-500">
          {profile
            ? "Filled in from your profile. To change your name, title or phone, update your profile."
            : "We couldn't find your profile on the org chart, so fill in your details below."}
          {profile?.brandFallback && " Your company doesn't have its own signature layout yet, so this uses GMX's."}
        </p>
      </div>
      <iframe
        ref={frame}
        onLoad={send}
        src={`${HUB_PATH}#${profile?.brand ?? "gmx"}`}
        title="Email signature editor"
        className="w-full rounded-xl border border-gray-200 bg-white"
        style={{ height: "calc(100vh - 11rem)", minHeight: 640 }}
      />
    </div>
  );
}
