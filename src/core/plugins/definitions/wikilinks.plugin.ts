/**
 * Obsidian WikiLinks Plugin
 * Parses [[target]] and [[target|alias]] into navigable links.
 */

import type MarkdownIt from 'markdown-it';
import type { MarkdownPlugin } from '../types';

function wikilinkRule(state: any, silent: boolean): boolean {
  const start = state.pos;
  const max = state.posMax;

  if (start + 4 > max) return false;
  if (state.src.charCodeAt(start) !== 0x5b || state.src.charCodeAt(start + 1) !== 0x5b) {
    return false;
  }

  const closeIndex = state.src.indexOf(']]', start + 2);
  if (closeIndex === -1) return false;

  const raw = state.src.slice(start + 2, closeIndex).trim();
  if (!raw || raw.includes('\n')) return false;

  if (!silent) {
    const pipeIdx = raw.indexOf('|');
    const targetRaw = (pipeIdx !== -1 ? raw.slice(0, pipeIdx) : raw).trim();
    const alias = (pipeIdx !== -1 ? raw.slice(pipeIdx + 1) : raw).trim();

    const hashIdx = targetRaw.indexOf('#');
    const noteName = (hashIdx !== -1 ? targetRaw.slice(0, hashIdx) : targetRaw).trim();
    const href = noteName ? (noteName.endsWith('.md') ? noteName : `${noteName}.md`) : '#';

    const tokenOpen = state.push('link_open', 'a', 1);
    tokenOpen.attrSet('href', href);
    tokenOpen.attrSet('class', 'markview-wikilink');
    tokenOpen.attrSet('data-wikilink', noteName);

    const tokenText = state.push('text', '', 0);
    tokenText.content = alias || targetRaw;

    state.push('link_close', 'a', -1);
  }

  state.pos = closeIndex + 2;
  return true;
}

export const wikilinksPlugin: MarkdownPlugin = {
  id: 'wikilinks',
  name: 'Obsidian WikiLinks',
  version: '1.0.0',
  description: 'Support [[note]] and [[note|alias]] Obsidian-style internal links',
  category: 'extensions',
  priority: 70,
  enabledByDefault: true,

  install(md: MarkdownIt) {
    md.inline.ruler.before('link', 'wikilinks', wikilinkRule);
  },

  postprocess(html: string): string {
    // Hide Obsidian block IDs (^block-id) at the end of paragraphs, list items, blockquotes, or table cells
    return html.replace(
      /(?:^|\s)\^([a-zA-Z0-9-]{2,})(?=\s*(?:<\/(?:p|li|blockquote|td|th|h[1-6])>|<br\s*\/?>|$))/g,
      '<span id="$1" class="markview-block-id"></span>'
    );
  },
};
