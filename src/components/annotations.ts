/**
 * Annotations Manager Component
 * Supports text highlighting (4 colors), underlining, and comments with local persistence.
 */

import { logger } from '@utils/logger';

export type AnnotationType = 'highlight' | 'underline' | 'comment';

export interface DocumentAnnotation {
  id: string;
  type: AnnotationType;
  color: string;
  text: string;
  comment?: string;
  createdAt: number;
}

const HIGHLIGHT_COLORS = [
  { id: 'yellow', hex: '#fde047', label: 'Yellow' },
  { id: 'green', hex: '#4ade80', label: 'Green' },
  { id: 'blue', hex: '#60a5fa', label: 'Blue' },
  { id: 'pink', hex: '#f472b6', label: 'Pink' },
] as const;

const STORAGE_PREFIX = 'markviewAnnotations:';

function getStorageKey(docKey?: string | null): string {
  if (docKey) {
    return `${STORAGE_PREFIX}${docKey}`;
  }
  const urlWithoutHash = window.location.href.split('#')[0] ?? window.location.href;
  return `${STORAGE_PREFIX}${urlWithoutHash}`;
}

export class AnnotationsManager {
  private annotations: DocumentAnnotation[] = [];
  private currentDocKey: string | null = null;
  private toolbar: HTMLElement | null = null;
  private commentBox: HTMLElement | null = null;
  private pendingRange: Range | null = null;
  private onChangeCallbacks: Array<() => void> = [];

  private boundMouseUp: (e: MouseEvent) => void;
  private boundMouseDown: (e: MouseEvent) => void;

  constructor() {
    this.boundMouseUp = this.handleMouseUp.bind(this);
    this.boundMouseDown = this.handleMouseDown.bind(this);
  }

  async initialize(): Promise<void> {
    await this.loadAnnotations();
    this.restoreAnnotationsInDOM();
    document.addEventListener('mouseup', this.boundMouseUp);
    document.addEventListener('mousedown', this.boundMouseDown);
    logger.log('[Annotations] Initialized with', this.annotations.length, 'annotations');
  }

  onChange(cb: () => void): void {
    this.onChangeCallbacks.push(cb);
  }

  private notifyChange(): void {
    for (const cb of this.onChangeCallbacks) {
      cb();
    }
    document.dispatchEvent(new CustomEvent('markview:annotationsUpdated'));
  }

  getAnnotations(): DocumentAnnotation[] {
    return [...this.annotations];
  }

  async setDocumentKey(docKey?: string | null): Promise<void> {
    this.currentDocKey = docKey || null;
    await this.loadAnnotations();
    this.restoreAnnotationsInDOM();
    this.notifyChange();
  }

  private async loadAnnotations(): Promise<void> {
    try {
      const key = getStorageKey(this.currentDocKey);
      const result = await chrome.storage.local.get([key]);
      this.annotations = Array.isArray(result[key]) ? result[key] : [];
    } catch (err) {
      logger.error('[Annotations] Failed to load annotations:', err);
      this.annotations = [];
    }
  }

  private async saveAnnotations(): Promise<void> {
    try {
      const key = getStorageKey(this.currentDocKey);
      await chrome.storage.local.set({ [key]: this.annotations });
    } catch (err) {
      logger.error('[Annotations] Failed to save annotations:', err);
    }
  }

  private handleMouseDown(e: MouseEvent): void {
    const target = e.target as Node;
    if (this.toolbar?.contains(target) || this.commentBox?.contains(target)) {
      return;
    }
    this.hideToolbar();
    this.hideCommentBox();
  }

  private handleMouseUp(e: MouseEvent): void {
    const target = e.target as Node;
    if (this.toolbar?.contains(target) || this.commentBox?.contains(target)) {
      return;
    }

    const container = document.getElementById('markview-container');
    if (!container) return;

    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return;
    }

    const range = selection.getRangeAt(0);
    const selectedText = selection.toString().trim();
    if (!selectedText || !container.contains(range.commonAncestorContainer)) {
      return;
    }

