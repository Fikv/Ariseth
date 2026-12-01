/**
 * Obsidian-flavoured Markdown → HTML (unsanitised). Pure module with no Angular or DOM access, so it is
 * testable in Node. It is loaded lazily by ObsidianMarkdownService with `import()` so markdown-it
 * and highlight.js stay out of the initial bundle.
 *
 * Supported: YAML front matter (stripped, tags extracted), GFM tables, strikethrough, task lists,
 * footnotes, ==highlight==, callouts (`> [!type] Title`, foldable `+`/`-`), wikilinks
 * (`[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `[[#Heading]]`), relative `.md` links,
 * `![[embeds]]` and `![](local.png)` as placeholder chips, inline `#tags`, `^block-ids` (hidden),
 * ```mermaid fences → `<div class="mermaid">`, other fences highlighted with highlight.js.
 */
import MarkdownIt from 'markdown-it';
import markdownItFootnote from 'markdown-it-footnote';
import markdownItMark from 'markdown-it-mark';
import markdownItTaskLists from 'markdown-it-task-lists';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

type Token = MarkdownIt.Token;
type StateInline = MarkdownIt.StateInline;
type StateCore = MarkdownIt.StateCore;

/** Minimal shape of a note the resolver can point at. */
export interface WikiTarget {
  id: number;
  path: string;
  title: string;
}

export type WikiResolver = (target: string) => WikiTarget | null;

export interface RenderResult {
  html: string;
  /** Tags from the front matter (without `#`). */
  tags: string[];
}

interface RenderEnv {
  /** Without a resolver, links carry `data-target` and are resolved lazily on click. */
  resolve?: WikiResolver;
  slugs: Map<string, number>;
}

const envOf = (env: unknown): RenderEnv => env as RenderEnv;

interface WikiRef {
  target: string;
  heading: string;
  alias: string;
}

interface CalloutMeta {
  type: string;
  fold: '' | '+' | '-';
  title: string;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|bmp|avif|tiff?|heic)$/i;
const CALLOUT_RE = /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)$/;
const TAG_RE = /^#([\p{L}\p{N}_\-/]+)/u;
const BLOCK_ID_RE = /^\^[A-Za-z0-9-]+(?=[ \t]*(\n|$))/;

/** Obsidian callout type → colour group used by CSS (`callout--<group>`). */
const CALLOUT_GROUP: Record<string, string> = {
  note: 'info', info: 'info', todo: 'info',
  abstract: 'abstract', summary: 'abstract', tldr: 'abstract',
  tip: 'tip', hint: 'tip', important: 'tip',
  success: 'success', check: 'success', done: 'success',
  question: 'question', help: 'question', faq: 'question',
  warning: 'warning', caution: 'warning', attention: 'warning',
  failure: 'danger', fail: 'danger', missing: 'danger', danger: 'danger', error: 'danger', bug: 'danger',
  example: 'example',
  quote: 'quote', cite: 'quote'
};

const ICON_IMAGE =
  '<svg class="md-embed__icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>';
const ICON_FILE =
  '<svg class="md-embed__icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('css', css);
hljs.registerLanguage('dockerfile', dockerfile);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('kotlin', kotlin);
hljs.registerLanguage('python', python);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('yaml', yaml);
hljs.registerAliases(['sh', 'shell', 'zsh'], { languageName: 'bash' });
hljs.registerAliases(['html', 'svg'], { languageName: 'xml' });

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Heading id slug shared by heading rendering and `[[Note#Heading]]` links. */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFC')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-');
  return 'h-' + (slug || 'section');
}

function normKey(s: string): string {
  return s.normalize('NFC').trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.md$/i, '').toLowerCase();
}

function baseName(p: string): string {
  return p.slice(p.lastIndexOf('/') + 1);
}

/**
 * Resolves wikilink targets like Obsidian's "shortest path": by file name without `.md`
 * (case-insensitive, Unicode-normalised); `Folder/Note` targets match by path suffix.
 */
export function createWikiResolver(notes: readonly WikiTarget[]): WikiResolver {
  const byName = new Map<string, WikiTarget>();
  const byTitle = new Map<string, WikiTarget>();
  const byPath: [string, WikiTarget][] = [];
  for (const n of notes) {
    const p = normKey(n.path);
    byPath.push([p, n]);
    const name = baseName(p);
    if (!byName.has(name)) byName.set(name, n);
    const title = normKey(n.title);
    if (!byTitle.has(title)) byTitle.set(title, n);
  }
  return (target: string) => {
    const t = normKey(target);
    if (!t) return null;
    if (t.includes('/')) {
      const hit = byPath.find(([p]) => p === t || p.endsWith('/' + t));
      if (hit) return hit[1];
    }
    const name = baseName(t);
    return byName.get(name) ?? byTitle.get(name) ?? null;
  };
}

