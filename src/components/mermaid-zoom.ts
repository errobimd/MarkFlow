import { logger } from '@utils/logger';

/**
 * Mermaid Diagram Download Component
 * Provides download functionality for Mermaid diagrams
 */

/**
 * Download a file using a blob
 */
function downloadFile(blob: Blob, filename: string, _mimeType: string): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      resolve();
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * Show download options modal
 */
function showDownloadModal(svg: SVGElement, filename: string = 'mermaid-diagram'): void {
  logger.log('[MermaidDownload] Showing download options modal');

  // Create modal overlay
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';

  // Create modal content
  const modalContent = document.createElement('div');
  modalContent.className = 'modal modal-sm';

  // Modal header
  const header = document.createElement('div');
  header.className = 'modal-header';
  header.innerHTML = `
    <h3 class="modal-title">Download Diagram</h3>
    <button class="btn btn-ghost btn-icon btn-sm mermaid-download-modal-close" aria-label="Close">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    </button>
  `;

  // Modal body with options
  const body = document.createElement('div');
  body.className = 'modal-body';
  body.innerHTML = `
    <div class="flex flex-col gap-3 mb-3">
      <label for="download-format" class="text-sm font-medium">Format</label>
      <select id="download-format" class="mermaid-download-select">
        <option value="png">PNG</option>
        <option value="svg">SVG</option>
        <option value="jpeg">JPEG</option>
      </select>
    </div>
    <div class="flex flex-col gap-3">
      <label for="download-scale" class="text-sm font-medium">Scale</label>
      <select id="download-scale" class="mermaid-download-select">
        <option value="1">1x (Original)</option>
        <option value="2" selected>2x (High Quality)</option>
        <option value="3">3x (Very High Quality)</option>
        <option value="4">4x (Ultra Quality)</option>
      </select>
    </div>
  `;

  // Modal footer with actions
  const footer = document.createElement('div');
  footer.className = 'modal-footer';
  footer.innerHTML = `
    <button class="btn btn-ghost btn-sm mermaid-download-cancel-btn">Cancel</button>
    <button class="btn btn-primary btn-sm mermaid-download-confirm-btn">Download</button>
  `;

  // Assemble modal
  modalContent.appendChild(header);
  modalContent.appendChild(body);
  modalContent.appendChild(footer);
  modal.appendChild(modalContent);
  document.body.appendChild(modal);

  // Close modal function
  const closeModal = () => {
    modal.remove();
  };

  // Event listeners
  modal.querySelector('.mermaid-download-modal-close')?.addEventListener('click', closeModal);
  modal.querySelector('.mermaid-download-cancel-btn')?.addEventListener('click', closeModal);
  modal.addEventListener('click', e => {
    if (e.target === modal) closeModal();
  });

  // Download button handler
  modal.querySelector('.mermaid-download-confirm-btn')?.addEventListener('click', () => {
    const format = (document.getElementById('download-format') as HTMLSelectElement).value;
    const scale = parseInt((document.getElementById('download-scale') as HTMLSelectElement).value);

    closeModal();
    downloadDiagram(svg, filename, format, scale);
  });
}

/**
 * Download diagram in specified format and scale
 */
