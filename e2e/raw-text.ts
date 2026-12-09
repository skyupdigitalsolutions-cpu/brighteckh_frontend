// Text a client must never read on screen (used by crawl.spec.ts and error-text.spec.ts).
// Mirrors TECHNICAL in src/api/http.ts (the UI replaces these with plain sentences), plus axios / fallback phrasings.
export const RAW_ERROR = new RegExp([
  String.raw`\bCannot (?:GET|POST|PUT|PATCH|DELETE)\b`,
  String.raw`(?:^|[\s"'(])\/api\/`,
  String.raw`https?:\/\/(?:localhost|127\.0\.0\.1)`,
  String.raw`\bshould not exist\b`,
  String.raw`\b\w+\.property\b`,
  String.raw`\binternal server error\b`,
  String.raw`\bat\s+\S+\s+\(?[^\s)]+:\d+:\d+\)?`,
  String.raw`\b[A-Z][A-Za-z]+(?:Exception|Error):`,
  String.raw`\bstatusCode\b`,
  String.raw`\bviolates (?:not-null|check|foreign key|unique) constraint\b`,
  String.raw`\b(?:relation|column) "[^"]+"`,
  String.raw`\bRequest failed (?:with status code|\(\d{3}\))`,
  String.raw`\b(?:ECONNREFUSED|ETIMEDOUT|ECONNRESET)\b`,
].join('|'), 'i');