/** Strips a leading YAML front-matter block and extracts `tags` / `tag` (inline list, CSV or YAML list). */
export function splitFrontMatter(src: string): { body: string; tags: string[] } {
  const m = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { body: src, tags: [] };
  const yaml = m[1];
  const tags: string[] = [];
  const lines = yaml.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const km = /^(tags?)\s*:\s*(.*)$/i.exec(lines[i]);
    if (!km) continue;
    const rest = km[2].trim();
    if (rest) {
      rest.replace(/^\[|\]$/g, '').split(/[,\s]+/).forEach(t => tags.push(t));
    } else {
      for (let j = i + 1; j < lines.length; j++) {
        const item = /^\s*-\s*(.+)$/.exec(lines[j]);
        if (!item) break;
        tags.push(item[1]);
      }
    }
  }
  const clean = tags.map(t => t.trim().replace(/^["']|["']$/g, '').replace(/^#/, '')).filter(Boolean);
  return { body: src.slice(m[0].length), tags: [...new Set(clean)] };
}

function refOf(t: Token): WikiRef {
  return (t.meta as { ref: WikiRef }).ref;
}

function calloutOf(t: Token | undefined): CalloutMeta | undefined {
  return (t?.meta as { callout?: CalloutMeta } | null)?.callout;
}

function parseWikiInner(inner: string): WikiRef {
  const bar = inner.indexOf('|');
  const left = bar >= 0 ? inner.slice(0, bar) : inner;
  const alias = bar >= 0 ? inner.slice(bar + 1).trim() : '';
  const hash = left.indexOf('#');
  const target = (hash >= 0 ? left.slice(0, hash) : left).trim();
  const heading = hash >= 0 ? left.slice(hash + 1).trim() : '';
  return { target, heading, alias };
}

function headingAttrs(heading: string): string {
  // Block refs (`#^id`) have no rendered anchor; skip them.
  if (!heading || heading.startsWith('^')) return '';
  const last = heading.split('#').pop() ?? heading;
  return ` data-heading="${escapeHtml(slugify(last))}"`;
}

function renderWikiLink(ref: WikiRef, env: RenderEnv, extraClass = ''): string {
  const label = escapeHtml(ref.alias || (ref.heading ? (ref.target ? `${ref.target} › ${ref.heading}` : ref.heading) : ref.target));
  const cls = 'wikilink' + (extraClass ? ' ' + extraClass : '');
  if (!ref.target) {
    // Same-note heading link: [[#Heading]]
    return `<a class="${cls}" href="#"${headingAttrs(ref.heading)}>${label}</a>`;
  }
  if (!env.resolve) {
    return `<a class="${cls}" href="#" data-target="${escapeHtml(ref.target)}"${headingAttrs(ref.heading)} title="${escapeHtml(ref.target)}">${label}</a>`;
  }
  const hit = env.resolve(ref.target);
  if (!hit) {
    return `<span class="${cls} is-unresolved" title="${escapeHtml(ref.target)}">${label}</span>`;
  }
  return `<a class="${cls}" href="#" data-note-id="${hit.id}"${headingAttrs(ref.heading)} title="${escapeHtml(hit.title)}">${label}</a>`;
}

function fileChip(name: string, image: boolean): string {
  const shown = escapeHtml(baseName(name) || name);
  return `<span class="md-embed md-embed--${image ? 'image' : 'file'}" title="${escapeHtml(name)}">${image ? ICON_IMAGE : ICON_FILE}<span class="md-embed__name">${shown}</span></span>`;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** `[[...]]` and `![[...]]`. Registered before the core `link` rule. */
function wikilinkRule(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  let p = state.pos;
  const embed = src.charCodeAt(p) === 0x21; /* ! */
  if (embed) p++;
  if (src.charCodeAt(p) !== 0x5b || src.charCodeAt(p + 1) !== 0x5b) return false;
  const close = src.indexOf(']]', p + 2);
  if (close < 0) return false;
  const inner = src.slice(p + 2, close);
  if (!inner.trim() || inner.includes('\n') || inner.includes('[')) return false;
  if (!silent) {
    const tok = state.push(embed ? 'obsidian_embed' : 'obsidian_wikilink', '', 0);
    tok.meta = { ref: parseWikiInner(inner) };
  }
  state.pos = close + 2;
  return true;
}

/** Inline `#tag` (must follow start/whitespace/`(` and contain a non-digit). */
function tagRule(state: StateInline, silent: boolean): boolean {
  const pos = state.pos;
  if (state.src.charCodeAt(pos) !== 0x23 /* # */) return false;
  if (pos > 0 && !/[\s(]/.test(state.src[pos - 1])) return false;
  const m = TAG_RE.exec(state.src.slice(pos, pos + 200));
  if (!m || /^[\d/]+$/.test(m[1])) return false;
  if (!silent) {
    const tok = state.push('obsidian_tag', '', 0);
    tok.content = m[1];
  }
  state.pos += m[0].length;
  return true;
}

/** Trailing `^block-id` markers are hidden like in Obsidian's reading view. */
function blockIdRule(state: StateInline, silent: boolean): boolean {
  const pos = state.pos;
  if (state.src.charCodeAt(pos) !== 0x5e /* ^ */) return false;
  if (pos > 0 && !/\s/.test(state.src[pos - 1])) return false;
  const m = BLOCK_ID_RE.exec(state.src.slice(pos));
  if (!m) return false;
  if (!silent) state.push('obsidian_block_id', '', 0);
  state.pos += m[0].length;
  return true;
}

/** Turns `> [!type]± Title` blockquotes into callouts (runs before inline parsing). */
function calloutRule(state: StateCore): void {
  const tokens = state.tokens;
  const stack: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'blockquote_open') {
      const para = tokens[i + 1];
      const inline = tokens[i + 2];
      if (para?.type === 'paragraph_open' && inline?.type === 'inline') {
        const nl = inline.content.indexOf('\n');
        const first = nl < 0 ? inline.content : inline.content.slice(0, nl);
        const m = CALLOUT_RE.exec(first.trim());
        if (m) {
          const type = m[1].toLowerCase();
          const meta: CalloutMeta = {
            type,
            fold: m[2] as CalloutMeta['fold'],
            title: m[3].trim() || type.charAt(0).toUpperCase() + type.slice(1)
          };
          t.meta = { callout: meta };
          inline.content = nl < 0 ? '' : inline.content.slice(nl + 1);
          if (!inline.content.trim()) {
            para.hidden = true;
            if (tokens[i + 3]?.type === 'paragraph_close') tokens[i + 3].hidden = true;
          }
        }
      }
      stack.push(t);
    } else if (t.type === 'blockquote_close') {
      const open = stack.pop();
      if (calloutOf(open)) t.meta = open!.meta;
    }
  }
}

function highlight(code: string, lang: string): string {
  const language = lang.toLowerCase();
  if (!language || !hljs.getLanguage(language)) return '';
  try {
    return hljs.highlight(code, { language, ignoreIllegals: true }).value;
  } catch {
    return '';
  }
}

export function createObsidianMarkdown(): MarkdownIt.MarkdownIt {
  const md = new MarkdownIt({ html: true, linkify: true, breaks: true, highlight });
  md.use(markdownItFootnote).use(markdownItMark).use(markdownItTaskLists, { enabled: false, label: true });

  md.inline.ruler.before('link', 'obsidian_wikilink', wikilinkRule);
  md.inline.ruler.before('link', 'obsidian_tag', tagRule);
  md.inline.ruler.before('link', 'obsidian_block_id', blockIdRule);
  md.core.ruler.after('block', 'obsidian_callout', calloutRule);

  const rules = md.renderer.rules;

  rules['obsidian_wikilink'] = (tokens, idx, _o, env) => renderWikiLink(refOf(tokens[idx]), envOf(env));

  rules['obsidian_embed'] = (tokens, idx, _o, env) => {
    const ref = refOf(tokens[idx]);
    if (IMAGE_EXT.test(ref.target)) return fileChip(ref.target, true);
    if (/\.\w{2,5}$/.test(ref.target) && !/\.md$/i.test(ref.target)) return fileChip(ref.target, false);
    // Note transclusion is not supported: show a link to the embedded note instead.
    return renderWikiLink(ref, envOf(env), 'md-embed md-embed--note');
  };

  rules['obsidian_tag'] = (tokens, idx) => `<span class="md-tag">#${escapeHtml(tokens[idx].content)}</span>`;
  rules['obsidian_block_id'] = () => '';

  rules['image'] = (tokens, idx, options, env, self) => {
    const tok = tokens[idx];
    const src = String(tok.attrGet('src') ?? '');
    if (/^https?:\/\//i.test(src)) {
      tok.attrSet('alt', self.renderInlineAsText(tok.children ?? [], options, env));
      tok.attrSet('loading', 'lazy');
      tok.attrSet('referrerpolicy', 'no-referrer');
      return self.renderToken(tokens, idx, options);
    }
    // Vault attachments are not synced — never emit a broken <img>.
    return fileChip(safeDecode(src.split(/[?#]/)[0]), true);
  };

  const defaultLinkOpen = rules['link_open'] ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  rules['link_open'] = (tokens, idx, options, env, self) => {
    const tok = tokens[idx];
    const href = String(tok.attrGet('href') ?? '');
    if (/^(https?:|mailto:)/i.test(href)) {
      tok.attrSet('target', '_blank');
      tok.attrSet('rel', 'noopener noreferrer');
    } else if (href.startsWith('#')) {
      // In-note anchors (footnotes, headings) are scrolled by the reader; keep as is.
    } else if (!/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      // Relative link to another vault note: `[text](Folder/Note%20name.md#Heading)`
      const [pathPart, hashPart = ''] = safeDecode(href).split('#');
      const isNote = /\.md$/i.test(pathPart) || !/\.\w{2,5}$/.test(pathPart);
      const resolve = envOf(env).resolve;
      tok.attrSet('href', '#');
      if (!resolve && isNote && pathPart) {
        tok.attrJoin('class', 'wikilink');
        tok.attrSet('data-target', pathPart.replace(/\.md$/i, ''));
        if (hashPart && !hashPart.startsWith('^')) tok.attrSet('data-heading', slugify(hashPart));
        return defaultLinkOpen(tokens, idx, options, env, self);
      }
      const hit = isNote && resolve ? resolve(pathPart) : null;
      tok.attrJoin('class', hit ? 'wikilink' : 'wikilink is-unresolved');
      if (hit) tok.attrSet('data-note-id', String(hit.id));
      if (hit && hashPart && !hashPart.startsWith('^')) tok.attrSet('data-heading', slugify(hashPart));
    }
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  rules['heading_open'] = (tokens, idx, options, env, self) => {
    const inline = tokens[idx + 1];
    const base = slugify(inline?.content ?? '');
    const slugs = envOf(env).slugs;
    const n = slugs.get(base) ?? 0;
    slugs.set(base, n + 1);
    tokens[idx].attrSet('id', n ? `${base}-${n}` : base);
    return self.renderToken(tokens, idx, options);
  };

  const defaultFence = rules['fence']!;
  rules['fence'] = (tokens, idx, options, env, self) => {
    const tok = tokens[idx];
    const lang = tok.info.trim().split(/\s+/)[0].toLowerCase();
    if (lang === 'mermaid') {
      return `<div class="mermaid">${escapeHtml(tok.content)}</div>\n`;
    }
    return defaultFence(tokens, idx, options, env, self);
  };

  rules['blockquote_open'] = (tokens, idx, options, env, self) => {
    const c = calloutOf(tokens[idx]);
    if (!c) return self.renderToken(tokens, idx, options);
    const cls = `callout callout--${CALLOUT_GROUP[c.type] ?? 'info'}`;
    const title = md.renderInline(c.title, env);
    const type = escapeHtml(c.type);
    if (c.fold) {
      return `<details class="${cls}" data-callout="${type}"${c.fold === '+' ? ' open' : ''}><summary class="callout__title">${title}</summary><div class="callout__body">\n`;
    }
    return `<div class="${cls}" data-callout="${type}"><div class="callout__title">${title}</div><div class="callout__body">\n`;
  };

  rules['blockquote_close'] = (tokens, idx, options, _env, self) => {
    const c = calloutOf(tokens[idx]);
    if (!c) return self.renderToken(tokens, idx, options);
    return c.fold ? '</div></details>\n' : '</div></div>\n';
  };

  return md;
}

let shared: MarkdownIt.MarkdownIt | null = null;

/** Renders a note body to (unsanitised) HTML. */
export function renderObsidian(src: string, resolve?: WikiResolver): RenderResult {
  shared ??= createObsidianMarkdown();
  const { body, tags } = splitFrontMatter(src ?? '');
  const env: RenderEnv = { resolve, slugs: new Map() };
  return { html: shared.render(body, env as unknown as MarkdownIt.Env), tags };
}
