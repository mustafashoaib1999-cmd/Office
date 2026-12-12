/** Conversions between file bytes and editor HTML for the formats Docs supports today. */

export function decodeText(data: Uint8Array): string {
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data.subarray(2));
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data.subarray(2));
  const start = data.length >= 3 && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf ? 3 : 0;
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  try {
    return utf8.decode(data.subarray(start));
  } catch {
    // Legacy 8-bit text (common for old Windows .txt files).
    return new TextDecoder('windows-1252').decode(data);
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Each line becomes a paragraph; blank lines become empty paragraphs. */
export function textToHtml(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines.map((l) => (l ? `<p>${escapeHtml(l)}</p>` : '<p></p>')).join('');
}

/**
 * Extract the body of an HTML document. Scripts, styles and event handlers are removed;
 * the editor schema discards anything else it does not understand.
 */
export function htmlToEditorContent(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, iframe, object, embed, link, meta').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name) || /^\s*javascript:/i.test(attr.value)) el.removeAttribute(attr.name);
    }
  });
  return doc.body.innerHTML;
}

export function htmlTitle(html: string): string | null {
  const m = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
  return m ? m[1].trim() || null : null;
}

export function wrapHtmlDocument(bodyHtml: string, title: string): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="generator" content="Tessera Office">
<title>${escapeHtml(title)}</title>
<style>
body { font-family: Calibri, Carlito, 'Segoe UI', Arial, sans-serif; font-size: 11pt; line-height: 1.15; max-width: 6.5in; margin: 1in auto; }
p { margin: 0 0 8pt; }
mark { padding: 0; }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>
`;
}
