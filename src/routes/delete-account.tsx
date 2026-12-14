import { createFileRoute } from "@tanstack/react-router";
import { ogUrl, siteMeta } from "@/lib/site";
import { MarketingShell } from "@/components/marketing/marketing-shell";

export const Route = createFileRoute("/delete-account")({
  head: () => ({
    ...siteMeta("/delete-account"),
    meta: [
      ...ogUrl("/delete-account"),
      { title: "Delete your account — Academix" },
      { name: "description", content: "How to request deletion of your Academix account and data." },
      { property: "og:title", content: "Delete your account — Academix" },
      { property: "og:description", content: "How to request deletion of your Academix account and data." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DeleteAccountPage,
});

function DeleteAccountPage() {
  return (
    <MarketingShell>
      <article className="mx-auto max-w-3xl px-5 py-10 sm:px-6 sm:py-14">
        <h1 className="text-3xl font-semibold tracking-tight">Delete your account</h1>
        <p className="mt-2 text-xs text-muted-foreground">Last updated: 14 December 2026</p>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Students and parents</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Ask your institute to remove your profile, or email us with the subject 'Delete my account'. Include your name, phone number and institute name.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Staff and institute owners</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Email support@academix.website with the subject 'Delete my account' from the email you sign in with. Owners can request deletion of the whole institute.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">What gets deleted</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Your sign-in account and personal profile are deleted within 30 days. Fee receipts may be kept by the institute where the law requires financial records.</p>
        </section>
      </article>
    </MarketingShell>
  );
}