function downloadDiagram(svg: SVGElement, filename: string, format: string, scale: number): void {
  logger.log(`[MermaidDownload] Downloading diagram as ${format.toUpperCase()} at ${scale}x scale`);

  try {
    // Clone SVG to avoid modifying original
    const svgClone = svg.cloneNode(true) as SVGElement;

    // Get SVG dimensions
    const bbox = svg.getBoundingClientRect();
    const width = bbox.width || 800;
    const height = bbox.height || 600;

    if (format === 'svg') {
      // Direct SVG download using sandbox-safe utility
      const svgData = new XMLSerializer().serializeToString(svgClone);
      const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
      downloadFile(svgBlob, `${filename}.svg`, 'image/svg+xml')
        .then(() => {
          logger.log('[MermaidDownload] SVG download complete');
        })
        .catch(error => {
          logger.error('[MermaidDownload] SVG download failed:', error);
        });
      return;
    }

    // For PNG/JPEG, convert via canvas
    const svgData = new XMLSerializer().serializeToString(svgClone);

    // Use data URL instead of blob URL to avoid CORS taint issues
    // Encode SVG as base64 to prevent special character issues
    const base64Data = btoa(
      encodeURIComponent(svgData).replace(/%([0-9A-F]{2})/g, (_, p1) =>
        String.fromCharCode(parseInt(p1, 16))
      )
    );
    const svgDataUrl = `data:image/svg+xml;base64,${base64Data}`;

    const img = new Image();

    // IMPORTANT: Set crossOrigin before setting src to prevent canvas taint
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        logger.error('[MermaidDownload] Failed to get canvas context');
        return;
      }

      // Set white background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw SVG to canvas
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      // Convert to blob
      const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
      const quality = format === 'jpeg' ? 0.95 : undefined;

      canvas.toBlob(
        blob => {
          if (!blob) {
            logger.error('[MermaidDownload] Failed to create blob');
            return;
          }

          // Use sandbox-safe download utility
          downloadFile(blob, `${filename}.${format}`, mimeType)
            .then(() => {
              logger.log(`[MermaidDownload] ${format.toUpperCase()} download complete`);
            })
            .catch(error => {
              logger.error(`[MermaidDownload] ${format.toUpperCase()} download failed:`, error);
            });
        },
        mimeType,
        quality
      );
    };

    img.onerror = () => {
      logger.error('[MermaidDownload] Failed to load SVG for conversion');
    };

    img.src = svgDataUrl;
  } catch (error) {
    logger.error('[MermaidDownload] Error downloading diagram:', error);
  }
}

/**
 * Initialize download buttons for all Mermaid diagrams
 */
export function initMermaidZoom(): void {
  const containers = document.querySelectorAll('.mermaid-container');

  logger.log(`[MermaidDownload] Initializing download buttons for ${containers.length} diagrams`);

  containers.forEach((container, index) => {
    const svg = container.querySelector('svg');
    if (!svg) return;

    // Remove existing action buttons to recreate them with fresh event listeners
    const existingBtnContainer = container.querySelector('.mermaid-action-buttons');
    if (existingBtnContainer) {
      existingBtnContainer.remove();
    }

    // Create button container
    const btnContainer = document.createElement('div');
    btnContainer.className = 'mermaid-action-buttons';

    // Create download button
    const downloadBtn = document.createElement('button');
    downloadBtn.className = 'mermaid-download-btn';
    downloadBtn.title = 'Download Diagram';
    downloadBtn.disabled = false;
    downloadBtn.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <polyline points="7 10 12 15 17 10"/>
        <line x1="12" y1="15" x2="12" y2="3"/>
      </svg>
    `;

    // Add download click handler
    downloadBtn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();

      // Generate filename from diagram index
      const filename = `mermaid-diagram-${index + 1}`;

      // Show download options modal
      showDownloadModal(svg, filename);
    });

    // Create zoom button
    const zoomBtn = document.createElement('button');
    zoomBtn.className = 'mermaid-download-btn mermaid-zoom-btn';
    zoomBtn.title = 'Zoom Diagram';
    zoomBtn.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="11" cy="11" r="8"/>
        <line x1="21" y1="21" x2="16.65" y2="16.65"/>
        <line x1="11" y1="8" x2="11" y2="14"/>
        <line x1="8" y1="11" x2="14" y2="11"/>
      </svg>
    `;
    zoomBtn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      openMermaidZoomModal(svg, `mermaid-diagram-${index + 1}`);
    });

    // Add buttons to container
    btnContainer.appendChild(zoomBtn);
    btnContainer.appendChild(downloadBtn);
    container.appendChild(btnContainer);
  });

  logger.log('[MermaidDownload] Initialization complete');
}

/**
 * Open interactive zoom/pan modal for a Mermaid SVG diagram
 */
