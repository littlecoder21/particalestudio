/** A file name made only of letters, digits, spaces and . _ - (the desktop app rewrites anything else when saving). */
export function safeFileName(name: string, extension: string, fallback = "image-particles"): string {
  const base = name.normalize("NFKC").replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 80);
  return `${base || fallback}.${extension.replace(/^\./, "")}`;
}
