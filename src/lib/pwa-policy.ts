/** Preview hosts must never keep an app worker between edits. */
export function isPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  const label = host.split(".")[0] ?? "";
  const editorDomain = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"].some((suffix) => host.endsWith(suffix));
  if (editorDomain && /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(label)) return true;
  if (editorDomain && /^project--.+-dev$/.test(label)) return true;
  return ["lovableproject.com", "lovableproject-dev.com", "beta.lovable.dev"].some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}