function openMermaidZoomModal(svg: SVGElement, filename: string): void {
  const overlay = document.createElement('div');
  overlay.className = 'mermaid-zoom-modal-overlay';

  const toolbar = document.createElement('div');
  toolbar.className = 'mermaid-zoom-toolbar';
  toolbar.innerHTML = `
    <button class="mermaid-zoom-tool-btn" data-action="zoom-out" title="Zoom out (-)">−</button>
    <span class="mermaid-zoom-level">100%</span>
    <button class="mermaid-zoom-tool-btn" data-action="zoom-in" title="Zoom in (+)">+</button>
    <button class="mermaid-zoom-tool-btn" data-action="center" title="Center & Fit">Centrar</button>
    <button class="mermaid-zoom-tool-btn" data-action="reset" title="Reset 1:1">1:1</button>
    <button class="mermaid-zoom-tool-btn" data-action="download" title="Download">Descargar</button>
    <button class="mermaid-zoom-tool-btn mermaid-zoom-close-btn" data-action="close" title="Close (Esc)">✕</button>
  `;

  const stage = document.createElement('div');
  stage.className = 'mermaid-zoom-stage';

  const svgClone = svg.cloneNode(true) as SVGElement;
  svgClone.style.maxWidth = 'none';
  svgClone.style.width = `${svg.getBoundingClientRect().width || 800}px`;
  svgClone.style.height = 'auto';
  stage.appendChild(svgClone);

  overlay.appendChild(toolbar);
  overlay.appendChild(stage);
  document.body.appendChild(overlay);

  let scale = 1;
  let panX = 0;
  let panY = 0;
  let isDragging = false;
  let startX = 0;
  let startY = 0;

  const levelEl = toolbar.querySelector('.mermaid-zoom-level') as HTMLElement;

  const updateTransform = () => {
    svgClone.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
    levelEl.textContent = `${Math.round(scale * 100)}%`;
  };

  const centerAndFit = () => {
    const stageRect = stage.getBoundingClientRect();
    const baseW = svg.getBoundingClientRect().width || 800;
    const baseH = svg.getBoundingClientRect().height || 600;
    const fitScale = Math.min((stageRect.width * 0.85) / baseW, (stageRect.height * 0.85) / baseH, 3);
    scale = Math.max(0.25, Math.min(4, fitScale));
    panX = 0;
    panY = 0;
    updateTransform();
  };

  const closeModal = () => {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    overlay.remove();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeModal();
    else if (e.key === '+' || e.key === '=') {
      scale = Math.min(4, scale * 1.2);
      updateTransform();
    } else if (e.key === '-') {
      scale = Math.max(0.25, scale / 1.2);
      updateTransform();
    }
  };

  const onMouseMove = (e: MouseEvent) => {
    if (!isDragging) return;
    panX = e.clientX - startX;
    panY = e.clientY - startY;
    updateTransform();
  };

  const onMouseUp = () => {
    isDragging = false;
    stage.style.cursor = 'grab';
  };

  stage.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    isDragging = true;
    startX = e.clientX - panX;
    startY = e.clientY - panY;
    stage.style.cursor = 'grabbing';
  });

  stage.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      scale = e.deltaY < 0 ? Math.min(4, scale * 1.15) : Math.max(0.25, scale / 1.15);
      updateTransform();
    },
    { passive: false }
  );

  toolbar.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'zoom-in') {
      scale = Math.min(4, scale * 1.2);
      updateTransform();
    } else if (action === 'zoom-out') {
      scale = Math.max(0.25, scale / 1.2);
      updateTransform();
    } else if (action === 'center') {
      centerAndFit();
    } else if (action === 'reset') {
      scale = 1;
      panX = 0;
      panY = 0;
      updateTransform();
    } else if (action === 'download') {
      showDownloadModal(svg, filename);
    } else if (action === 'close') {
      closeModal();
    }
  });

  overlay.addEventListener('click', e => {
    if (e.target === overlay || e.target === stage) closeModal();
  });

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);

  requestAnimationFrame(centerAndFit);
}
