import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Brand } from "../../shared/Brand";
import { ArrowLeft, ArrowRight, BookOpen, Link2, Search } from "lucide-react";
import { articles, bySlug } from "./content";
import { categories, type Article, type Block } from "./types";
import { LaunchChecklist, SplitCalculator } from "./widgets";
import "./wiki.css";

type Route = { slug: string | null; hash: string };
function readRoute(): Route {
  const m = location.pathname.match(/^\/wiki(?:\/([a-z0-9-]+))?\/?$/);
  return { slug: m?.[1] ?? null, hash: decodeURIComponent(location.hash.slice(1)) };
}
const normalize = (s: string) => s.toLocaleLowerCase("ru").replaceAll("ё", "е").replace(/[«»"*\[\]|]/g, " ");

function blockText(b: Block): string {
  if (b.t === "p" || b.t === "note") return b.text;
  if (b.t === "steps" || b.t === "list") return b.items.join(" ");
  if (b.t === "ui") return b.caption + " " + b.items.map((i) => i.text).join(" ");
  return "";
}
function articleText(a: Article) {
  return normalize(
    [a.title, a.summary, a.purpose, ...a.prerequisites, ...a.expected, ...a.errors.flatMap((e) => [e.text, e.fix]), ...a.sections.flatMap((s) => [s.title, ...s.blocks.map(blockText)])].join(" "),
  );
}
const index = articles.map((a) => ({ a, text: articleText(a), title: normalize(a.title) }));
function search(query: string) {
  const tokens = normalize(query).split(/\s+/).filter((t) => t.length > 1);
  if (!tokens.length) return [];
  return index
    .filter((e) => tokens.every((t) => e.text.includes(t)))
    .map((e) => ({ a: e.a, score: tokens.reduce((s, t) => s + (e.title.includes(t) ? 5 : 0) + (e.text.split(t).length - 1), 0) }))
    .sort((x, y) => y.score - x.score)
    .map((e) => e.a);
}

/** Inline markup: [[slug#anchor|text]], «UI label», **bold**. */
function Inline({ text, go }: { text: string; go: (href: string) => void }) {
  const parts = text.split(/(\[\[[^\]]+\]\]|«[^«»]+»|\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith("[[")) {
          const [target, label] = part.slice(2, -2).split("|");
          const [slug, anchor] = target.split("#");
          const href = `/wiki/${slug}${anchor ? `#${anchor}` : ""}`;
          const title = label ?? bySlug.get(slug)?.title ?? slug;
          return (
            <a key={i} href={href} onClick={(e) => { e.preventDefault(); go(href); }}>
              {title}
            </a>
          );
        }
        if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
        if (part.startsWith("«")) return <span key={i} className="wiki-label">{part}</span>;
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

function BlockView({ b, go }: { b: Block; go: (href: string) => void }) {
  switch (b.t) {
    case "p":
      return <p><Inline text={b.text} go={go} /></p>;
    case "steps":
      return (
        <ol className="wiki-steps">
          {b.items.map((s, i) => <li key={i}><Inline text={s} go={go} /></li>)}
        </ol>
      );
    case "list":
      return (
        <ul className="wiki-list">
          {b.items.map((s, i) => <li key={i}><Inline text={s} go={go} /></li>)}
        </ul>
      );
    case "note":
      return (
        <div className={`ds-alert ${b.tone === "warn" ? "ds-alert-warn" : b.tone === "ok" ? "ds-alert-ok" : ""}`} role="note">
          <Inline text={b.text} go={go} />
        </div>
      );
    case "ui":
      return (
        <figure className="wiki-ui">
          <div className="wiki-ui-frame" aria-hidden="true">
            {b.items.map((item, i) =>
              item.kind === "badge" ? (
                <span key={i} className={`ds-badge ds-st-${item.tone}`}>{item.text}</span>
              ) : item.kind === "tab" ? (
                <span key={i} className={`wiki-ui-tab${item.current ? " is-current" : ""}`}>{item.text}</span>
              ) : (
                <span key={i} className={`ds-btn${item.kind === "primary" ? " ds-btn-primary" : ""}`}>{item.text}</span>
              ),
            )}
          </div>
          <figcaption className="ds-xs ds-muted">
            Схема интерфейса: {b.caption} — {b.items.map((i) => `«${i.text}»`).join(", ")}
          </figcaption>
        </figure>
      );
    case "widget":
      return b.name === "split-calculator" ? <SplitCalculator /> : <LaunchChecklist onNavigate={go} />;
  }
}

function Heading({ id, title, slug }: { id: string; title: string; slug: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    const url = `${location.origin}/wiki/${slug}#${id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      history.replaceState(null, "", `#${id}`);
    }
  }
  return (
    <h2 id={id} className="wiki-h2" tabIndex={-1}>
      {title}
      <button type="button" className="wiki-anchor" onClick={copy} aria-label={`Скопировать ссылку на раздел «${title}»`}>
        <Link2 size={16} aria-hidden="true" />
      </button>
      <span className="ds-xs ds-muted" role="status">{copied ? "Ссылка скопирована" : ""}</span>
    </h2>
  );
}

function tocOf(a: Article) {
  const items = [{ id: "purpose", title: "Назначение" }, ...a.sections.map((s) => ({ id: s.id, title: s.title }))];
  if (a.expected.length) items.push({ id: "expected", title: "Что получится" });
  if (a.errors.length) items.push({ id: "errors", title: "Возможные ошибки" });
  if (a.related.length) items.push({ id: "related", title: "Связанные статьи" });
  return items;
}

function ArticleView({ a, go }: { a: Article; go: (href: string) => void }) {
  const pos = articles.indexOf(a);
  const prev = articles[pos - 1], next = articles[pos + 1];
  const category = categories.find((c) => c.id === a.category)!;
  const toc = tocOf(a);
  const link = (href: string, children: ReactNode, className?: string) => (
    <a href={href} className={className} onClick={(e) => { e.preventDefault(); go(href); }}>{children}</a>
  );
  return (
    <div className="wiki-article-layout">
      <article className="wiki-article" aria-labelledby="wiki-title">
        <nav aria-label="Путь" className="wiki-crumbs ds-small">
          {link("/wiki", "Учебный центр")} <span aria-hidden="true">/</span> {link(`/wiki#${a.category}`, category.title)}
        </nav>
        <h1 id="wiki-title">{a.title}</h1>
        <p className="wiki-lead">{a.summary}</p>
        <details className="wiki-toc-mobile">
          <summary>Содержание</summary>
          <ol>{toc.map((t) => <li key={t.id}>{link(`/wiki/${a.slug}#${t.id}`, t.title)}</li>)}</ol>
        </details>
        <section aria-labelledby="purpose">
          <Heading id="purpose" title="Назначение" slug={a.slug} />
          <p><Inline text={a.purpose} go={go} /></p>
          <dl className="wiki-meta">
            <dt>Кто выполняет</dt>
            <dd>{a.roles.map((r) => <span key={r} className="ds-badge ds-st-info">{r}</span>)}</dd>
            <dt>Что нужно заранее</dt>
            <dd>
              {a.prerequisites.length ? (
                <ul className="wiki-list">{a.prerequisites.map((p, i) => <li key={i}><Inline text={p} go={go} /></li>)}</ul>
              ) : "Ничего."}
            </dd>
          </dl>
        </section>
        {a.sections.map((s) => (
          <section key={s.id} aria-labelledby={s.id}>
            <Heading id={s.id} title={s.title} slug={a.slug} />
            {s.blocks.map((b, i) => <BlockView key={i} b={b} go={go} />)}
          </section>
        ))}
        {a.expected.length > 0 && (
          <section aria-labelledby="expected">
            <Heading id="expected" title="Что получится" slug={a.slug} />
            <div className="ds-alert ds-alert-ok">
              {a.expected.map((e, i) => <p key={i}><Inline text={e} go={go} /></p>)}
            </div>
          </section>
        )}
        {a.errors.length > 0 && (
          <section aria-labelledby="errors">
            <Heading id="errors" title="Возможные ошибки" slug={a.slug} />
            <dl className="wiki-errors">
              {a.errors.map((e, i) => (
                <div key={i}>
                  <dt><Inline text={e.text} go={go} /></dt>
                  <dd><Inline text={e.fix} go={go} /></dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {a.related.length > 0 && (
          <section aria-labelledby="related">
            <Heading id="related" title="Связанные статьи" slug={a.slug} />
            <ul className="wiki-related">
              {a.related.map((r) => {
                const [slug, anchor] = r.split("#");
                const target = bySlug.get(slug);
                if (!target) return null;
                const sectionTitle = anchor ? target.sections.find((s) => s.id === anchor)?.title : null;
                return <li key={r}>{link(`/wiki/${r}`, sectionTitle ? `${target.title}: ${sectionTitle}` : target.title)}</li>;
              })}
            </ul>
          </section>
        )}
        <nav className="wiki-pager" aria-label="Соседние статьи">
          {prev ? link(`/wiki/${prev.slug}`, <><ArrowLeft size={16} aria-hidden="true" /> <span><small>Назад</small>{prev.title}</span></>, "ds-card") : <span />}
          {next ? link(`/wiki/${next.slug}`, <><span><small>Далее</small>{next.title}</span> <ArrowRight size={16} aria-hidden="true" /></>, "ds-card wiki-pager-next") : <span />}
        </nav>
      </article>
      <aside className="wiki-toc" aria-label="Содержание статьи">
        <p className="ds-xs ds-muted">Содержание</p>
        <ol>{toc.map((t) => <li key={t.id}>{link(`/wiki/${a.slug}#${t.id}`, t.title)}</li>)}</ol>
      </aside>
    </div>
  );
}

function ArticleCard({ a, go }: { a: Article; go: (href: string) => void }) {
  return (
    <li>
      <a href={`/wiki/${a.slug}`} className="wiki-card-link" onClick={(e) => { e.preventDefault(); go(`/wiki/${a.slug}`); }}>
        <strong>{a.title}</strong>
        <span className="ds-small ds-muted">{a.summary}</span>
      </a>
    </li>
  );
}

function Home({ go }: { go: (href: string) => void }) {
  return (
    <>
      <section className="wiki-hero">
        <h1>Учебный центр DEO TAP</h1>
        <p className="wiki-lead">Пошаговые инструкции для владельцев заведений и официантов: от регистрации до первого обслуженного стола.</p>
        <div className="ds-row">
          <a className="ds-btn ds-btn-primary" href="/wiki/first-setup" onClick={(e) => { e.preventDefault(); go("/wiki/first-setup"); }}>
            Начать настройку заведения
          </a>
          <a className="ds-btn" href="/wiki/waiter-shift" onClick={(e) => { e.preventDefault(); go("/wiki/waiter-shift"); }}>
            Я официант
          </a>
        </div>
      </section>
      {categories.map((c) => (
        <section key={c.id} id={c.id} aria-labelledby={`cat-${c.id}`} className="wiki-category" tabIndex={-1}>
          <h2 id={`cat-${c.id}`}>{c.title}</h2>
          <p className="ds-muted ds-small">{c.text}</p>
          <ul className="wiki-cards">{articles.filter((a) => a.category === c.id).map((a) => <ArticleCard key={a.slug} a={a} go={go} />)}</ul>
        </section>
      ))}
    </>
  );
}

function Sidebar({ current, go }: { current: string | null; go: (href: string) => void }) {
  const inner = (
    <>
      {categories.map((c) => (
        <div key={c.id} className="wiki-side-group">
          <p className="ds-xs ds-muted">{c.title}</p>
          <ul>
            {articles.filter((a) => a.category === c.id).map((a) => (
              <li key={a.slug}>
                <a href={`/wiki/${a.slug}`} aria-current={a.slug === current ? "page" : undefined} onClick={(e) => { e.preventDefault(); go(`/wiki/${a.slug}`); }}>
                  {a.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
  return (
    <nav className="wiki-side" aria-label="Статьи учебного центра">
      <details className="wiki-side-mobile">
        <summary>Все статьи</summary>
        {inner}
      </details>
      <div className="wiki-side-desktop">{inner}</div>
    </nav>
  );
}

export default function Wiki({ slug: initial }: { slug: string | null }) {
  const [route, setRoute] = useState<Route>(() => ({ ...readRoute(), slug: initial }));
  const [query, setQuery] = useState("");
  const article = route.slug ? bySlug.get(route.slug) ?? null : null;
  const results = useMemo(() => search(query), [query]);

  const go = useCallback((href: string) => {
    const url = new URL(href, location.origin);
    if (url.pathname + url.hash !== location.pathname + location.hash) history.pushState(null, "", url.pathname + url.hash);
    setQuery("");
    setRoute(readRoute());
  }, []);
  useEffect(() => {
    const onPop = () => setRoute(readRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    document.title = article ? `${article.title} · Учебный центр DEO TAP` : route.slug ? "Статья не найдена · DEO TAP" : "Учебный центр DEO TAP";
    const target = route.hash ? document.getElementById(route.hash) : null;
    if (target) {
      target.scrollIntoView({ block: "start" });
      target.focus({ preventScroll: true });
    } else window.scrollTo(0, 0);
  }, [route, article]);

  return (
    <div className="ds ds-auto wiki">
      <header className="wiki-top">
        <span className="wiki-brand-row">
          <Brand />
          <a className="wiki-brand" href="/wiki" onClick={(e) => { e.preventDefault(); go("/wiki"); }}>
            <BookOpen size={18} aria-hidden="true" /> <span>Учебный центр</span>
          </a>
        </span>
        <form className="wiki-search" role="search" onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="wiki-q" className="ds-sr">Поиск по учебному центру</label>
          <Search size={16} aria-hidden="true" />
          <input id="wiki-q" className="ds-input" type="search" placeholder="Поиск: QR, смена, счёт…" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
        </form>
        <nav aria-label="Приложение" className="wiki-apps ds-small">
          <a href="/app">Кабинет</a>
          <a href="/staff">Панель официанта</a>
        </nav>
      </header>
      <div className="wiki-body">
        <Sidebar current={route.slug} go={go} />
        <main id="main" className="wiki-main" tabIndex={-1}>
          {query.trim() ? (
            <section aria-labelledby="wiki-results">
              <h1 id="wiki-results">Результаты поиска</h1>
              <p className="ds-muted" role="status">
                {results.length ? `Найдено статей: ${results.length}` : "Ничего не найдено. Попробуйте другое слово, например «QR» или «смена»."}
              </p>
              <ul className="wiki-cards">{results.map((a) => <ArticleCard key={a.slug} a={a} go={go} />)}</ul>
            </section>
          ) : article ? (
            <ArticleView key={article.slug} a={article} go={go} />
          ) : route.slug ? (
            <section className="ds-empty">
              <h1>Статья не найдена</h1>
              <p>Возможно, ссылка устарела. Воспользуйтесь поиском или перейдите на главную учебного центра.</p>
              <p><a href="/wiki" onClick={(e) => { e.preventDefault(); go("/wiki"); }}>Все статьи</a></p>
            </section>
          ) : (
            <Home go={go} />
          )}
        </main>
      </div>
    </div>
  );
}
