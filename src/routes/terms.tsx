import { createFileRoute } from "@tanstack/react-router";
import { ogUrl, siteMeta } from "@/lib/site";
import { MarketingShell } from "@/components/marketing/marketing-shell";

export const Route = createFileRoute("/terms")({
  head: () => ({
    ...siteMeta("/terms"),
    meta: [
      ...ogUrl("/terms"),
      { title: "Terms of Service — Academix" },
      { name: "description", content: "Terms for institutes, staff, students and parents using Academix." },
      { property: "og:title", content: "Terms of Service — Academix" },
      { property: "og:description", content: "Terms for institutes, staff, students and parents using Academix." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <MarketingShell>
      <article className="mx-auto max-w-3xl px-5 py-10 sm:px-6 sm:py-14">
        <h1 className="text-3xl font-semibold tracking-tight">Terms of Service</h1>
        <p className="mt-2 text-xs text-muted-foreground">Last updated: 14 December 2026</p>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Acceptance</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">By using Academix you agree to these terms. Institutes accept them on behalf of their staff, students and parents.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Accounts</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Keep your sign-in details private. The institute is responsible for who it invites and for the accuracy of the data it enters.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Plans and payments</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Paid plans are billed as shown on the pricing page. Features and limits depend on the plan and add-ons enabled for the institute. Fees collected by institutes from students are between the institute and the parent; Academix only records them.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Acceptable use</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Do not misuse the service, access other institutes' data, upload unlawful content, or send spam through messaging features.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Availability</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">We work to keep Academix available and backed up, but the service is provided as is, without guarantees of uninterrupted operation.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Termination</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Institutes can stop using Academix at any time. We may suspend accounts that break these terms.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Liability</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">To the extent the law allows, Academix is not liable for indirect losses arising from use of the service.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Governing law</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">These terms are governed by the laws of India.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Contact</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">support@academix.website</p>
        </section>
      </article>
    </MarketingShell>
  );
}
