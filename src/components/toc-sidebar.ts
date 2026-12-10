// Table of Contents Sidebar Component
// Auto-generates clickable navigation from h1-h3 headings

import { getSettings, updateSetting } from '@core/storage';
import { applyLayoutSettings, clearContentMargin, setContentMargin } from '@utils/dom';
import { logger } from '@utils/logger';
import { MESSAGES } from '@utils/messages';
import { keyboardManager } from '@utils/keyboard-shortcuts';
import { ResizeHandle } from './resize-handle';
import type { AnnotationsManager, AnnotationType } from './annotations';

export interface TocHeading {
  id: string;
  level: number; // 1-3
  text: string;
  element: HTMLElement;
}

export interface TocSidebarOptions {
  position?: 'left' | 'right';
  width?: number;
  collapsible?: boolean;
}

/**
 * Table of Contents Sidebar
 * Shows document outline with clickable navigation
 */
export class TocSidebar {
  private container: HTMLElement | null = null;
  private options: Required<TocSidebarOptions>;
  private headings: TocHeading[] = [];
  private activeHeadingId: string | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private isScrollingProgrammatically: boolean = false;
  private scrollTimeout: number | null = null;
  private tocItemsCache: Map<string, Element> = new Map();
  private rafId: number | null = null;
  private headerButtonsCache: {
    close?: HTMLElement;
    title?: HTMLElement;
  } = {};
  private resizeHandle: ResizeHandle | null = null;
  private currentWidth: number;
  private targetHeadingId: string | null = null; // Track heading we're scrolling to
  private activeTab: 'outline' | 'annotations' = 'outline';
  private annotationsManager: AnnotationsManager | null = null;
  private annotationFilter: 'all' | AnnotationType = 'all';
  private outlineSearchQuery: string = '';
  private collapsedHeadingIds: Set<string> = new Set();
  private docSearchMatches: HTMLElement[] = [];
  private docSearchIndex: number = -1;
  private docSearchStatusEl: HTMLElement | null = null;
  private localFolderName: string = '';
  private localFiles: Array<{ name: string; path: string; handle: FileSystemFileHandle }> = [];
  private activeLocalFilePath: string = '';
  private fileSearchQuery: string = '';

  constructor(options: TocSidebarOptions = {}) {
    this.options = {
      position: options.position || 'right',
      width: options.width || 250,
      collapsible: options.collapsible !== false,
    };

    // Initialize current width
    this.currentWidth = this.options.width;

    // Listen for language changes
    document.addEventListener('markview:languageChanged', () => {
      this.updateLanguage();
    });
  }

  /**
   * Initialize the TOC sidebar
   */
  async initialize(): Promise<void> {
    logger.log('[TocSidebar] Initializing...');

    // Extract headings from the rendered markdown
    this.extractHeadings();

    if (this.headings.length === 0) {
      logger.log('[TocSidebar] No headings found, not showing TOC');
      return;
    }

    // Create and inject sidebar
    this.createSidebar();
    this.render();
    this.setupScrollSpy();
    this.setupRawViewListeners();
    this.setupKeyboardShortcut();

    // Set content margin to make room for the sidebar
    this.adjustContentMargin(true);

    logger.log('[TocSidebar] Initialized with', this.headings.length, 'headings');
  }

  /**
   * Extract all headings from the rendered markdown content
   */
  private extractHeadings(): void {
    const container = document.getElementById('markview-container');
    if (!container) {
      logger.warn('[TocSidebar] No markview container found');
      return;
    }

    // Support H1-H6 heading levels for full document outline
    const maxTocLevels = 6;

    const headingElements = container.querySelectorAll('h1, h2, h3, h4, h5, h6');

    // Track used IDs to ensure uniqueness
    const usedIds = new Set<string>();

    this.headings = Array.from(headingElements)
      .map((element, index) => {
        const htmlElement = element as HTMLElement;
        const level = parseInt(element.tagName.substring(1)); // h1 -> 1, h2 -> 2, etc.
        const text = htmlElement.textContent || '';

        // Ensure heading has an ID for anchor linking
        let id = htmlElement.id;
        if (!id) {
          id = this.generateHeadingId(text, index);

          // If ID already exists, append a counter to make it unique
          let uniqueId = id;
          let counter = 1;
          while (usedIds.has(uniqueId)) {
            uniqueId = `${id}-${counter}`;
            counter++;
          }
          id = uniqueId;
          htmlElement.id = id;
        }

        // Track this ID
        usedIds.add(id);

        return {
          id,
          level,
          text,
          element: htmlElement,
        };
      })
      .filter(heading => heading.level <= maxTocLevels); // Only headings H1-H3

    logger.log(
      '[TocSidebar] Extracted',
      this.headings.length,
      'headings (max level:',
      maxTocLevels,
      ')'
    );
  }

  /**
   * Generate a unique ID for a heading
   */
  private generateHeadingId(text: string, index: number): string {
    const slug = text
      .toLowerCase()
      .replace(/[^\w\s-]/g, '') // Remove special chars
      .replace(/\s+/g, '-') // Replace spaces with hyphens
      .replace(/^-+|-+$/g, ''); // Trim hyphens

    return slug || `heading-${index}`;
  }