    this.pendingRange = range.cloneRange();
    this.showToolbar(range);
  }

  private showToolbar(range: Range): void {
    this.hideToolbar();

    const rect = range.getBoundingClientRect();
    const toolbar = document.createElement('div');
    toolbar.className = 'markview-annotation-toolbar';

    for (const color of HIGHLIGHT_COLORS) {
      const btn = document.createElement('button');
      btn.className = 'markview-annotation-color-btn';
      btn.style.backgroundColor = color.hex;
      btn.title = `Highlight (${color.label})`;
      btn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        this.applyAnnotation('highlight', color.hex);
      });
      toolbar.appendChild(btn);
    }

    const underlineBtn = document.createElement('button');
    underlineBtn.className = 'markview-annotation-action-btn';
    underlineBtn.innerHTML = '<span style="text-decoration: underline; font-weight: 600;">U</span>';
    underlineBtn.title = 'Underline';
    underlineBtn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      this.applyAnnotation('underline', '#60a5fa');
    });
    toolbar.appendChild(underlineBtn);

    const commentBtn = document.createElement('button');
    commentBtn.className = 'markview-annotation-action-btn';
    commentBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>`;
    commentBtn.title = 'Add comment';
    commentBtn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      this.hideToolbar();
      this.showCommentBox(rect);
    });
    toolbar.appendChild(commentBtn);

    document.body.appendChild(toolbar);
    const tbRect = toolbar.getBoundingClientRect();
    const top = Math.max(8, rect.bottom + window.scrollY + 8);
    const left = Math.max(
      8,
      Math.min(window.innerWidth - tbRect.width - 8, rect.left + window.scrollX)
    );
    toolbar.style.top = `${top}px`;
    toolbar.style.left = `${left}px`;

    this.toolbar = toolbar;
  }

  private showCommentBox(anchorRect: DOMRect): void {
    this.hideCommentBox();

    const box = document.createElement('div');
    box.className = 'markview-comment-popover';

    const textarea = document.createElement('textarea');
    textarea.className = 'markview-comment-textarea';
    textarea.placeholder = 'Add a comment...';
    textarea.rows = 3;

    const actions = document.createElement('div');
    actions.className = 'markview-comment-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'markview-comment-cancel';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      this.hideCommentBox();
      this.pendingRange = null;
    });

    const saveBtn = document.createElement('button');
    saveBtn.className = 'markview-comment-save';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', () => {
      const commentText = textarea.value.trim();
      if (commentText) {
        this.applyAnnotation('comment', '#fde047', commentText);
      }
      this.hideCommentBox();
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(saveBtn);
    box.appendChild(textarea);
    box.appendChild(actions);
    document.body.appendChild(box);

    const top = Math.max(8, anchorRect.bottom + window.scrollY + 8);
    const left = Math.max(8, Math.min(window.innerWidth - 320, anchorRect.left + window.scrollX));
    box.style.top = `${top}px`;
    box.style.left = `${left}px`;

    this.commentBox = box;
    textarea.focus();
  }

  private hideToolbar(): void {
    this.toolbar?.remove();
    this.toolbar = null;
  }

  private hideCommentBox(): void {
    this.commentBox?.remove();
    this.commentBox = null;
  }

  private async applyAnnotation(
    type: AnnotationType,
    color: string,
    comment?: string
  ): Promise<void> {
    if (!this.pendingRange) return;

    const text = this.pendingRange.toString().trim();
    if (!text) return;

    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const annotation: DocumentAnnotation = {
      id,
      type,
      color,
      text,
      comment,
      createdAt: Date.now(),
    };

    this.wrapRangeWithMark(this.pendingRange, annotation);
    this.annotations.unshift(annotation);
    await this.saveAnnotations();

    window.getSelection()?.removeAllRanges();
    this.pendingRange = null;
    this.hideToolbar();
    this.notifyChange();
  }

  private wrapRangeWithMark(range: Range, annotation: DocumentAnnotation): void {
    const mark = document.createElement('mark');
    mark.className = `markview-annotation markview-annotation--${annotation.type}`;
    mark.dataset.annotationId = annotation.id;
    if (annotation.type === 'highlight' || annotation.type === 'comment') {
      mark.style.backgroundColor = `${annotation.color}55`;
    } else if (annotation.type === 'underline') {
      mark.style.backgroundColor = 'transparent';
      mark.style.borderBottom = `2px solid ${annotation.color}`;
    }
    if (annotation.comment) {
      mark.title = annotation.comment;
    }

    try {
      range.surroundContents(mark);
    } catch {
      // Fallback for ranges spanning multiple elements
      const fragment = range.extractContents();
      mark.appendChild(fragment);
      range.insertNode(mark);
    }

    if (annotation.type === 'comment') {
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'markview-comment-badge';
      badge.dataset.annotationBadgeFor = annotation.id;
      badge.title = annotation.comment || 'View comment';
      badge.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
      badge.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        this.showCommentViewPopover(annotation, badge);
      });
      mark.after(badge);
    }
  }

  private showCommentViewPopover(annotation: DocumentAnnotation, anchor: HTMLElement): void {
    this.hideCommentBox();

    const rect = anchor.getBoundingClientRect();
    const box = document.createElement('div');
    box.className = 'markview-comment-popover';

    const textEl = document.createElement('div');
    textEl.className = 'markview-comment-view-text';
    textEl.textContent = annotation.comment || '';

    const footer = document.createElement('div');
    footer.className = 'markview-comment-view-footer';

    const dateEl = document.createElement('span');
    dateEl.className = 'markview-comment-view-date';
    dateEl.textContent = new Date(annotation.createdAt).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    const actions = document.createElement('div');
    actions.className = 'markview-comment-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'markview-comment-cancel';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => {
      this.hideCommentBox();
      this.showCommentEditBox(annotation, anchor);
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'markview-comment-delete';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', async () => {
      this.hideCommentBox();
      await this.deleteAnnotation(annotation.id);
    });

    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);
    footer.appendChild(dateEl);
    footer.appendChild(actions);
    box.appendChild(textEl);
    box.appendChild(footer);
    document.body.appendChild(box);

    const top = Math.max(8, rect.bottom + window.scrollY + 8);
    const left = Math.max(8, Math.min(window.innerWidth - 320, rect.left + window.scrollX - 120));
    box.style.top = `${top}px`;
    box.style.left = `${left}px`;

    this.commentBox = box;
  }

  private showCommentEditBox(annotation: DocumentAnnotation, anchor: HTMLElement): void {
    const rect = anchor.getBoundingClientRect();
    const box = document.createElement('div');
    box.className = 'markview-comment-popover';

    const textarea = document.createElement('textarea');
    textarea.className = 'markview-comment-textarea';
    textarea.value = annotation.comment || '';
    textarea.rows = 3;

    const actions = document.createElement('div');
    actions.className = 'markview-comment-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'markview-comment-cancel';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => this.hideCommentBox());

    const saveBtn = document.createElement('button');
    saveBtn.className = 'markview-comment-save';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', async () => {
      const updated = textarea.value.trim();
      if (updated) {
        annotation.comment = updated;
        await this.saveAnnotations();
        this.notifyChange();
      }
      this.hideCommentBox();
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(saveBtn);
    box.appendChild(textarea);
    box.appendChild(actions);
    document.body.appendChild(box);

    const top = Math.max(8, rect.bottom + window.scrollY + 8);
    const left = Math.max(8, Math.min(window.innerWidth - 320, rect.left + window.scrollX - 120));
    box.style.top = `${top}px`;
    box.style.left = `${left}px`;

    this.commentBox = box;
    textarea.focus();
  }

  restoreAnnotationsInDOM(): void {
    const container = document.getElementById('markview-container');
    if (!container || this.annotations.length === 0) return;

    for (const ann of this.annotations) {
      if (container.querySelector(`[data-annotation-id="${ann.id}"]`)) continue;
      this.findAndWrapText(container, ann);
    }
  }

  private findAndWrapText(container: HTMLElement, annotation: DocumentAnnotation): void {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const segments: Array<{ node: Text; start: number; end: number }> = [];
    let fullText = '';
    let node: Text | null;

    while ((node = walker.nextNode() as Text | null)) {
      const len = node.data.length;
      if (len > 0) {
        segments.push({ node, start: fullText.length, end: fullText.length + len });
        fullText += node.data;
      }
    }

    const matchIndex = fullText.indexOf(annotation.text);
    if (matchIndex === -1) return;

    const matchEnd = matchIndex + annotation.text.length;
    const startSeg = segments.find(s => matchIndex >= s.start && matchIndex < s.end);
    const endSeg = segments.find(s => matchEnd > s.start && matchEnd <= s.end);

    if (!startSeg || !endSeg) return;

    const range = document.createRange();
    range.setStart(startSeg.node, matchIndex - startSeg.start);
    range.setEnd(endSeg.node, matchEnd - endSeg.start);
    this.wrapRangeWithMark(range, annotation);
  }

  scrollToAnnotation(id: string): void {
    const el = document.querySelector(`[data-annotation-id="${id}"]`) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('markview-annotation--flash');
      setTimeout(() => el.classList.remove('markview-annotation--flash'), 1200);
    }
  }

  async deleteAnnotation(id: string): Promise<void> {
    this.annotations = this.annotations.filter(a => a.id !== id);
    document.querySelector(`[data-annotation-badge-for="${id}"]`)?.remove();
    const el = document.querySelector(`[data-annotation-id="${id}"]`);
    if (el && el.parentNode) {
      const parent = el.parentNode;
      while (el.firstChild) {
        parent.insertBefore(el.firstChild, el);
      }
      parent.removeChild(el);
      parent.normalize();
    }
    await this.saveAnnotations();
    this.notifyChange();
  }

  exportAsJSON(): string {
    return JSON.stringify(
      {
        url: window.location.href.split('#')[0] ?? window.location.href,
        title: document.title || 'Document',
        exportedAt: new Date().toISOString(),
        annotations: this.annotations,
      },
      null,
      2
    );
  }

  async importFromJSON(jsonText: string): Promise<number> {
    const parsed = JSON.parse(jsonText) as { annotations?: unknown } | unknown[];
    const items = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.annotations)
        ? parsed.annotations
        : [];

    let added = 0;
    const existingIds = new Set(this.annotations.map(a => a.id));

    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Partial<DocumentAnnotation>;
      if (!item.text || !item.type || !item.color) continue;
      const id =
        item.id && !existingIds.has(item.id)
          ? item.id
          : `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      if (existingIds.has(id)) continue;
      existingIds.add(id);

      this.annotations.push({
        id,
        type: item.type,
        color: item.color,
        text: item.text,
        comment: item.comment,
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      });
      added++;
    }

    if (added > 0) {
      await this.saveAnnotations();
      this.restoreAnnotationsInDOM();
      this.notifyChange();
    }
    return added;
  }

  exportAsMarkdown(): string {
    const title = document.title || 'Documento';
    const lines: string[] = [`# Anotaciones — ${title}`, ''];

    for (const ann of this.annotations) {
      const tag =
        ann.type === 'highlight' ? 'Resaltado' : ann.type === 'underline' ? 'Subrayado' : 'Comentario';
      lines.push(`- **[${tag}]** ${ann.text}`);
      if (ann.comment) {
        lines.push(`  - *Nota:* ${ann.comment}`);
      }
    }

    return lines.join('\n');
  }

  destroy(): void {
    document.removeEventListener('mouseup', this.boundMouseUp);
    document.removeEventListener('mousedown', this.boundMouseDown);
    this.hideToolbar();
    this.hideCommentBox();
    this.onChangeCallbacks = [];
  }
}
