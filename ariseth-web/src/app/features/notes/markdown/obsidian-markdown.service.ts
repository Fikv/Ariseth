import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import type { RenderResult, WikiResolver, WikiTarget } from './obsidian-markdown.engine';

type Renderer = {
  render: (src: string, resolve?: WikiResolver) => RenderResult;
  resolver: (notes: readonly WikiTarget[]) => WikiResolver;
};

/**
 * Renders Obsidian Markdown to sanitised HTML and draws Mermaid diagrams.
 * Everything heavy (markdown-it, highlight.js, DOMPurify, mermaid) is loaded on demand with `import()`
 * and only in the browser; on the server `render` returns empty output and never touches the DOM.
 */
@Injectable({ providedIn: 'root' })
export class ObsidianMarkdownService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private renderer?: Promise<Renderer>;
  private mermaid?: Promise<typeof import('mermaid').default>;

  /** Without `notes`, wikilinks are rendered with `data-target` for lazy (server) resolution. */
  async render(src: string, notes?: readonly WikiTarget[]): Promise<RenderResult> {
    if (!this.isBrowser) return { html: '', tags: [] };
    const r = await this.load();
    return r.render(src, notes ? r.resolver(notes) : undefined);
  }

  /** Renders every `.mermaid` block inside `container` with the app's light/dark theme. */
  async renderDiagrams(container: HTMLElement, dark: boolean): Promise<void> {
    if (!this.isBrowser) return;
    const nodes = Array.from(container.querySelectorAll<HTMLElement>('div.mermaid:not([data-processed])'));
    if (!nodes.length) return;
    this.mermaid ??= import('mermaid').then(m => m.default);
    const mermaid = await this.mermaid;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: dark ? 'dark' : 'default',
      fontFamily: 'inherit'
    });
    // Nodes may have been detached if the user switched notes while mermaid was loading.
    const live = nodes.filter(n => n.isConnected);
    if (live.length) await mermaid.run({ nodes: live, suppressErrors: true });
  }

  private load(): Promise<Renderer> {
    this.renderer ??= Promise.all([import('./obsidian-markdown.engine'), import('dompurify')]).then(
      ([engine, purifyModule]) => {
        const purify = purifyModule.default;
        purify.addHook('afterSanitizeAttributes', node => {
          if (node.tagName === 'A' && node.getAttribute('target') === '_blank') {
            node.setAttribute('rel', 'noopener noreferrer');
          }
        });
        const resolverCache = new WeakMap<readonly WikiTarget[], WikiResolver>();
        return {
          resolver: notes => {
            let r = resolverCache.get(notes);
            if (!r) {
              r = engine.createWikiResolver(notes);
              resolverCache.set(notes, r);
            }
            return r;
          },
          render: (src, resolve) => {
            const out = engine.renderObsidian(src, resolve);
            const html = purify.sanitize(out.html, { ADD_ATTR: ['target', 'open'] });
            return { html, tags: out.tags };
          }
        };
      }
    );
    return this.renderer;
  }
}