  /**
   * Create the sidebar container
   */
  private createSidebar(): void {
    this.container = document.createElement('div');
    this.container.id = 'markview-toc-sidebar';
    this.container.className = `markview-toc-sidebar markview-toc-sidebar--${this.options.position}`;
    this.container.style.width = `${this.currentWidth}px`;

    logger.log('[TocSidebar] Creating resize handle...', {
      position: this.options.position,
      handlePosition: this.options.position === 'left' ? 'right' : 'left',
      currentWidth: this.currentWidth,
    });

    // Create and attach resize handle
    this.resizeHandle = new ResizeHandle({
      position: this.options.position === 'left' ? 'right' : 'left',
      minWidth: 180,
      maxWidth: 400,
      initialWidth: this.currentWidth,
      onResize: newWidth => this.handleResize(newWidth),
      onResizeEnd: finalWidth => this.handleResizeEnd(finalWidth),
    });

    const handleElement = this.resizeHandle.getElement();
    logger.log('[TocSidebar] Resize handle element created:', handleElement);
    logger.log('[TocSidebar] Handle classes:', handleElement.className);
    logger.log('[TocSidebar] Handle style:', handleElement.getAttribute('style'));

    this.container.appendChild(handleElement);

    logger.log('[TocSidebar] Resize handle attached to sidebar');

    document.body.appendChild(this.container);
  }

  /**
   * Render the TOC sidebar content
   */
  private render(): void {
    if (!this.container) {
      logger.warn('[TocSidebar] Cannot render: container is null');
      return;
    }

    logger.log('[TocSidebar] Rendering TOC...');

    // Preserve visibility state before clearing
    const isHidden = this.container.style.display === 'none';

    logger.log('[TocSidebar] Is hidden:', isHidden);

    // IMPORTANT: Save resize handle before clearing
    const resizeHandleElement = this.resizeHandle?.getElement();
    if (resizeHandleElement && resizeHandleElement.parentNode === this.container) {
      this.container.removeChild(resizeHandleElement);
      logger.log('[TocSidebar] Temporarily removed resize handle before re-render');
    }

    // Clear content
    this.container.innerHTML = '';
    this.tocItemsCache.clear(); // Clear cache on re-render

    // Create tabs (Esquema | Anotaciones | Archivos)
    const tabsBar = this.createTabsBar();
    this.container.appendChild(tabsBar);

    if (this.activeTab === 'outline') {
      // Create header
      const header = this.createHeader();
      if (header) {
        this.container.appendChild(header);
      }

      // Create TOC content
      const content = this.createContent();
      if (content) {
        this.container.appendChild(content);
      }
    } else {
      const annotationsPanel = this.createAnnotationsPanel();
      this.container.appendChild(annotationsPanel);
    }

    // IMPORTANT: Re-append resize handle after content
    if (resizeHandleElement) {
      this.container.appendChild(resizeHandleElement);
      logger.log('[TocSidebar] Re-appended resize handle after re-render');
    }

    // Restore visibility state after rendering
    // Only set display: none if it was hidden, otherwise let CSS handle it
    if (isHidden) {
      this.container.style.display = 'none';
    } else {
      // Clear inline display to let CSS flex layout work
      this.container.style.display = '';
    }

    logger.log('[TocSidebar] Final display:', this.container.style.display);
    logger.log('[TocSidebar] Container children:', this.container.children.length);

    // Build cache after rendering
    this.buildTocItemsCache();
  }

  setAnnotationsManager(manager: AnnotationsManager): void {
    this.annotationsManager = manager;
    manager.onChange(() => {
      this.render();
    });
  }

  private createTabsBar(): HTMLElement {
    const bar = document.createElement('div');
    bar.className = 'markview-sidebar-tabs';

    const outlineBtn = document.createElement('button');
    outlineBtn.className = `markview-sidebar-tab ${this.activeTab === 'outline' ? 'markview-sidebar-tab--active' : ''}`;
    outlineBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg><span>Esquema</span>`;
    outlineBtn.addEventListener('click', () => {
      this.activeTab = 'outline';
      this.render();
    });

    const annCount = this.annotationsManager?.getAnnotations().length ?? 0;
    const annBtn = document.createElement('button');
    annBtn.className = `markview-sidebar-tab ${this.activeTab === 'annotations' ? 'markview-sidebar-tab--active' : ''}`;
    annBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span>Anotaciones</span>${annCount > 0 ? `<span class="markview-sidebar-badge">${annCount}</span>` : ''}`;
    annBtn.addEventListener('click', () => {
      this.activeTab = 'annotations';
      this.render();
    });

    bar.appendChild(outlineBtn);
    bar.appendChild(annBtn);
    return bar;
  }

  private createFilesPanel(): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'markview-files-panel';

    const header = document.createElement('div');
    header.className = 'markview-files-header';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'markview-files-open-btn';
    openBtn.textContent = this.localFolderName ? `📁 ${this.localFolderName}` : 'Abrir carpeta';
    openBtn.title = 'Seleccionar carpeta local con archivos Markdown';
    openBtn.addEventListener('click', () => this.openLocalFolder());
    header.appendChild(openBtn);

    if (this.localFiles.length > 0) {
      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'markview-toc-search';
      searchInput.placeholder = 'Filtrar archivos...';
      searchInput.value = this.fileSearchQuery;
      searchInput.addEventListener('input', () => {
        this.fileSearchQuery = searchInput.value;
        this.render();
      });
      header.appendChild(searchInput);
    }

    panel.appendChild(header);

    if (this.localFiles.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'markview-toc-empty';
      empty.textContent = 'Abre una carpeta local para navegar entre tus notas .md y usar [[WikiLinks]].';
      panel.appendChild(empty);
      return panel;
    }

