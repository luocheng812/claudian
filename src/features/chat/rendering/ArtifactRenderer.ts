import { setupCollapsible } from './collapsible';

export interface ArtifactData {
  type: string;
  identifier: string;
  title?: string;
  content: string;
}

const ARTIFACT_REGEX = /<artifact\s+([^>]*)>([\s\S]*?)<\/artifact>/g;
const ATTR_REGEX = /(\w+)="([^"]*)"/g;

/**
 * Parse all <artifact> tags from text content.
 */
export function parseArtifacts(text: string): ArtifactData[] {
  const artifacts: ArtifactData[] = [];
  let match: RegExpExecArray | null;

  // Reset regex state
  const regex = new RegExp(ARTIFACT_REGEX.source, ARTIFACT_REGEX.flags);

  while ((match = regex.exec(text)) !== null) {
    const attrStr = match[1];
    const content = match[2];

    let type = 'text/html';
    let identifier = '';
    let title: string | undefined;

    let attrMatch: RegExpExecArray | null;
    const attrRegex = new RegExp(ATTR_REGEX.source, ATTR_REGEX.flags);
    while ((attrMatch = attrRegex.exec(attrStr)) !== null) {
      const key = attrMatch[1];
      const val = attrMatch[2];
      switch (key) {
        case 'type':
          type = val;
          break;
        case 'identifier':
          identifier = val;
          break;
        case 'title':
          title = val;
          break;
      }
    }

    artifacts.push({ type, identifier, title, content });
  }

  return artifacts;
}

/**
 * Check if text contains any <artifact> tags.
 */
export function hasArtifacts(text: string): boolean {
  return /<artifact\s+[^>]*>[\s\S]*?<\/artifact>/.test(text);
}

/**
 * Remove all <artifact> tags from text, replacing with a placeholder.
 */
export function stripArtifacts(text: string): string {
  return text.replace(/<artifact\s+[^>]*>[\s\S]*?<\/artifact>/g, '').trim();
}

/**
 * Render an artifact card with collapsible iframe preview.
 */
export function renderArtifact(
  parentEl: HTMLElement,
  artifact: ArtifactData,
): void {
  const wrapperEl = parentEl.createDiv({ cls: 'claudian-artifact-card' });

  // Header
  const header = wrapperEl.createDiv({ cls: 'claudian-artifact-header' });
  header.setAttribute('tabindex', '0');
  header.setAttribute('role', 'button');

  const labelEl = header.createSpan({ cls: 'claudian-artifact-label' });
  const iconSvg = getArtifactIcon(artifact.type);
  labelEl.innerHTML = iconSvg;

  const titleText = artifact.title || artifact.identifier || getArtifactTypeName(artifact.type);
  labelEl.createSpan({ text: titleText });

  const typeBadge = header.createSpan({ cls: 'claudian-artifact-type-badge', text: getArtifactTypeName(artifact.type) });

  // Action buttons
  const actions = header.createSpan({ cls: 'claudian-artifact-actions' });

  const copyBtn = actions.createSpan({ cls: 'claudian-artifact-copy-btn', attr: { 'aria-label': 'Copy code' } });
  copyBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  copyBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(artifact.content);
      copyBtn.setText('copied!');
      setTimeout(() => {
        copyBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
      }, 1500);
    } catch {
      // Clipboard API may fail
    }
  });

  const openBtn = actions.createSpan({ cls: 'claudian-artifact-open-btn', attr: { 'aria-label': 'Open in new tab' } });
  openBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
  openBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openArtifactInNewTab(artifact);
  });

  // Content (collapsible)
  const contentEl = wrapperEl.createDiv({ cls: 'claudian-artifact-content' });

  if (isRenderableType(artifact.type)) {
    renderArtifactPreview(contentEl, artifact);
  } else {
    // Fallback: render as code
    const codeEl = contentEl.createEl('pre', { cls: 'claudian-artifact-code' });
    codeEl.textContent = artifact.content;
  }

  // Setup collapsible
  const state = { isExpanded: false };
  setupCollapsible(wrapperEl, header, contentEl, state, {
    initiallyExpanded: false,
    baseAriaLabel: `Artifact: ${titleText}`,
  });
}

function isRenderableType(type: string): boolean {
  return type === 'text/html' || type === 'image/svg+xml';
}

function getArtifactTypeName(type: string): string {
  switch (type) {
    case 'text/html':
      return 'HTML';
    case 'image/svg+xml':
      return 'SVG';
    case 'application/vnd.react':
      return 'React';
    default:
      return type.split('/').pop() || 'Artifact';
  }
}

function getArtifactIcon(type: string): string {
  switch (type) {
    case 'text/html':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;
    case 'image/svg+xml':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`;
    default:
      return `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`;
  }
}

function renderArtifactPreview(contentEl: HTMLElement, artifact: ArtifactData): void {
  const iframe = contentEl.createEl('iframe', {
    cls: 'claudian-artifact-iframe',
    attr: {
      sandbox: 'allow-scripts allow-same-origin',
      srcdoc: artifact.content,
    },
  });

  // Auto-resize iframe based on content
  iframe.addEventListener('load', () => {
    try {
      const doc = iframe.contentDocument;
      if (doc?.body) {
        const height = Math.min(doc.body.scrollHeight + 20, 600);
        iframe.style.height = `${height}px`;
      }
    } catch {
      // Cross-origin or sandbox restriction — use default height
      iframe.style.height = '300px';
    }
  });
}

function openArtifactInNewTab(artifact: ArtifactData): void {
  let mimeType = 'text/html';
  if (artifact.type === 'image/svg+xml') {
    mimeType = 'image/svg+xml';
  }

  const blob = new Blob([artifact.content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  // Revoke after a delay to allow the new tab to load
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
