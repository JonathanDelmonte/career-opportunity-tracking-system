/** Enquanto os documentos carregam: o mesmo desenho da lista, para nada pular de lugar. */
export default function Loading() {
  return (
    <div role="status" aria-label="Carregando" className="animate-pulse">
      <div className="flex items-end justify-between gap-4 pb-6">
        <div className="flex flex-col gap-3">
          <div className="h-6 w-40 rounded bg-white/[0.07]" />
          <div className="h-3.5 w-72 max-w-full rounded bg-white/[0.04]" />
        </div>
        <div className="hidden h-9 w-48 rounded-lg bg-white/[0.05] sm:block" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,350px),1fr))] gap-3">
        <div className="surface h-[98px]" />
        <div className="surface h-[98px]" />
        <div className="surface h-[98px]" />
        <div className="surface h-[98px]" />
      </div>
    </div>
  );
}
