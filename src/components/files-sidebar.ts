/**
 * Left-side Local Folder Explorer (Files Sidebar)
 * Allows opening a local folder via File System Access API, filtering .md files,
 * navigating [[WikiLinks]], and toggling visibility to maximize reading width.
 */

import { renderMarkdown } from '@core/markdown';
import { setDocumentHTML } from '@core/sanitize-document-html';
import { getSettings } from '@core/storage';
import { applyLayoutSettings, clearContentMargin, extractMarkdownSource, setContentMargin } from '@utils/dom';
import { logger } from '@utils/logger';
import { showNotification } from '@utils/notification';

const FS_DB_NAME = 'markview-fs-handles';
const FS_STORE_NAME = 'handles';
const FS_DIR_KEY = 'lastDirectoryHandle';

function openFsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(FS_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(FS_STORE_NAME)) {
        req.result.createObjectStore(FS_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveDirHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openFsDb();
    const tx = db.transaction(FS_STORE_NAME, 'readwrite');
    tx.objectStore(FS_STORE_NAME).put(handle, FS_DIR_KEY);
  } catch (err) {
    logger.warn('[FilesSidebar] Could not persist directory handle:', err);
  }
}

async function loadDirHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openFsDb();
    return await new Promise(resolve => {
      const tx = db.transaction(FS_STORE_NAME, 'readonly');
      const req = tx.objectStore(FS_STORE_NAME).get(FS_DIR_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

interface LocalFileEntry {
  name: string;
  path: string;
  handle: FileSystemFileHandle;
}

export class FilesSidebar {
  private container: HTMLElement | null = null;
  private toggleBtn: HTMLButtonElement | null = null;
  private isVisible: boolean = true;
  private width: number = 260;
  private folderName: string = '';
  private files: LocalFileEntry[] = [];
  private activeFilePath: string = '';
  private searchQuery: string = '';
  private collapsedFolders: Set<string> = new Set();
  private navHistory: string[] = ['__initial__'];
  private navIndex: number = 0;
  private previewPopover: HTMLElement | null = null;
  private previewHoverTimer: number | null = null;
  private previewHideTimer: number | null = null;
  private savedDirHandle: FileSystemDirectoryHandle | null = null;
  private needsPermission: boolean = false;

  constructor() {
    this.setupWikiLinkListener();
    this.setupPopStateListener();
  }

  initialize(): void {
    this.createSidebar();
    this.createToggleButton();
    this.render();
    this.updateVisibility();
    this.tryRestoreSavedFolder();
    logger.log('[FilesSidebar] Initialized on left');
  }

  private async tryRestoreSavedFolder(): Promise<void> {
    const handle = await loadDirHandle();
    if (!handle) {
      showNotification(
        'Para navegar entre notas [[WikiLink]] y ver el árbol de archivos, pulsa "Abrir carpeta" a la izquierda.',
        'info',
        5000
      );
      return;
    }

    this.savedDirHandle = handle;
    this.folderName = handle.name;

    try {
      const qPerm = (handle as unknown as { queryPermission?: (o: { mode: string }) => Promise<string> })
        .queryPermission;
      const perm = qPerm ? await qPerm.call(handle, { mode: 'read' }) : 'prompt';
      if (perm === 'granted') {
        this.needsPermission = false;
        await this.loadFromDirHandle(handle);
      } else {
        this.needsPermission = true;
        this.render();
        showNotification(
          `Permiso necesario para leer la carpeta "${handle.name}". Pulsa "Restaurar acceso" en el panel izquierdo.`,
          'info',
          5000
        );
      }
    } catch {
      this.needsPermission = true;
      this.render();
    }
  }

  private async requestSavedFolderPermission(): Promise<void> {
    if (!this.savedDirHandle) return;
    try {
      const reqPerm = (
        this.savedDirHandle as unknown as { requestPermission?: (o: { mode: string }) => Promise<string> }
      ).requestPermission;
      const perm = reqPerm ? await reqPerm.call(this.savedDirHandle, { mode: 'read' }) : 'denied';
      if (perm === 'granted') {
        this.needsPermission = false;
        await this.loadFromDirHandle(this.savedDirHandle);
      }
    } catch (err) {
      logger.error('[FilesSidebar] Permission request failed:', err);
    }
  }

  private async loadFromDirHandle(dirHandle: FileSystemDirectoryHandle): Promise<void> {
    this.folderName = dirHandle.name;
    this.files = [];
    await this.scanDirectory(dirHandle, '');
    this.files.sort((a, b) => a.path.localeCompare(b.path));
    this.render();
  }

  private createSidebar(): void {
    this.container = document.createElement('aside');
    this.container.id = 'markview-files-sidebar';
    this.container.className = 'markview-files-sidebar';
    this.container.style.width = `${this.width}px`;
    document.body.appendChild(this.container);
  }

  private createToggleButton(): void {
    this.toggleBtn = document.createElement('button');
    this.toggleBtn.id = 'markview-files-toggle';
    this.toggleBtn.className = 'markview-files-toggle';
    this.toggleBtn.title = 'Mostrar explorador de archivos';
    this.toggleBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`;
    this.toggleBtn.addEventListener('click', () => this.show());
    document.body.appendChild(this.toggleBtn);
  }

  show(): void {
    this.isVisible = true;
    this.updateVisibility();
  }

  hide(): void {
    this.isVisible = false;
    this.updateVisibility();
  }

  private updateVisibility(): void {
    if (this.container) {
      this.container.style.display = this.isVisible ? 'flex' : 'none';
    }
    if (this.toggleBtn) {
      this.toggleBtn.style.display = this.isVisible ? 'none' : 'flex';
    }

    if (this.isVisible) {
      setContentMargin('left', this.width + 10);
    } else {
      clearContentMargin('left');
    }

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

  private render(): void {
    if (!this.container) return;
    this.container.innerHTML = '';

    const topBar = document.createElement('div');
    topBar.className = 'markview-files-topbar';

    const title = document.createElement('span');
    title.className = 'markview-files-title';
    title.textContent = 'Archivos';

    const navControls = document.createElement('div');
    navControls.style.display = 'flex';
    navControls.style.alignItems = 'center';
    navControls.style.gap = '2px';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'btn btn-ghost btn-icon btn-sm';
    backBtn.title = 'Nota anterior';
    backBtn.textContent = '←';
    backBtn.disabled = this.navIndex <= 0;
    backBtn.addEventListener('click', () => this.goBack());

    const forwardBtn = document.createElement('button');
    forwardBtn.type = 'button';
    forwardBtn.className = 'btn btn-ghost btn-icon btn-sm';
    forwardBtn.title = 'Nota siguiente';
    forwardBtn.textContent = '→';
    forwardBtn.disabled = this.navIndex >= this.navHistory.length - 1;
    forwardBtn.addEventListener('click', () => this.goForward());

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost btn-icon btn-sm';
    closeBtn.title = 'Ocultar explorador';
    closeBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>`;
    closeBtn.addEventListener('click', () => this.hide());

    navControls.appendChild(backBtn);
    navControls.appendChild(forwardBtn);
    navControls.appendChild(closeBtn);

    topBar.appendChild(title);
    topBar.appendChild(navControls);
    this.container.appendChild(topBar);

    const panel = document.createElement('div');
    panel.className = 'markview-files-panel';

    const header = document.createElement('div');
    header.className = 'markview-files-header';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'markview-files-open-btn';
    openBtn.textContent = this.folderName ? `📁 ${this.folderName}` : 'Abrir carpeta';
    openBtn.title = 'Seleccionar carpeta local con archivos Markdown';
    openBtn.addEventListener('click', () => this.openLocalFolder());
    header.appendChild(openBtn);

    if (this.files.length > 0) {
      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'markview-toc-search';
      searchInput.placeholder = 'Filtrar archivos...';
      searchInput.value = this.searchQuery;
      searchInput.addEventListener('input', () => {
        this.searchQuery = searchInput.value;
        this.render();
      });
      header.appendChild(searchInput);
    }

    panel.appendChild(header);

    if (this.needsPermission && this.savedDirHandle) {
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'markview-files-open-btn';
      restoreBtn.textContent = `🔓 Restaurar acceso (${this.savedDirHandle.name})`;
      restoreBtn.addEventListener('click', () => this.requestSavedFolderPermission());
      header.appendChild(restoreBtn);
    }

    if (this.files.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'markview-toc-empty';
      empty.textContent = this.needsPermission
        ? `Falta permiso de lectura para "${this.folderName}". Pulsa "Restaurar acceso" arriba.`
        : 'Abre una carpeta local para navegar entre tus notas .md y usar [[WikiLinks]].';
      panel.appendChild(empty);
    } else {
      const q = this.searchQuery.trim().toLowerCase();
      const filtered = q ? this.files.filter(f => f.path.toLowerCase().includes(q)) : this.files;
      const treeEl = this.buildFolderTreeElement(filtered, !!q);
      panel.appendChild(treeEl);
    }

    this.container.appendChild(panel);
  }

  private buildFolderTreeElement(entries: LocalFileEntry[], expandAll: boolean): HTMLElement {
    interface FolderNode {
      folders: Map<string, FolderNode>;
      files: LocalFileEntry[];
    }
    const root: FolderNode = { folders: new Map(), files: [] };

    for (const entry of entries) {
      const parts = entry.path.split('/');
      let curr = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const dirName = parts[i]!;
        if (!curr.folders.has(dirName)) {
          curr.folders.set(dirName, { folders: new Map(), files: [] });
        }
        curr = curr.folders.get(dirName)!;
      }
      curr.files.push(entry);
    }

    const renderNode = (node: FolderNode, prefix: string): HTMLUListElement => {
      const ul = document.createElement('ul');
      ul.className = 'markview-files-list';

      const sortedDirs = Array.from(node.folders.entries()).sort(([a], [b]) => a.localeCompare(b));
      for (const [dirName, childNode] of sortedDirs) {
        const dirPath = prefix ? `${prefix}/${dirName}` : dirName;
        const isCollapsed = !expandAll && this.collapsedFolders.has(dirPath);

        const li = document.createElement('li');
        li.className = 'markview-folder-item';

        const row = document.createElement('div');
        row.className = 'markview-folder-row';
        row.textContent = `${isCollapsed ? '▸' : '▾'} 📁 ${dirName}`;
        row.addEventListener('click', () => {
          if (this.collapsedFolders.has(dirPath)) {
            this.collapsedFolders.delete(dirPath);
          } else {
            this.collapsedFolders.add(dirPath);
          }
          this.render();
        });
        li.appendChild(row);

        if (!isCollapsed) {
          const childUl = renderNode(childNode, dirPath);
          childUl.classList.add('markview-files-list--nested');
          li.appendChild(childUl);
        }
        ul.appendChild(li);
      }

      for (const entry of node.files) {
        const li = document.createElement('li');
        li.className = `markview-file-item ${entry.path === this.activeFilePath ? 'markview-file-item--active' : ''}`;
        li.textContent = `📄 ${entry.name}`;
        li.title = entry.path;
        li.addEventListener('click', () => this.loadLocalFile(entry));
        ul.appendChild(li);
      }

      return ul;
    };

    return renderNode(root, '');
  }

  private async openLocalFolder(): Promise<void> {
    try {
      const picker = (
        window as unknown as {
          showDirectoryPicker?: (opts?: {
            startIn?: FileSystemHandle | 'documents' | 'desktop' | 'downloads';
          }) => Promise<FileSystemDirectoryHandle>;
        }
      ).showDirectoryPicker;
      if (!picker) {
        logger.warn('[FilesSidebar] File System Access API not supported in this context');
        return;
      }
      const dirHandle = await picker({
        startIn: this.savedDirHandle ?? 'documents',
      });
      this.savedDirHandle = dirHandle;
      this.needsPermission = false;
      await saveDirHandle(dirHandle);
      await this.loadFromDirHandle(dirHandle);
    } catch (err) {
      logger.log('[FilesSidebar] Folder selection cancelled or failed:', err);
    }
  }

  private async scanDirectory(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
    const entries = (dir as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values();
    for await (const handle of entries) {
      if (handle.name.startsWith('.') || handle.name === 'node_modules') continue;
      const relPath = prefix ? `${prefix}/${handle.name}` : handle.name;
      if (handle.kind === 'directory') {
        await this.scanDirectory(handle as FileSystemDirectoryHandle, relPath);
      } else if (handle.kind === 'file' && /\.(md|markdown|mkd|mdx)$/i.test(handle.name)) {
        this.files.push({
          name: handle.name,
          path: relPath,
          handle: handle as FileSystemFileHandle,
        });
      }
    }
  }

  private async loadLocalFile(entry: LocalFileEntry, recordHistory = true): Promise<void> {
    try {
      const file = await entry.handle.getFile();
      const content = await file.text();
      this.activeFilePath = entry.path;

      if (recordHistory) {
        this.navHistory = this.navHistory.slice(0, this.navIndex + 1);
        this.navHistory.push(entry.path);
        this.navIndex = this.navHistory.length - 1;
        try {
          history.pushState({ markviewFilePath: entry.path }, '');
        } catch {
          // Ignore pushState restrictions if any
        }
      }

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
      logger.error('[FilesSidebar] Failed to load file:', entry.path, err);
    }
  }

  private goBack(): void {
    if (this.navIndex <= 0) return;
    this.navIndex--;
    this.navigateToHistoryIndex(this.navIndex);
  }

  private goForward(): void {
    if (this.navIndex >= this.navHistory.length - 1) return;
    this.navIndex++;
    this.navigateToHistoryIndex(this.navIndex);
  }

  private navigateToHistoryIndex(index: number): void {
    const target = this.navHistory[index];
    if (!target) return;
    if (target === '__initial__') {
      this.restoreInitialDocument();
      return;
    }
    const entry = this.files.find(f => f.path === target);
    if (entry) {
      this.loadLocalFile(entry, false);
    }
  }

  private restoreInitialDocument(): void {
    const original = extractMarkdownSource();
    if (!original) return;
    this.activeFilePath = '';
    const filename = decodeURIComponent(window.location.pathname.split('/').pop() || 'document.md');
    document.dispatchEvent(
      new CustomEvent('markview:loadFile', {
        detail: {
          content: original,
          filename,
        },
      })
    );
    this.render();
  }

  private setupPopStateListener(): void {
    window.addEventListener('popstate', e => {
      const state = e.state as { markviewFilePath?: string } | null;
      if (state?.markviewFilePath) {
        const idx = this.navHistory.lastIndexOf(state.markviewFilePath);
        if (idx !== -1) this.navIndex = idx;
        const entry = this.files.find(f => f.path === state.markviewFilePath);
        if (entry) {
          this.loadLocalFile(entry, false);
        }
      } else if (this.activeFilePath) {
        this.navIndex = 0;
        this.restoreInitialDocument();
      }
    });
  }

  private setupWikiLinkListener(): void {
    document.addEventListener('click', e => {
      const target = (e.target as HTMLElement).closest(
        'a.markview-wikilink'
      ) as HTMLAnchorElement | null;
      if (!target) return;

      if (this.files.length === 0) {
        e.preventDefault();
        this.show();
        showNotification(
          this.needsPermission
            ? `Pulsa "Restaurar acceso" en el panel izquierdo para abrir [[${target.dataset.wikilink}]].`
            : 'Pulsa "Abrir carpeta" en el panel izquierdo para navegar entre [[WikiLinks]].',
          'info',
          4000
        );
        return;
      }

      const noteName = (target.dataset.wikilink || '').trim().toLowerCase();
      if (!noteName) return;

      const match = this.files.find(f => {
        const base = f.name.replace(/\.(md|markdown|mkd|mdx)$/i, '').toLowerCase();
        const pathNoExt = f.path.replace(/\.(md|markdown|mkd|mdx)$/i, '').toLowerCase();
        return base === noteName || pathNoExt === noteName;
      });

      if (match) {
        e.preventDefault();
        this.hideWikiLinkPreview();
        this.loadLocalFile(match);
      } else {
        e.preventDefault();
        this.show();
        showNotification(
          `No se encontró "[[${target.dataset.wikilink}]]" en "${this.folderName}". Pulsa "Abrir carpeta" y sube a una carpeta superior (la bóveda raíz).`,
          'info',
          5000
        );
      }
    });

    document.addEventListener('mouseover', e => {
      const target = (e.target as HTMLElement).closest(
        'a.markview-wikilink'
      ) as HTMLAnchorElement | null;
      if (!target || this.files.length === 0) return;

      if (this.previewHideTimer !== null) {
        window.clearTimeout(this.previewHideTimer);
        this.previewHideTimer = null;
      }

      const noteName = (target.dataset.wikilink || '').trim().toLowerCase();
      if (!noteName) return;

      const match = this.files.find(f => {
        const base = f.name.replace(/\.(md|markdown|mkd|mdx)$/i, '').toLowerCase();
        const pathNoExt = f.path.replace(/\.(md|markdown|mkd|mdx)$/i, '').toLowerCase();
        return base === noteName || pathNoExt === noteName;
      });
      if (!match) return;

      if (this.previewHoverTimer !== null) {
        window.clearTimeout(this.previewHoverTimer);
      }
      this.previewHoverTimer = window.setTimeout(() => {
        this.showWikiLinkPreview(match, target);
      }, 220);
    });

    document.addEventListener('mouseout', e => {
      const target = (e.target as HTMLElement).closest('a.markview-wikilink');
      if (!target) return;

      if (this.previewHoverTimer !== null) {
        window.clearTimeout(this.previewHoverTimer);
        this.previewHoverTimer = null;
      }
    });

    document.addEventListener('mousedown', e => {
      if (!this.previewPopover) return;
      const target = e.target as HTMLElement;
      if (
        !this.previewPopover.contains(target) &&
        !target.closest('a.markview-wikilink')
      ) {
        this.hideWikiLinkPreview();
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.previewPopover) {
        this.hideWikiLinkPreview();
      }
    });
  }

  private hideWikiLinkPreview(): void {
    this.previewPopover?.remove();
    this.previewPopover = null;
  }

  private async showWikiLinkPreview(
    entry: LocalFileEntry,
    anchor: HTMLElement
  ): Promise<void> {
    try {
      const file = await entry.handle.getFile();
      const raw = await file.text();
      const html = renderMarkdown(raw.slice(0, 6000));

      this.hideWikiLinkPreview();

      const popover = document.createElement('div');
      popover.className = 'markview-wikilink-preview';

      const header = document.createElement('div');
      header.className = 'markview-wikilink-preview-header';

      const title = document.createElement('span');
      title.className = 'markview-wikilink-preview-title';
      title.textContent = entry.path;

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'markview-wikilink-preview-open';
      openBtn.textContent = 'Abrir nota';
      openBtn.addEventListener('click', () => {
        this.hideWikiLinkPreview();
        this.loadLocalFile(entry);
      });

      const headerActions = document.createElement('div');
      headerActions.style.display = 'flex';
      headerActions.style.alignItems = 'center';
      headerActions.style.gap = '6px';

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn btn-ghost btn-icon btn-sm';
      closeBtn.textContent = '✕';
      closeBtn.title = 'Cerrar vista previa (Esc)';
      closeBtn.addEventListener('click', () => this.hideWikiLinkPreview());

      headerActions.appendChild(openBtn);
      headerActions.appendChild(closeBtn);

      header.appendChild(title);
      header.appendChild(headerActions);

      const body = document.createElement('div');
      body.className = 'markview-wikilink-preview-body';
      setDocumentHTML(body, html);

      popover.appendChild(header);
      popover.appendChild(body);
      document.body.appendChild(popover);

      const rect = anchor.getBoundingClientRect();
      const top = Math.min(window.innerHeight - 340, rect.bottom + 8);
      const left = Math.max(12, Math.min(window.innerWidth - 440, rect.left));
      popover.style.top = `${Math.max(12, top) + window.scrollY}px`;
      popover.style.left = `${left + window.scrollX}px`;

      this.previewPopover = popover;
    } catch (err) {
      logger.warn('[FilesSidebar] Failed to preview wikilink:', entry.path, err);
    }
  }

  destroy(): void {
    this.container?.remove();
    this.container = null;
    this.toggleBtn?.remove();
    this.toggleBtn = null;
    clearContentMargin('left');
  }
}
