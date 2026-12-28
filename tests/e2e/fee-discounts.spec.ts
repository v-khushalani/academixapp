import { test, expect } from "@playwright/test";
import { feeTotals } from "../../src/lib/fee-totals";

test("Sahil's two batch prices stay fixed when discount is applied", () => {
  expect(feeTotals([23000, 23000], 0, 5000)).toEqual({ gross: 46000, discount: 5000, net: 41000 });
});

test("scholarship and flat discount both reduce net fees", () => {
  expect(feeTotals([23000, 23000], 10, 5000)).toEqual({ gross: 46000, discount: 9600, net: 36400 });
});

test("Kushal's flat discount reduces his batch fee to 13000", () => {
  expect(feeTotals([22000], 0, 9000)).toEqual({ gross: 22000, discount: 9000, net: 13000 });
});

test("full scholarship and excess flat discount never produce a negative fee", () => {
  expect(feeTotals([22000], 100)).toEqual({ gross: 22000, discount: 22000, net: 0 });
  expect(feeTotals([22000], 0, 30000)).toEqual({ gross: 22000, discount: 22000, net: 0 });
});

test("no discount preserves the original batch fee", () => {
  expect(feeTotals([23000, 23000])).toEqual({ gross: 46000, discount: 0, net: 46000 });
});