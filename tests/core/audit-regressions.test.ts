// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';

vi.mock('@utils/logger', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { MarkdownRenderer } from '@core/markdown';
import { sanitizeDocumentHTML, setMermaidSVG } from '@core/sanitize-document-html';
import { ImageViewer } from '@components/image-viewer';
import { TocSidebar } from '@components/toc-sidebar';
import { CodeCopy } from '@components/code-copy';
import { keyboardManager } from '@utils/keyboard-shortcuts';
import { initI18n, getMessage } from '@utils/i18n';
import { loadSyntaxTheme } from '@utils/syntax-theme-loader';

describe('Audit Regression Tests', () => {
  it('supports modern KaTeX 0.19.x macros and LaTeX \\(...\\) / \\[...\\] delimiters', () => {
    const renderer = new MarkdownRenderer();

    for (const md of ['$\\phase{45^\\circ}$', '$\\dddot{x}$', '\\(x^2 + y^2\\)', '\\[E = mc^2\\]']) {
      const html = renderer.render(md);
      expect(html).toContain('class="katex"');
      expect(html).not.toContain('katex-error');
      expect(html).not.toContain('#cc0000');
      expect(sanitizeDocumentHTML(html)).toContain('class="katex"');
    }
  });

  it('generates unique IDs for duplicate Mermaid blocks and normalizes fence info', () => {
    const renderer = new MarkdownRenderer();
    const dupHtml = renderer.render('```mermaid\ngraph TD\n  A --> B\n```\n\n```mermaid\ngraph TD\n  A --> B\n```');
    const ids = [...dupHtml.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
    expect(ids.length).toBe(2);
    expect(new Set(ids).size).toBe(2);

    expect(renderer.render('```Mermaid\ngraph TD\n  A --> B\n```')).toContain('mermaid-placeholder');
    expect(renderer.render('```mermaid title="Flow"\ngraph TD\n  A --> B\n```')).toContain('mermaid-placeholder');
  });

  it('preserves Mermaid foreignObject labels while stripping XSS in setMermaidSVG', () => {
    const container = document.createElement('div');
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><g><foreignObject width="100" height="40">' +
      '<div xmlns="http://www.w3.org/1999/xhtml"><span class="nodeLabel">Logits</span>' +
      '<img src="x" onerror="alert(1)" /></div></foreignObject></g></svg>';
    setMermaidSVG(container, svg);
    expect(container.querySelector('foreignObject')).not.toBeNull();
    expect(container.textContent).toContain('Logits');
    expect(container.querySelector('img')?.hasAttribute('onerror')).toBe(false);
  });

  it('preserves image alt text, fixes image dimensions safely, and does not corrupt code blocks with pipes', () => {
    const renderer = new MarkdownRenderer();

    expect(renderer.render('![Important Logo](https://example.com/logo.png)')).toContain('alt="Important Logo"');
    expect(renderer.render('<img src="a.png" height="">')).not.toContain('undefined');
    expect(renderer.render('<img src="a.png" height="auto">')).not.toContain('undefined');
    expect(renderer.render('<img src="a.png" height="10.5rem">')).toContain('height: 10.5rem');
    expect(renderer.render('<img src="a.png" width="100" />')).toContain('style="width: 100px" />');
    expect(renderer.render('<img src="a.png" data-width="100">')).not.toContain('style="width: 100px"');

    const fenced = renderer.render('```html\n<ul><li>A | B</li></ul>\n```');
    expect(fenced).not.toContain('<ul>');
    expect(fenced).toContain('&lt;');

    const tableCode = renderer.render('| col |\n|---|\n| <code class="html">&lt;ul&gt;</code> |');
    expect(tableCode).toContain('<code class="html">&lt;ul&gt;</code>');
  });

  it('scopes highlight.js theme selectors without breaking compound selectors', async () => {
    globalThis.chrome = {
      runtime: { getURL: (p: string) => `chrome-extension://test/${p}` },
    } as unknown as typeof chrome;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        'pre code.hljs{display:block} .hljs-tag .hljs-name{color:red} .hljs-subst.hljs-title{color:blue}',
    }) as unknown as typeof fetch;

    await loadSyntaxTheme('github');
    const css = document.getElementById('markview-syntax-theme')?.textContent ?? '';
    expect(css).toContain('.markview-external-syntax-theme #markview-container pre code.hljs');
    expect(css).toContain('.markview-external-syntax-theme #markview-container .hljs-tag .markview-external-syntax-theme #markview-container .hljs-name');
    expect(css).toContain('.markview-external-syntax-theme #markview-container .hljs-subst.hljs-title');
  });

  it('avoids NaN in ImageViewer.calculateFinalPosition when image dimensions are 0', () => {
    const viewer = new ImageViewer() as unknown as {
      calculateFinalPosition: (w: number, h: number) => { width: number; height: number; aspectRatio: number };
    };
    const pos = viewer.calculateFinalPosition(0, 0);
    expect(Number.isNaN(pos.aspectRatio)).toBe(false);
    expect(pos.width).toBe(0);
    expect(pos.height).toBe(0);
  });

  it('builds valid nested TocSidebar lists without orphan <ul> inside <ul>', async () => {
    document.body.innerHTML = '<div id="markview-container"><h1>Title</h1><h2>Sub</h2></div>';
    const toc = new TocSidebar();
    await toc.initialize();
    const rootList = document.querySelector('.markview-toc-list');
    expect(rootList?.firstElementChild?.tagName).toBe('LI');
    toc.destroy();
  });

  it('does not duplicate wrappers or buttons on CodeCopy.refresh()', () => {
    document.body.innerHTML = '<div id="markview-container"><pre><code class="language-js">const x = 1;</code></pre></div>';
    const cc = new CodeCopy();
    cc.refresh();
    expect(document.querySelectorAll('.markview-code-block-wrapper')).toHaveLength(1);
    expect(document.querySelectorAll('.markview-copy-button')).toHaveLength(1);
    cc.destroy();
  });

  it('respects keyboardManager.disable()', () => {
    let count = 0;
    keyboardManager.initialize();
    keyboardManager.register('test-disable', {
      key: 'Z',
      ctrl: true,
      description: 'test',
      action: () => {
        count++;
      },
    });
    keyboardManager.disable('test-disable');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z', ctrlKey: true }));
    expect(count).toBe(0);
    keyboardManager.destroy();
  });

  it('resolves regional locales in initI18n("auto")', async () => {
    Object.defineProperty(navigator, 'language', { value: 'zh-CN', configurable: true });
    await initI18n('auto');
    expect(getMessage('settingsTab')).not.toBe('Settings');

    Object.defineProperty(navigator, 'language', { value: 'pt-BR', configurable: true });
    await initI18n('auto');
    expect(getMessage('settingsTab')).not.toBe('Settings');
  });
});
