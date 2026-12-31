import { Activation } from "@/components/app/activation";
import { useFeatures } from "@/hooks/use-features";
import { createFileRoute, Link } from "@tanstack/react-router";
import { todayISO } from "@/lib/dates";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarCheck,
  Layers,
  MessageSquare,
  UserPlus,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { attendanceApi, batchesApi, dashboardApi, leadsApi } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { canAccess } from "@/lib/rbac";
import { getInstitute } from "@/lib/academy-settings";
import { AbsentAlerts } from "@/components/app/absent-alerts";
import { Metric, Panel, inr } from "@/components/app/dashboard/dashboard-cards";
import { formatDate } from "@/lib/dates";

export const Route = createFileRoute("/app/")({
  component: DashboardPage,
});

function DashboardPage() {
  const { user, roles } = useAuth();
  const showMoney = canAccess("fees", roles);
  const { isOn } = useFeatures();
  const showMessages = canAccess("messages", roles);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["dashboard-summary", todayISO()],
    queryFn: () => dashboardApi.overview(),
  });

  const todayIso = todayISO();
  const {
    data: dayStatus,
    isError: statusError,
    refetch: retryStatus,
  } = useQuery({
    queryKey: ["attendance-day-status", todayIso],
    queryFn: () => attendanceApi.dayStatus(todayIso),
  });
  const { data: allBatches = [] } = useQuery({
    queryKey: ["batches"],
    queryFn: () => batchesApi.list(),
  });
  const { data: leads = [] } = useQuery({ queryKey: ["leads"], queryFn: () => leadsApi.list() });
  const followUpsDue = leads.filter(
    (l) =>
      l.next_followup &&
      String(l.next_followup).slice(0, 10) <= todayIso &&
      !["converted", "lost", "enrolled"].includes(String(l.stage)),
  ).length;
  const pendingList = allBatches.filter(
    (b) => dayStatus?.scheduled.has(b.id) && !dayStatus?.marked.get(b.id),
  );
  const pendingNames = pendingList.map((b) => b.name);
  const attSearch = pendingList[0] ? { batch: pendingList[0].id } : undefined;
  const name = user?.user_metadata?.full_name || user?.email || "there";
  const institute = getInstitute().name || "your institute";
  const money = data?.money;
  const today = data?.today;
  const scheduled = dayStatus?.scheduled.size ?? 0;
  const unmarked = [...(dayStatus?.scheduled ?? [])].filter(
    (id) => !dayStatus?.marked.has(id),
  ).length;
  if (isError || statusError)
    return (
      <PageBody>
        <p role="alert">
          Summary unavailable.{" "}
          <button
            className="underline"
            onClick={() => {
              void refetch();
              void retryStatus();
            }}
          >
            Retry
          </button>
        </p>
      </PageBody>
    );
  const dash = isLoading || !dayStatus ? "—" : null;

  return (
    <>
      {showMoney && isOn("absentee_whatsapp") ? <AbsentAlerts /> : null}
      <PageHeader
        title={`${greeting()}, ${name.split(" ")[0]}`}
        description={`${institute} · ${formatDate(new Date())}`}
      />
      <PageBody>
        {/* Four plain stats — same card treatment as the rest of the app. */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Students"
            value={dash ?? String(data?.students ?? 0)}
            to="/app/students"
          />
          <StatCard
            label="Attendance today"
            value={dash ?? `${scheduled - unmarked}/${scheduled}`}
            sub={
              pendingNames.length > 0
                ? `Left: ${pendingNames.join(", ")}`
                : unmarked > 0
                  ? `${unmarked} batch${unmarked === 1 ? "" : "es"} left`
                  : scheduled
                    ? "All marked"
                    : "No scheduled classes"
            }
            to="/app/attendance"
            search={attSearch}
            tone={unmarked > 0 ? "warning" : "success"}
          />
          <StatCard
            label="Absent today"
            value={dash ?? String(today?.absent ?? 0)}
            sub={
              !dayStatus
                ? "Loading register"
                : !scheduled
                  ? "No scheduled classes"
                  : unmarked
                    ? "Register incomplete"
                    : today?.absent
                      ? "Absent"
                      : "No recorded absences"
            }
            to="/app/attendance"
            tone={(today?.absent ?? 0) > 0 ? "danger" : "default"}
          />
          {showMoney ? (
            <StatCard
              label="Collected this month"
              value={dash ?? inr(money?.collectedThisMonth ?? 0)}
              sub={`${inr(money?.outstanding ?? 0)} outstanding`}
              to="/app/fees"
              tone="success"
            />
          ) : (
            <StatCard
              label="Active batches"
              value={dash ?? String(data?.batches ?? 0)}
              to="/app/batches"
            />
          )}
        </section>

        {showMoney && money && (
          <Panel title="Collections">
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {Object.entries({
                Overdue: money.recovery.overdue,
                "Due today": money.recovery.dueNow,
                "Next 7 days": money.recovery.week,
                Later: money.recovery.future,
              }).map(([label, n]) => (
                <Link key={label} to="/app/fees">
                  {label}
                  <strong className="block text-base">{inr(n)}</strong>
                </Link>
              ))}
            </div>
            <p className="mt-2 text-xs">
              {money.recovery.students} students with a balance · {inr(money.recovery.unscheduled)}{" "}
              without a due date
            </p>
          </Panel>
        )}
        {data && roles.some((r) => ["owner", "admin"].includes(r)) && (
          <Activation students={data.students} batches={data.batches} />
        )}
        {/* Anything waiting on a human. */}
        <Panel title="Needs you" className="mt-4">
          <div className="space-y-2">
            <ActionRow
              icon={UserPlus}
              label="Applications waiting for approval"
              count={data?.pendingApprovals ?? 0}
              to="/app/admissions"
              tone={(data?.pendingApprovals ?? 0) > 0 ? "warning" : "default"}
            />
            <ActionRow
              icon={UserPlus}
              label="Enquiries to call back today"
              count={followUpsDue}
              to="/app/admissions"
              tone={followUpsDue > 0 ? "warning" : "default"}
            />
            {showMoney ? (
              <ActionRow
                icon={Wallet}
                label="Students with overdue fees"
                count={money?.recovery.past ?? 0}
                to="/app/fees"
                tone={(money?.recovery.past ?? 0) > 0 ? "warning" : "default"}
              />
            ) : null}
            <ActionRow
              icon={CalendarCheck}
              label={
                pendingNames.length > 0
                  ? `Unmarked today: ${pendingNames.join(", ")}`
                  : "Batches still unmarked today"
              }
              count={pendingNames.length || unmarked}
              to="/app/attendance"
              search={attSearch}
              tone={unmarked > 0 ? "warning" : "default"}
            />
            {showMessages ? (
              <ActionRow
                icon={MessageSquare}
                label="Send a message"
                count={0}
                to="/app/messages"
                tone="default"
              />
            ) : null}
            <ActionRow
              icon={Layers}
              label="Active batches"
              count={data?.batches ?? 0}
              to="/app/batches"
              tone="default"
            />
          </div>
        </Panel>
      </PageBody>
    </>
  );
}

function StatCard({
  label,
  value,
  sub,
  to,
  search,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  to: string;
  search?: Record<string, string>;
  tone?: "default" | "success" | "warning" | "danger";
}) {
  return (
    <Link
      to={to}
      search={search as never}
      className="rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40"
    >
      <Metric label={label} value={value} sub={sub} tone={tone} />
    </Link>
  );
}

function ActionRow({
  icon: Icon,
  label,
  count,
  to,
  search,
  tone = "default",
}: {
  icon: LucideIcon;
  label: string;
  count: number;
  to: string;
  search?: Record<string, string>;
  tone?: "default" | "warning" | "danger";
}) {
  const dot = {
    default: "bg-muted text-muted-foreground",
    warning: "bg-warning/10 text-warning",
    danger: "bg-destructive/10 text-destructive",
  }[tone];
  return (
    <Link
      to={to}
      search={search as never}
      className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5 transition-colors hover:border-primary/30"
    >
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${dot}`}>
        <Icon className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
      <span className="text-sm font-semibold">{count}</span>
    </Link>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
