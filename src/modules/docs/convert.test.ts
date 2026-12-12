import { describe, expect, it } from 'vitest';
import { decodeText, htmlToEditorContent, textToHtml, wrapHtmlDocument, htmlTitle } from './convert';

describe('docs conversion', () => {
  it('decodes UTF-8, BOMs and legacy encodings', () => {
    expect(decodeText(new TextEncoder().encode('Résumé'))).toBe('Résumé');
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]))).toBe('A');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]))).toBe('AB');
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café'); // windows-1252
  });
  it('converts text to paragraphs with escaping', () => {
    expect(textToHtml('a < b\r\n\r\nc\n')).toBe('<p>a &lt; b</p><p></p><p>c</p>');
  });
  it('strips scripts and event handlers from HTML', () => {
    const out = htmlToEditorContent(
      '<html><head><title>T</title><script>alert(1)</script></head><body><p onclick="x()">Hi <a href="javascript:alert(1)">x</a></p><iframe src="y"></iframe></body></html>',
    );
    expect(out).not.toMatch(/script|onclick|javascript|iframe/i);
    expect(out).toContain('<p>Hi <a>x</a></p>');
  });
  it('wraps into a standalone document', () => {
    const html = wrapHtmlDocument('<p>x</p>', 'A & B');
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('<meta charset="utf-8">');
    expect(htmlTitle(html)).toBe('A &amp; B');
  });
});
