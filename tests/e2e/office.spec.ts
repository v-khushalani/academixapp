import { test, expect } from "@playwright/test";
import {
  indiaDay,
  periods,
  attendanceProgress,
  balance,
  pages,
  recovery,
} from "../../src/lib/office";
test("India month starts at local midnight", () => {
  expect(indiaDay(new Date("2026-11-30T18:29:59Z"))).toBe("2026-11-30");
  expect(indiaDay(new Date("2026-11-30T18:30:00Z"))).toBe("2026-12-01");
  expect(periods("2027-01-01")).toEqual({
    today: "2027-01-01",
    monthStart: "2027-01-01",
    lastMonthStart: "2026-12-01",
  });
});
test("excluded bills do not inflate collections work", () => {
  for (const status of ["paid", "cancelled", "waived"])
    expect(balance({ amount: 5000, status })).toBe(0);
  expect(balance({ amount: 101.25, amount_paid: 2.1, status: "partial" })).toBe(99.15);
});
test("count distinct students beyond the five highlighted, keep upcoming balances separate", () => {
  const rows = Array.from({ length: 7 }, (_, i) => ({
    student_id: String(i),
    amount: 100,
    due_date: "2026-12-01",
  }));
  expect(
    recovery(
      [
        ...rows,
        rows[0],
        { ...rows[1], due_date: "2026-12-02" },
        { ...rows[2], due_date: "2026-12-09" },
        { ...rows[2], due_date: "2026-12-10" },
      ],
      "2026-12-02",
    ),
  ).toMatchObject({ students: 7, past: 7, overdue: 800, dueNow: 100, week: 100, future: 100 });
});
test("register requires all roster ids", () => {
  const expected = new Set(["a", "b"]);
  expect(attendanceProgress(expected, new Set(["a", "x"]))).toEqual({
    count: 1,
    total: 2,
    complete: false,
  });
  expect(attendanceProgress(expected, expected).complete).toBe(true);
  expect(attendanceProgress(new Set(), new Set()).complete).toBe(false);
});
test("read multiple pages and fail closed if page two fails", async () => {
  const rows = Array.from({ length: 1500 }, (_, i) => i);
  expect(await pages(async (a, b) => ({ data: rows.slice(a, b + 1), error: null }))).toEqual(rows);
  await expect(
    pages(async (a, b) => ({
      data: rows.slice(a, b + 1),
      error: a ? new Error("unavailable") : null,
    })),
  ).rejects.toThrow("unavailable");
});
test("public pricing has no conflicting student promises", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/", "/signup", "/for-institutes"]) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText("100 students");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});

test("mobile follow-ups save the promise and exclude waived bills", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let body: Record<string, unknown> | undefined;
  await page.route("**/rest/v1/office_actions**", async (route) => {
    if (route.request().method() === "POST") body = route.request().postDataJSON();
    await route.fulfill({
      json: body ? [{ ...body, id: "action", created_at: new Date().toISOString() }] : [],
    });
  });
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    const { React, createRoot, QueryClient, QueryClientProvider } = await new Function(
      "return import('/tests/e2e/monitoring-harness.tsx')",
    )();
    const { OfficeDesk } = await new Function(
      "return import('/src/components/app/office-desk.tsx')",
    )();
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    const rows = ["partial", "waived"].map((status, i) => ({
      id: "bill-" + i,
      student: { full_name: "Example " + i },
      status,
      amount: 100,
      amount_paid: 10,
      due_date: "2020-01-01",
    }));
    createRoot(host).render(
      React.createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        React.createElement(OfficeDesk, { rows, collect: () => {} }),
      ),
    );
  });
  await page.getByText("Fee follow-ups", { exact: true }).click();
  await page.locator("summary").filter({ hasText: "Example 0" }).click();
  await expect(page.getByText("Example 1", { exact: false })).toHaveCount(0);
  await page.locator('input[name="due"]').fill("2090-01-01");
  await page.locator('input[name="amount"]').fill("50");
  await page.getByLabel("Call notes").fill("Confirmed in synthetic test");
  await page.getByRole("button", { name: "Assign to me & save" }).click();
  await expect
    .poll(() => body)
    .toMatchObject({ kind: "promise", amount: 50, due: "2090-01-01", subject: "bill-0" });
  await expect(page.getByText("Confirmed in synthetic test", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
