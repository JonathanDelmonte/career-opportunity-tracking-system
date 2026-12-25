import Link from "@/components/ui/link";
import { CalendarCheck2, ExternalLink, Loader2 } from "lucide-react";
import type { WebPageView } from "@/modules/events/web";
import { TaskRefresher } from "@/components/ai/task-refresher";
import { WebPageActions } from "./web-page-actions";

const siteOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** Páginas que a busca na web trouxe, com o que o Farol conseguiu ler em cada uma. */
export function WebPageList({ profileId, pages, empty, canRead = true }: { profileId: string; pages: WebPageView[]; empty: string; canRead?: boolean }) {
  if (!pages.length) return <p className="px-5 py-4 text-[13px] text-fg-subtle">{empty}</p>;
  return (
    <>
      <TaskRefresher active={pages.some((p) => p.state === "reading")} />
      <ul className="divide-y divide-line">
        {pages.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 px-5 py-4">
            <div className="min-w-0">
              <a href={p.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1.5 text-sm font-medium text-fg hover:text-accent">
                <span className="min-w-0 break-words">{p.title}</span>
                <ExternalLink className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
              </a>
              <p className="text-xs text-fg-subtle">{siteOf(p.url)}</p>
              {p.snippet ? <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-fg-muted">{p.snippet}</p> : null}
            </div>
            {p.state === "reading" ? (
              <p role="status" className="inline-flex items-center gap-2 text-[13px] text-fg-muted">
                <Loader2 className="size-4 animate-spin text-accent" aria-hidden /> Procurando eventos nesta página…
              </p>
            ) : p.state === "extracted" && p.events.length ? (
              <ul className="flex flex-col gap-1">
                {p.events.map((e) => (
                  <li key={e.id} className="flex items-start gap-2 text-[13px]">
                    <CalendarCheck2 className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                    <Link href={`/eventos/${e.id}`} className="min-w-0 break-words text-fg hover:text-accent">
                      {e.title}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {p.error ? (
                  <span className="text-[13px] text-warning">{p.error}</span>
                ) : p.state === "no_event" ? (
                  <span className="text-[13px] text-fg-subtle">Nenhum evento com data futura nesta página.</span>
                ) : !p.hasText ? (
                  <span className="text-[13px] text-fg-subtle">Abra a página para conferir: a busca não trouxe o texto dela.</span>
                ) : null}
                <WebPageActions profileId={profileId} pageId={p.id} canRead={canRead && p.hasText && p.state === "found"} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
