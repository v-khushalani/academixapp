import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { isPreviewHost } from "../../src/lib/pwa-policy";

test("blocks editor, draft, development and branded preview hosts", () => {
  for (const host of [
    "id-preview--16835a18-300a-469b-8bf2-6c7cc98982e8.lovable.app",
    "preview-v2--test.gpt-eng.com", "preview--test.gptengineer.run",
    "project--test-dev.lovable.app", "lovableproject.com",
    "test.lovableproject-dev.com", "beta.lovable.dev",
  ]) expect(isPreviewHost(host)).toBe(true);
});

test("allows published Academix domains", () => {
  for (const host of ["academix.website", "academixapp.lovable.app", "preview-v2--shop.example.com"])
    expect(isPreviewHost(host)).toBe(false);
});

test("never saves a user's page in the offline cache", () => {
  const registration = readFileSync("src/lib/pwa-register.ts", "utf8");
  expect(registration).not.toContain("cache.add");
  expect(registration).not.toContain("caches.open");
  const config = readFileSync("vite.config.ts", "utf8");
  expect(config).toContain('handler: "NetworkOnly"');
  expect(config).not.toContain('handler: "NetworkFirst"');
});