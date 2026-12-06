// Turns markdown-ish help-doc snippets into plain text for display.
export function plainSnippet(md: string, max = 220): string {
  const text = md
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+)/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
