import { createFileRoute } from "@tanstack/react-router";
import { ogUrl, siteMeta } from "@/lib/site";
import { MarketingShell } from "@/components/marketing/marketing-shell";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    ...siteMeta("/privacy"),
    meta: [
      ...ogUrl("/privacy"),
      { title: "Privacy Policy — Academix" },
      { name: "description", content: "How Academix collects, uses and protects institute, student and parent data." },
      { property: "og:title", content: "Privacy Policy — Academix" },
      { property: "og:description", content: "How Academix collects, uses and protects institute, student and parent data." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <MarketingShell>
      <article className="mx-auto max-w-3xl px-5 py-10 sm:px-6 sm:py-14">
        <h1 className="text-3xl font-semibold tracking-tight">Privacy Policy</h1>
        <p className="mt-2 text-xs text-muted-foreground">Last updated: 14 December 2026</p>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Who we are</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Academix is software used by coaching institutes and schools to manage admissions, attendance, fees, tests and timetables. Each institute controls the data of its own students, parents and staff; Academix processes it on the institute's behalf.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">What we collect</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Account details (name, email, phone, role); student and guardian details entered by the institute (name, class, batch, contact numbers, photo, address); attendance, marks, timetable and fee records; optional Aadhaar details only when the institute turns Aadhaar onboarding on; and basic technical data such as device type, browser and errors to keep the app working.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">How we use it</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">To run the services the institute uses: marking attendance, recording payments and receipts, publishing timetables and results, sending in-app notifications, and opening WhatsApp messages the institute chooses to send. We do not sell personal data and do not show advertising.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Who can see it</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Data is isolated per institute. Staff see only what their role allows; teachers see only their assigned batches; students and parents see only their own records. Our hosting and database providers store data securely on our behalf. WhatsApp messages are sent from the institute's own phone.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Aadhaar</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Aadhaar is optional and only collected when an institute enables it. It is visible only to authorised institute staff and is never shared with other institutes.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Cookies and storage</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">We use the browser storage needed to keep you signed in. We count basic visit statistics such as pages visited, time on page, page speed and errors; this uses no cookies and does not identify you. Our hosting provider sets one strictly necessary cookie so every page comes from the same version of the site; it holds no information about you.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Retention and deletion</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Records are kept while the institute uses Academix. Institutes can remove students and staff at any time. You can request deletion of your account and data at academix.website/delete-account.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Children</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Student accounts are created by the institute, with the knowledge of a parent or guardian. Parents may contact the institute or us to view, correct or delete a child's data.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Security</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Data travels over encrypted connections and is protected by role-based access rules at the database level.</p>
        </section>
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Contact</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Questions about privacy: support@academix.website.</p>
        </section>
      </article>
    </MarketingShell>
  );
}
