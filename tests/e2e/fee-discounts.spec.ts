import { test, expect } from "@playwright/test";
import { discountPreview, feeTotals } from "../../src/lib/fee-totals";

test("Two batch prices stay fixed when discount is applied", () => {
  expect(feeTotals([23000, 23000], 0, 5000)).toEqual({ gross: 46000, discount: 5000, net: 41000 });
});

test("scholarship and flat discount both reduce net fees", () => {
  expect(feeTotals([23000, 23000], 10, 5000)).toEqual({ gross: 46000, discount: 9600, net: 36400 });
});

test("A flat discount reduces the batch fee to 13000", () => {
  expect(feeTotals([22000], 0, 9000)).toEqual({ gross: 22000, discount: 9000, net: 13000 });
});

test("full scholarship and excess flat discount never produce a negative fee", () => {
  expect(feeTotals([22000], 100)).toEqual({ gross: 22000, discount: 22000, net: 0 });
  expect(feeTotals([22000], 0, 30000)).toEqual({ gross: 22000, discount: 22000, net: 0 });
});

test("no discount preserves the original batch fee", () => {
  expect(feeTotals([23000, 23000])).toEqual({ gross: 46000, discount: 0, net: 46000 });
});

const bill = (amount: number, amount_paid: number, status = "partial") => ({
  batch_id: "batch",
  amount,
  amount_paid,
  status,
});
test("discount only changes the remaining batch balance", () => {
  const bills = [
    bill(23000, 23000, "paid"),
    bill(8000, 8000, "paid"),
    bill(15000, 0, "pending"),
    bill(700, 0, "cancelled"),
    { ...bill(200, 0), batch_id: null },
  ];
  expect(discountPreview(bills, 46000, 44000)).toMatchObject({
    paid: 31000,
    pending: 13000,
    error: null,
  });
  expect(discountPreview(bills, 46000, 30000).error).toBeTruthy();
});
test("recognise an existing concession once and flag other mismatches", () => {
  const bills = [bill(16000, 7500)];
  expect(discountPreview(bills, 18000, 16000)).toMatchObject({
    pending: 8500,
    mismatch: true,
    error: null,
  });
  expect(discountPreview(bills, 18000, 15000).error).toBeTruthy();
  expect(discountPreview(bills, 16000, 18000).pending).toBe(10500);
});

test("editing from a cached student profile keeps both batches and never rewrites enrolments", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    const {
      React,
      createRoot,
      QueryClient,
      QueryClientProvider,
      batchesApi,
      feesApi,
      studentsApi,
    } = await new Function("return import('/tests/e2e/monitoring-harness.tsx')")();
    const { StudentFormDialog } = await new Function(
      "return import('/src/components/app/student-form-dialog.tsx')",
    )();
    const { enrollmentsApi } = await new Function("return import('/src/lib/api/index.ts')")();
    const student = {
      id: "sample",
      full_name: "Sample",
      status: "active",
      batch_id: "a",
      father_name: "A",
      mother_name: "B",
      father_phone: "9999999999",
      mother_phone: "9999999998",
      discount: 0,
      scholarship_percent: 0,
    };
    const batches = ["a", "b"].map((id) => ({ id, name: id, default_fee: 23000 }));
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60000 } } });
    client.setQueryData(["student-batches", student.id], batches);
    batchesApi.list = async () => batches;
    enrollmentsApi.batchIds = async () => ["b", "a"];
    enrollmentsApi.set = async () => {
      document.body.dataset.rewritten = "yes";
    };
    feesApi.forStudent = async () => [
      { amount: 46000, amount_paid: 31000, batch_id: "a", status: "partial" },
    ];
    studentsApi.update = async (_: string, data: Record<string, unknown>) => {
      document.body.dataset.saved = JSON.stringify(data);
      return student;
    };
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    createRoot(host).render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(StudentFormDialog, {
          student,
          open: true,
          onOpenChange: () => {
            document.body.dataset.done = "yes";
          },
        }),
      ),
    );
  });
  const input = page.getByLabel("Discount (₹)");
  await expect(page.getByText(/Pending after save ₹15,000/)).toBeVisible();
  await input.fill("16000");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await input.fill("2000");
  await expect(page.getByText("₹46,000", { exact: true })).toBeVisible();
  await expect(page.getByText("₹44,000", { exact: true })).toBeVisible();
  await expect(page.getByText(/Pending after save ₹13,000/)).toBeVisible();
  await save.click();
  await expect(page.locator("body")).toHaveAttribute("data-done", "yes");
  const result = await page.evaluate(() => ({ ...document.body.dataset }));
  expect(JSON.parse(result.saved!)).toMatchObject({ batch_id: "a", discount: 2000 });
  expect(result.rewritten).toBeUndefined();
});

test("ledger keeps fixed prices and pauses reminders on a schedule difference", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    const { React, createRoot, QueryClient, QueryClientProvider } = await new Function(
      "return import('/tests/e2e/monitoring-harness.tsx')",
    )();
    const { FeeLedger } = await new Function(
      "return import('/src/components/app/fee-ledger.tsx')",
    )();
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60000 } } });
    client.setQueryData(["fee-ledger-context"], {
      students: [
        {
          id: "s",
          full_name: "Example",
          batch_id: "a",
          admission_no: "S-1",
          discount: 2000,
          status: "active",
          approval_status: "approved",
        },
      ],
      batches: ["a", "b"].map((id) => ({ id, name: id, default_fee: 23000 })),
      links: ["a", "b"].map((batch_id) => ({ student_id: "s", batch_id })),
    });
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    createRoot(host).render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(FeeLedger, {
          fees: [
            {
              id: "f",
              student_id: "s",
              batch_id: "a",
              amount: 46000,
              amount_paid: 31000,
              status: "partial",
              due_date: null,
              installment_no: 1,
            },
          ],
          onCollect: () => {},
        }),
      ),
    );
  });
  const row = page.getByRole("row").filter({ hasText: "Example" });
  await expect(row).toContainText("₹46,000");
  await expect(row).toContainText("₹44,000");
  await expect(row).toContainText("Review schedule");
  await expect(row.getByTitle("Review schedule first")).toBeDisabled();
  await row.click();
  await expect(page.getByText(/Batch instalments total ₹46,000/)).toBeVisible();
});
