import { createWikiResolver, renderObsidian, slugify, splitFrontMatter } from './obsidian-markdown.engine';

describe('obsidian markdown engine', () => {
  const notes = [
    { id: 1, path: '/DropsyncFiles/V1/TECH/Java/Czego się nauczyłem.md', title: 'Czego się nauczyłem' },
    { id: 2, path: '/DropsyncFiles/V1/TECH/Spring Boot.md', title: 'Spring Boot' },
    { id: 3, path: '/DropsyncFiles/V1/Inbox/Spring Boot.md', title: 'Spring Boot' }
  ];
  const resolve = createWikiResolver(notes);
  const render = (src: string) => renderObsidian(src, resolve).html;

  it('resolves wikilinks by file name, case-insensitively and with alias/heading', () => {
    expect(resolve('czego SIĘ nauczyłem')?.id).toBe(1);
    expect(resolve('Inbox/Spring Boot')?.id).toBe(3);
    expect(resolve('Missing')).toBeNull();

    const html = render('See [[czego się nauczyłem|lessons]] and [[Spring Boot#Auto Config]] and [[Nope]].');
    expect(html).toContain('<a class="wikilink" href="#" data-note-id="1"');
    expect(html).toContain('>lessons</a>');
    expect(html).toContain('data-heading="h-auto-config"');
    expect(html).toContain('<span class="wikilink is-unresolved" title="Nope">Nope</span>');
  });

  it('emits lazy data-target links when no resolver is given', () => {
    const html = renderObsidian('[[V1/Spring Boot#Auto Config|sb]] and [x](Inbox/Plan%20A.md)', undefined).html;
    expect(html).toContain('data-target="V1/Spring Boot"');
    expect(html).toContain('data-heading="h-auto-config"');
    expect(html).toContain('>sb</a>');
    expect(html).toContain('data-target="Inbox/Plan A"');
    expect(html).not.toContain('is-unresolved');
  });

  it('resolves decomposed (NFD) Polish names', () => {
    expect(resolve('Czego się nauczyłem'.normalize('NFD'))?.id).toBe(1);
  });

  it('renders callouts, including foldable ones', () => {
    const html = render('> [!warning] Careful **now**\n> body text');
    expect(html).toContain('<div class="callout callout--warning" data-callout="warning"><div class="callout__title">Careful <strong>now</strong></div>');
    expect(html).toContain('body text');
    expect(html).not.toContain('<blockquote');

    const folded = render('> [!tip]- Hidden\n> secret');
    expect(folded).toContain('<details class="callout callout--tip" data-callout="tip"><summary class="callout__title">Hidden</summary>');
    expect(folded).toContain('</div></details>');

    expect(render('> plain quote')).toContain('<blockquote>');
  });

  it('turns mermaid fences into mermaid divs and highlights other code', () => {
    const html = render('```mermaid\ngraph TD; A-->B\n```\n\n```java\nclass A {}\n```');
    expect(html).toContain('<div class="mermaid">graph TD; A--&gt;B\n</div>');
    expect(html).toContain('<pre><code class="language-java"><span class="hljs-keyword">class</span>');
  });

  it('renders images as placeholder chips, never a local <img>', () => {
    const html = render('![[diagram.png]] and ![alt](assets/photo%201.jpg)');
    expect(html).not.toContain('<img');
    expect(html).toContain('md-embed--image');
    expect(html).toContain('diagram.png');
    expect(html).toContain('photo 1.jpg');
  });

  it('renders tags, highlights, task lists and footnotes; strips front matter', () => {
    const src = '---\ntags: [java, "spring"]\naliases:\n  - x\n---\nHello #inbox ==hot== not#tag #123\n\n- [x] done\n- [ ] todo\n\nNote[^1]\n\n[^1]: foot';
    const { html, tags } = renderObsidian(src, resolve);
    expect(tags).toEqual(['java', 'spring']);
    expect(html).not.toContain('aliases');
    expect(html).toContain('<span class="md-tag">#inbox</span>');
    expect(html).not.toContain('#tag</span>');
    expect(html).not.toContain('#123</span>');
    expect(html).toContain('<mark>hot</mark>');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('class="footnotes');
  });

  it('parses YAML list tags and gives headings stable ids', () => {
    expect(splitFrontMatter('---\ntags:\n  - "#a"\n  - b\n---\nx').tags).toEqual(['a', 'b']);
    const html = render('# Ąę Title!\n## Ąę Title!');
    expect(html).toContain(`<h1 id="${slugify('Ąę Title!')}">`);
    expect(html).toContain(`<h2 id="${slugify('Ąę Title!')}-1">`);
  });
});