    const list = document.createElement('ul');
    list.className = 'markview-files-list';
    const q = this.fileSearchQuery.trim().toLowerCase();

    for (const entry of this.localFiles) {
      if (q && !entry.path.toLowerCase().includes(q)) continue;
      const li = document.createElement('li');
      li.className = `markview-file-item ${entry.path === this.activeLocalFilePath ? 'markview-file-item--active' : ''}`;
      li.textContent = entry.path;
      li.title = entry.path;
      li.addEventListener('click', () => this.loadLocalFile(entry));
      list.appendChild(li);
    }

    panel.appendChild(list);
    return panel;
  }

  private async openLocalFolder(): Promise<void> {
    try {
      const picker = (window as unknown as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> })
        .showDirectoryPicker;
      if (!picker) {
        logger.warn('[Files] File System Access API not supported in this context');
        return;
      }
      const dirHandle = await picker();
      this.localFolderName = dirHandle.name;
      this.localFiles = [];
      await this.scanDirectory(dirHandle, '');
      this.localFiles.sort((a, b) => a.path.localeCompare(b.path));
      this.render();
    } catch (err) {
      logger.log('[Files] Folder selection cancelled or failed:', err);
    }
  }

  private async scanDirectory(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
    const entries = (dir as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values();
    for await (const handle of entries) {
      if (handle.name === '.git' || handle.name === 'node_modules') continue;
      const relPath = prefix ? `${prefix}/${handle.name}` : handle.name;
      if (handle.kind === 'directory') {
        await this.scanDirectory(handle as FileSystemDirectoryHandle, relPath);
      } else if (handle.kind === 'file' && /\.(md|markdown|mkd|mdx)$/i.test(handle.name)) {
        this.localFiles.push({
          name: handle.name,
          path: relPath,
          handle: handle as FileSystemFileHandle,
        });
      }
    }
  }

  private async loadLocalFile(entry: {
    name: string;
    path: string;
    handle: FileSystemFileHandle;
  }): Promise<void> {
    try {
      const file = await entry.handle.getFile();
      const content = await file.text();
      this.activeLocalFilePath = entry.path;
      document.dispatchEvent(
        new CustomEvent('markview:loadFile', {
          detail: {
            content,
            filename: entry.name,
            fileHandle: entry.handle,
            filePath: entry.path,
          },
        })
      );
      this.render();
    } catch (err) {
      logger.error('[Files] Failed to load file:', entry.path, err);
    }
  }

  private setupWikiLinkListener(): void {
    document.addEventListener('click', e => {
      const target = (e.target as HTMLElement).closest('a.markview-wikilink') as HTMLAnchorElement | null;
      if (!target) return;
      const noteName = (target.dataset.wikilink || '').trim().toLowerCase();
      if (!noteName || this.localFiles.length === 0) return;

      const match = this.localFiles.find(f => {
        const base = f.name.replace(/\.(md|markdown|mkd|mdx)$/i, '').toLowerCase();
        const pathNoExt = f.path.replace(/\.(md|markdown|mkd|mdx)$/i, '').toLowerCase();
        return base === noteName || pathNoExt === noteName;
      });

      if (match) {
        e.preventDefault();
        this.loadLocalFile(match);
      }
    });
  }

  private createAnnotationsPanel(): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'markview-annotations-panel';

    const all = this.annotationsManager?.getAnnotations() ?? [];
    const counts = {
      highlight: all.filter(a => a.type === 'highlight').length,
      underline: all.filter(a => a.type === 'underline').length,
      comment: all.filter(a => a.type === 'comment').length,
    };

    const filters = document.createElement('div');
    filters.className = 'markview-annotations-filters';
    const filterDefs: Array<{ id: 'all' | AnnotationType; label: string }> = [
      { id: 'highlight', label: `Resaltar (${counts.highlight})` },
      { id: 'underline', label: `Subrayar (${counts.underline})` },
      { id: 'comment', label: `Comentario (${counts.comment})` },
    ];

    for (const f of filterDefs) {
      const btn = document.createElement('button');
      btn.className = `markview-annotations-filter-btn ${this.annotationFilter === f.id ? 'markview-annotations-filter-btn--active' : ''}`;
      btn.textContent = f.label;
      btn.addEventListener('click', () => {
        this.annotationFilter = this.annotationFilter === f.id ? 'all' : f.id;
        this.render();
      });
      filters.appendChild(btn);
    }
    panel.appendChild(filters);

    // Export / Import toolbar
    const ioBar = document.createElement('div');
    ioBar.className = 'markview-annotations-io';

    const exportJsonBtn = document.createElement('button');
    exportJsonBtn.className = 'markview-annotations-io-btn';
    exportJsonBtn.textContent = 'Exportar JSON';
    exportJsonBtn.addEventListener('click', () => {
      if (!this.annotationsManager) return;
      const blob = new Blob([this.annotationsManager.exportAsJSON()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `markview-annotations-${Date.now()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    const importInput = document.createElement('input');
    importInput.type = 'file';
    importInput.accept = '.json,application/json';
    importInput.style.display = 'none';
    importInput.addEventListener('change', async () => {
      const file = importInput.files?.[0];
      if (!file || !this.annotationsManager) return;
      try {
        const text = await file.text();
        await this.annotationsManager.importFromJSON(text);
      } catch (err) {
        logger.error('[Annotations] Failed to import JSON:', err);
      } finally {
        importInput.value = '';
      }
    });

    const importJsonBtn = document.createElement('button');
    importJsonBtn.className = 'markview-annotations-io-btn';
    importJsonBtn.textContent = 'Importar JSON';
    importJsonBtn.addEventListener('click', () => importInput.click());

    const copyMdBtn = document.createElement('button');
    copyMdBtn.className = 'markview-annotations-io-btn';
    copyMdBtn.textContent = 'Copiar MD';
    copyMdBtn.addEventListener('click', async () => {
      if (!this.annotationsManager) return;
      try {
        await navigator.clipboard.writeText(this.annotationsManager.exportAsMarkdown());
        const prev = copyMdBtn.textContent;
        copyMdBtn.textContent = '¡Copiado!';
        setTimeout(() => {
          copyMdBtn.textContent = prev;
        }, 1500);
      } catch (err) {
        logger.error('[Annotations] Failed to copy Markdown summary:', err);
      }
    });

    ioBar.appendChild(exportJsonBtn);
    ioBar.appendChild(importJsonBtn);
    ioBar.appendChild(copyMdBtn);
    ioBar.appendChild(importInput);
    panel.appendChild(ioBar);

    const visible =
      this.annotationFilter === 'all' ? all : all.filter(a => a.type === this.annotationFilter);

    if (visible.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'markview-toc-empty';
      empty.textContent = 'Selecciona texto en el documento para resaltar, subrayar o comentar.';
      panel.appendChild(empty);
      return panel;
    }

    for (const ann of visible) {
      const card = document.createElement('div');
      card.className = 'markview-annotation-card';
      card.style.borderLeft = `3px solid ${ann.color}`;
      card.addEventListener('click', () => {
        this.annotationsManager?.scrollToAnnotation(ann.id);
      });

      const quote = document.createElement('div');
      quote.className = 'markview-annotation-card-quote';
      quote.textContent = ann.text;
      card.appendChild(quote);

      if (ann.comment) {
        const note = document.createElement('div');
        note.className = 'markview-annotation-card-comment';
        note.textContent = ann.comment;
        card.appendChild(note);
      }

      const meta = document.createElement('div');
      meta.className = 'markview-annotation-card-meta';
      const typeLabel =
        ann.type === 'highlight' ? 'Highlight' : ann.type === 'underline' ? 'Underline' : 'Comment';
      const labelSpan = document.createElement('span');
      labelSpan.textContent = typeLabel;

      const delBtn = document.createElement('button');
      delBtn.className = 'markview-annotation-delete-btn';
      delBtn.textContent = 'Eliminar';
      delBtn.addEventListener('click', e => {
        e.stopPropagation();
        this.annotationsManager?.deleteAnnotation(ann.id);
      });

      meta.appendChild(labelSpan);
      meta.appendChild(delBtn);
      card.appendChild(meta);
      panel.appendChild(card);
    }

    return panel;
  }

  /**
   * Create sidebar header
   */
  private createHeader(): HTMLElement {
    const header = document.createElement('div');
    header.className = 'markview-toc-header';

    // Top row with title and controls
    const topRow = document.createElement('div');
    topRow.className = 'markview-toc-header-row';

    const title = document.createElement('h3');
    title.textContent = MESSAGES.toc.title;
    title.className = 'markview-toc-title';
    topRow.appendChild(title);
    this.headerButtonsCache.title = title;

    if (this.options.collapsible) {
      // Controls: Collapse/Expand all + Close button
      const controls = document.createElement('div');
      controls.className = 'markview-toc-controls';

      const collapseAllBtn = this.createIconButton(
        `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="7 13 12 18 17 13"/><polyline points="7 6 12 11 17 6"/></svg>`,
        'Colapsar todo',
        () => this.collapseAll()
      );
      const expandAllBtn = this.createIconButton(
        `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 11 12 6 7 11"/><polyline points="17 18 12 13 7 18"/></svg>`,
        'Expandir todo',
        () => this.expandAll()
      );

      const closeBtn = this.createIconButton(
        `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>`,
        MESSAGES.toc.close,
        () => {
          this.hide();
        }
      );
      controls.appendChild(expandAllBtn);
      controls.appendChild(collapseAllBtn);
      controls.appendChild(closeBtn);
      this.headerButtonsCache.close = closeBtn;

      topRow.appendChild(controls);
    }

    header.appendChild(topRow);

    // Search input for filtering outline headings & document text
    const searchWrap = document.createElement('div');
    searchWrap.className = 'markview-toc-search-wrap';
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'markview-toc-search';
    searchInput.placeholder = 'Buscar en esquema o texto...';
    searchInput.value = this.outlineSearchQuery;
    searchInput.addEventListener('input', () => {
      this.outlineSearchQuery = searchInput.value;
      this.filterOutlineTree();
      this.searchDocumentText();
    });
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter' && this.docSearchMatches.length > 0) {
        e.preventDefault();
        this.navigateDocMatch(e.shiftKey ? -1 : 1);
      }
    });

    const navRow = document.createElement('div');
    navRow.className = 'markview-toc-search-nav';
    const statusEl = document.createElement('span');
    statusEl.className = 'markview-toc-search-status';
    this.docSearchStatusEl = statusEl;

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'markview-toc-search-nav-btn';
    prevBtn.textContent = '▲';
    prevBtn.title = 'Coincidencia anterior';
    prevBtn.addEventListener('click', () => this.navigateDocMatch(-1));

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'markview-toc-search-nav-btn';
    nextBtn.textContent = '▼';
    nextBtn.title = 'Siguiente coincidencia';
    nextBtn.addEventListener('click', () => this.navigateDocMatch(1));

    navRow.appendChild(statusEl);
    navRow.appendChild(prevBtn);
    navRow.appendChild(nextBtn);

    searchWrap.appendChild(searchInput);
    searchWrap.appendChild(navRow);
    header.appendChild(searchWrap);

    return header;
  }

  /**
   * Create icon button helper
   */
  private createIconButton(icon: string, tooltip: string, onClick: () => void): HTMLElement {
    const button = document.createElement('button');
    button.className = 'btn btn-ghost btn-icon btn-sm';
    button.innerHTML = icon;
    button.title = tooltip;
    button.addEventListener('click', onClick);
    return button;
  }

  /**
   * Create TOC content
   */
  private createContent(): HTMLElement {
    const content = document.createElement('div');
    content.className = 'markview-toc-content';

    const nav = document.createElement('nav');
    nav.className = 'markview-toc-nav';

    if (this.headings.length > 0) {
      const list = this.createTocList();
      nav.appendChild(list);
    } else {
      // Show empty state message
      const emptyMessage = document.createElement('p');
      emptyMessage.className = 'markview-toc-empty';
      emptyMessage.textContent = MESSAGES.toc.noHeadings;
      nav.appendChild(emptyMessage);
    }

    content.appendChild(nav);
    return content;
  }

  /**
   * Create nested TOC list
   */
  private createTocList(): HTMLElement {
    const ul = document.createElement('ul');
    ul.className = 'markview-toc-list';

    let currentLevel = 1;
    let currentList: HTMLElement = ul;
    const listStack: HTMLElement[] = [ul];

    this.headings.forEach(heading => {
      // Handle nesting
      if (heading.level > currentLevel) {
        // Go deeper - create nested list
        while (heading.level > currentLevel) {
          const nestedUl = document.createElement('ul');
          nestedUl.className = 'markview-toc-list markview-toc-list--nested';

          // Append to last item in current list or to current list
          const lastItem = currentList.lastElementChild;
          if (lastItem) {
            lastItem.appendChild(nestedUl);
            // Mark parent as having children
            lastItem.classList.add('markview-toc-item--has-children');
          } else {
            currentList.appendChild(nestedUl);
          }

          listStack.push(nestedUl);
          currentList = nestedUl;
          currentLevel++;
        }
      } else if (heading.level < currentLevel) {
        // Go shallower
        while (heading.level < currentLevel && listStack.length > 1) {
          listStack.pop();
          const lastList = listStack[listStack.length - 1];
          if (lastList) {
            currentList = lastList;
          }
          currentLevel--;
        }
      }

      // Create list item
      const li = this.createTocItem(heading);
      currentList.appendChild(li);
    });

    // Add collapse/expand toggles to parent items
    ul.querySelectorAll('.markview-toc-item--has-children').forEach(parentLi => {
      const id = (parentLi as HTMLElement).dataset.headingId || '';
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'markview-toc-collapse-btn';
      const isCollapsed = this.collapsedHeadingIds.has(id);
      toggleBtn.textContent = isCollapsed ? '▸' : '▾';
      if (isCollapsed) {
        parentLi.classList.add('markview-toc-item--collapsed');
      }
      toggleBtn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        if (this.collapsedHeadingIds.has(id)) {
          this.collapsedHeadingIds.delete(id);
          parentLi.classList.remove('markview-toc-item--collapsed');
          toggleBtn.textContent = '▾';
        } else {
          this.collapsedHeadingIds.add(id);
          parentLi.classList.add('markview-toc-item--collapsed');
          toggleBtn.textContent = '▸';
        }
      });
      parentLi.insertBefore(toggleBtn, parentLi.firstChild);
    });

    return ul;
  }

  private collapseAll(): void {
    if (!this.container) return;
    this.container.querySelectorAll('.markview-toc-item--has-children').forEach(li => {
      const id = (li as HTMLElement).dataset.headingId;
      if (id) this.collapsedHeadingIds.add(id);
      li.classList.add('markview-toc-item--collapsed');
      const btn = li.querySelector(':scope > .markview-toc-collapse-btn');
      if (btn) btn.textContent = '▸';
    });
  }

  private expandAll(): void {
    if (!this.container) return;
    this.collapsedHeadingIds.clear();
    this.container.querySelectorAll('.markview-toc-item--has-children').forEach(li => {
      li.classList.remove('markview-toc-item--collapsed');
      const btn = li.querySelector(':scope > .markview-toc-collapse-btn');
      if (btn) btn.textContent = '▾';
    });
  }

  private filterOutlineTree(): void {
    if (!this.container) return;
    const query = this.outlineSearchQuery.trim().toLowerCase();
    const items = Array.from(this.container.querySelectorAll('.markview-toc-item')) as HTMLElement[];

    if (!query) {
      items.forEach(item => {
        item.style.display = '';
      });
      return;
    }

    items.forEach(item => {
      const link = item.querySelector(':scope > .markview-toc-link');
      const text = (link?.textContent || '').toLowerCase();
      const matches = text.includes(query);
      item.style.display = matches ? '' : 'none';
      if (matches) {
        // Ensure ancestor items stay visible and expanded while searching
        let parent = item.parentElement?.closest('.markview-toc-item') as HTMLElement | null;
        while (parent) {
          parent.style.display = '';
          parent.classList.remove('markview-toc-item--collapsed');
          parent = parent.parentElement?.closest('.markview-toc-item') as HTMLElement | null;
        }
      }
    });
  }

  private clearDocumentSearchHighlights(): void {
    const container = document.getElementById('markview-container');
    if (container) {
      container.querySelectorAll('mark.markview-search-match').forEach(mark => {
        const parent = mark.parentNode;
        if (parent) {
          parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
          parent.normalize();
        }
      });
    }
    this.docSearchMatches = [];
    this.docSearchIndex = -1;
    if (this.docSearchStatusEl) {
      this.docSearchStatusEl.textContent = '';
    }
  }

  private searchDocumentText(): void {
    this.clearDocumentSearchHighlights();
    const query = this.outlineSearchQuery.trim();
    if (query.length < 2) return;

    const container = document.getElementById('markview-container');
    if (!container) return;

    const lowerQuery = query.toLowerCase();
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let node: Text | null;

    while ((node = walker.nextNode() as Text | null)) {
      const parentTag = node.parentElement?.tagName;
      if (parentTag === 'SCRIPT' || parentTag === 'STYLE') continue;
      if (node.data.toLowerCase().includes(lowerQuery)) {
        textNodes.push(node);
      }
    }

    for (const textNode of textNodes) {
      const text = textNode.data;
      const lowerText = text.toLowerCase();
      let startIdx = 0;
      let idx: number;
      const frag = document.createDocumentFragment();

      while ((idx = lowerText.indexOf(lowerQuery, startIdx)) !== -1) {
        if (idx > startIdx) {
          frag.appendChild(document.createTextNode(text.slice(startIdx, idx)));
        }
        const mark = document.createElement('mark');
        mark.className = 'markview-search-match';
        mark.textContent = text.slice(idx, idx + query.length);
        frag.appendChild(mark);
        this.docSearchMatches.push(mark);
        startIdx = idx + query.length;
      }

      if (startIdx < text.length) {
        frag.appendChild(document.createTextNode(text.slice(startIdx)));
      }
      textNode.parentNode?.replaceChild(frag, textNode);
    }

    if (this.docSearchMatches.length > 0) {
      this.docSearchIndex = 0;
      this.activateDocMatch(0);
    } else if (this.docSearchStatusEl) {
      this.docSearchStatusEl.textContent = '0 resultados';
    }
  }

  private navigateDocMatch(delta: number): void {
    if (this.docSearchMatches.length === 0) return;
    const len = this.docSearchMatches.length;
    this.docSearchIndex = (this.docSearchIndex + delta + len) % len;
    this.activateDocMatch(this.docSearchIndex);
  }

  private activateDocMatch(index: number): void {
    this.docSearchMatches.forEach(m => m.classList.remove('markview-search-match--active'));
    const current = this.docSearchMatches[index];
    if (current) {
      current.classList.add('markview-search-match--active');
      current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (this.docSearchStatusEl) {
      this.docSearchStatusEl.textContent = `${index + 1} / ${this.docSearchMatches.length}`;
    }
  }

  /**
   * Create a TOC item
   */
  private createTocItem(heading: TocHeading): HTMLElement {
    const li = document.createElement('li');
    li.className = 'markview-toc-item';
    li.dataset.headingId = heading.id;
    li.dataset.level = heading.level.toString();

    const link = document.createElement('a');
    link.href = `#${heading.id}`;
    link.className = 'markview-toc-link';
    link.textContent = heading.text;
    link.title = heading.text; // Show full text on hover

    // Smooth scroll on click
    link.addEventListener('click', e => {
      e.preventDefault();
      this.scrollToHeading(heading);
    });

    li.appendChild(link);
    return li;
  }

  /**
   * Build cache of TOC items for fast lookup
   */
  private buildTocItemsCache(): void {
    if (!this.container) return;

    const items = this.container.querySelectorAll('[data-heading-id]');
    items.forEach(item => {
      const headingId = (item as HTMLElement).dataset.headingId;
      if (headingId) {
        this.tocItemsCache.set(headingId, item);
      }
    });
  }

  /**
   * Scroll to heading with smooth animation
   */
  private scrollToHeading(heading: TocHeading): void {
    // Disable scroll spy temporarily during programmatic scroll
    this.isScrollingProgrammatically = true;
    this.targetHeadingId = heading.id;

    // Clear any existing timeout
    if (this.scrollTimeout !== null) {
      window.clearTimeout(this.scrollTimeout);
    }

    // Update active state immediately
    this.setActiveHeading(heading.id);

    // Scroll to the heading
    heading.element.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });

    // Re-enable scroll spy after scroll completes
    // Use longer timeout to ensure scroll completes and intersection observer settles
    this.scrollTimeout = window.setTimeout(() => {
      this.isScrollingProgrammatically = false;

      // Re-validate active heading after scroll completes
      // This ensures the correct heading stays active
      if (this.targetHeadingId) {
        this.setActiveHeading(this.targetHeadingId);
      }

      this.targetHeadingId = null;
      this.scrollTimeout = null;
    }, 1500);
  }

  /**
   * Disable scroll spy to prevent IntersectionObserver interference
   * Used before programmatic scrolling (e.g., URL fragment navigation)
   */
  disableScrollSpy(): void {
    this.isScrollingProgrammatically = true;
    logger.log('[TocSidebar] Scroll spy disabled');
  }

  /**
   * Sync active heading from external source (e.g., URL fragment)
   * Disables scroll spy temporarily to prevent interference
   */
  syncActiveHeading(headingId: string): void {
    logger.log('[TocSidebar] Syncing active heading from external source:', headingId);

    // Disable scroll spy temporarily (may already be disabled)
    this.isScrollingProgrammatically = true;
    this.targetHeadingId = headingId;

    // Set active state if changed
    if (this.activeHeadingId !== headingId) {
      this.setActiveHeading(headingId);
    }

    // Re-enable scroll spy after scroll animation settles
    if (this.scrollTimeout !== null) {
      window.clearTimeout(this.scrollTimeout);
    }
    this.scrollTimeout = window.setTimeout(() => {
      this.isScrollingProgrammatically = false;
      this.targetHeadingId = null;
      this.scrollTimeout = null;
      logger.log('[TocSidebar] Scroll spy re-enabled');
    }, 1500);
  }

  /**
   * Set active heading
   */
  private setActiveHeading(id: string): void {
    if (this.activeHeadingId === id) return;

    // Remove previous active (use cache for fast lookup)
    if (this.activeHeadingId) {
      const prevItem = this.tocItemsCache.get(this.activeHeadingId);
      if (prevItem) {
        prevItem.classList.remove('markview-toc-item--active');
      }
    }

    // Set new active (use cache for fast lookup)
    this.activeHeadingId = id;
    const newItem = this.tocItemsCache.get(id);
    if (newItem) {
      newItem.classList.add('markview-toc-item--active');

      // Only scroll into view if item is not visible (avoid nested smooth scrolling lag)
      const containerRect = this.container?.getBoundingClientRect();
      const itemRect = newItem.getBoundingClientRect();

      if (
        containerRect &&
        (itemRect.top < containerRect.top || itemRect.bottom > containerRect.bottom)
      ) {
        // Item is outside viewport, scroll it into view (instant, not smooth)
        newItem.scrollIntoView({
          behavior: 'auto', // Changed from 'smooth' to 'auto' for instant scroll
          block: 'nearest',
        });
      }
    }
  }

  /**
   * Setup scroll spy to highlight current section
   */
  private setupScrollSpy(): void {
    const options = {
      rootMargin: '-80px 0px -80% 0px',
      threshold: [0, 0.1, 0.5, 1],
    };

    this.intersectionObserver = new IntersectionObserver(entries => {
      // Skip if we're programmatically scrolling
      if (this.isScrollingProgrammatically) {
        return;
      }

      // Cancel any pending update
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
      }

      // Batch DOM updates using requestAnimationFrame for better performance
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;

        // Find the most visible heading
        const visibleEntries = entries.filter(entry => entry.isIntersecting);

        if (visibleEntries.length > 0) {
          // Find entry with highest intersection ratio
          const mostVisibleEntry = visibleEntries.reduce((prev, curr) =>
            curr.intersectionRatio > prev.intersectionRatio ? curr : prev
          );

          const id = (mostVisibleEntry.target as HTMLElement).id;
          this.setActiveHeading(id);
        }
      });
    }, options);

    // Observe all headings
    this.headings.forEach(heading => {
      this.intersectionObserver?.observe(heading.element);
    });
  }

  /**
   * Setup keyboard shortcut (Ctrl+Shift+L or Cmd+Shift+L)
   * L for List/sidenav
   * Changed from Ctrl+Shift+T to avoid conflict with browser's "Reopen closed tab"
   * Changed from Ctrl+Shift+O to avoid conflict with browser's "Open Bookmark Manager"
   */
  private setupKeyboardShortcut(): void {
    keyboardManager.register('toc-sidebar', {
      key: 'L',
      ctrl: true,
      shift: true,
      description: MESSAGES.toc.title,
      action: () => {
        if (this.container?.style.display === 'none') {
          this.show();
        } else {
          this.hide();
        }
      },
    });

    logger.log('[TocSidebar] Keyboard shortcut registered: Ctrl+Shift+L / Cmd+Shift+L');
  }

  /**
   * Show the sidebar
   */
  show(): void {
    if (this.container) {
      // Remove display style to let CSS handle it (display: flex from CSS)
      this.container.style.display = '';
      this.adjustContentMargin(true);

      // Update storage to sync with popup
      updateSetting('tocVisible', true);

      // Dispatch event to hide toggle button
      document.dispatchEvent(new CustomEvent('markview:tocShown'));
    }
  }

  /**
   * Hide the sidebar
   */
  hide(): void {
    if (this.container) {
      this.container.style.display = 'none';
      this.adjustContentMargin(false);

      // Update storage to sync with popup
      updateSetting('tocVisible', false);

      // Dispatch event to show toggle button
      document.dispatchEvent(new CustomEvent('markview:tocHidden'));
    }
  }

  /**
   * Setup listeners for raw view mode changes
   */
  private setupRawViewListeners(): void {
    // When raw view is enabled, show "not supported" message
    document.addEventListener('markview:rawViewEnabled', () => {
      logger.log('[TocSidebar] Received markview:rawViewEnabled event');
      this.showRawViewMessage();
    });

    // When raw view is disabled, restore TOC functionality
    document.addEventListener('markview:rawViewDisabled', () => {
      logger.log('[TocSidebar] Received markview:rawViewDisabled event');
      this.updateContent();
    });
  }

  /**
   * Show message that TOC is not supported in raw view
   */
  private showRawViewMessage(): void {
    logger.log('[TocSidebar] Showing raw view message');
    if (!this.container) {
      logger.warn('[TocSidebar] Cannot show raw view message: container is null');
      return;
    }

    // IMPORTANT: Save resize handle before clearing
    const resizeHandleElement = this.resizeHandle?.getElement();
    if (resizeHandleElement && resizeHandleElement.parentNode === this.container) {
      this.container.removeChild(resizeHandleElement);
      logger.log('[TocSidebar] Temporarily removed resize handle before showing raw message');
    }

    // Clear current content
    this.container.innerHTML = '';

    // Create header
    const header = this.createHeader();
    this.container.appendChild(header);

    // Create message container
    const messageContainer = document.createElement('div');
    messageContainer.className = 'markview-toc-raw-message-container';

    const icon = document.createElement('div');
    icon.className = 'markview-toc-raw-icon';
    icon.textContent = '📝';

    const title = document.createElement('h3');
    title.className = 'markview-toc-raw-title';
    title.textContent = MESSAGES.toc.rawModeTitle;

    const message = document.createElement('p');
    message.className = 'markview-toc-raw-message';
    message.textContent = MESSAGES.toc.rawModeMessage;

    messageContainer.appendChild(icon);
    messageContainer.appendChild(title);
    messageContainer.appendChild(message);

    this.container.appendChild(messageContainer);

    // IMPORTANT: Re-append resize handle after content
    if (resizeHandleElement) {
      this.container.appendChild(resizeHandleElement);
      logger.log('[TocSidebar] Re-appended resize handle after showing raw message');
    }
  }

  /**
   * Handle resize in progress
   * Called on every frame during drag
   */
  private handleResize(newWidth: number): void {
    // Update current width
    this.currentWidth = newWidth;

    // Update sidebar visual width
    if (this.container) {
      this.container.style.width = `${newWidth}px`;
    }

    // Update content margin in real-time
    this.adjustContentMargin(true);

    logger.log('[TocSidebar] Resizing to:', newWidth);
  }

  /**
   * Handle resize end
   * Called once when drag completes
   */
  private async handleResizeEnd(finalWidth: number): Promise<void> {
    // Update current width
    this.currentWidth = finalWidth;

    // Persist to storage
    await updateSetting('tocWidth', finalWidth);

    logger.log('[TocSidebar] Width saved:', finalWidth);
  }

  /**
   * Adjust content margin to make room for sidebar
   */
  private adjustContentMargin(visible: boolean): void {
    const side = this.options.position === 'left' ? 'left' : 'right';

    if (visible) {
      // Add extra spacing: sidebar width + gap (10px)
      const margin = this.currentWidth + 10;
      setContentMargin(side, margin);
    } else {
      // When sidebar is hidden, clear the margin completely
      clearContentMargin(side);
    }

    // Reapply layout settings to update container width/margins based on new sidebar state
    getSettings().then(settings => {
      applyLayoutSettings({
        centered: settings.centered,
        maxWidth: settings.maxWidth,
        fontSize: settings.fontSize,
        lineHeight: settings.lineHeight,
        fontFamily: settings.fontFamily,
      });
    });
  }

  /**
   * Update TOC when content changes
   */
  updateContent(): void {
    logger.log('[TocSidebar] Updating content...');

    // Disconnect observer
    this.intersectionObserver?.disconnect();

    // Re-extract headings
    this.extractHeadings();

    // Always render (even if no headings, to show header)
    this.render();

    // Setup scroll spy only if we have headings
    if (this.headings.length > 0) {
      this.setupScrollSpy();
    } else {
      logger.log('[TocSidebar] No headings found in document');
    }
  }

  /**
   * Update language for all UI text
   */
  private updateLanguage(): void {
    logger.log('[TocSidebar] Updating language');

    // Update header title and buttons
    if (this.headerButtonsCache.title) {
      this.headerButtonsCache.title.textContent = MESSAGES.toc.title;
    }
    if (this.headerButtonsCache.close) {
      this.headerButtonsCache.close.title = MESSAGES.toc.close;
    }

    // Update empty state message if visible
    const emptyMessage = this.container?.querySelector('.markview-toc-empty');
    if (emptyMessage) {
      emptyMessage.textContent = MESSAGES.toc.noHeadings;
    }

    // Update raw mode message if visible
    const rawTitle = this.container?.querySelector('.markview-toc-raw-title');
    if (rawTitle) {
      rawTitle.textContent = MESSAGES.toc.rawModeTitle;
    }
    const rawMessage = this.container?.querySelector('.markview-toc-raw-message');
    if (rawMessage) {
      rawMessage.textContent = MESSAGES.toc.rawModeMessage;
    }
  }

  /**
   * Destroy the sidebar
   */
  destroy(): void {
    // Clear any pending timeout
    if (this.scrollTimeout !== null) {
      window.clearTimeout(this.scrollTimeout);
      this.scrollTimeout = null;
    }

    // Cancel any pending animation frame
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    // Disconnect observer
    this.intersectionObserver?.disconnect();

    // Clear cache
    this.tocItemsCache.clear();

    // Clean up resize handle
    if (this.resizeHandle) {
      this.resizeHandle.destroy();
      this.resizeHandle = null;
    }

    // Unregister keyboard shortcut
    keyboardManager.unregister('toc-sidebar');

    // Remove container
    if (this.container) {
      this.container.remove();
      this.container = null;
    }

    // Reset content margin
    this.adjustContentMargin(false);
  }
}

/**
 * Factory function to create TOC sidebar
 */
export async function createTocSidebar(options: TocSidebarOptions = {}): Promise<TocSidebar> {
  // Load saved width from settings
  const settings = await getSettings();
  const mergedOptions = {
    ...options,
    width: options.width ?? settings.tocWidth ?? 250,
  };

  const sidebar = new TocSidebar(mergedOptions);
  await sidebar.initialize();
  return sidebar;
}
