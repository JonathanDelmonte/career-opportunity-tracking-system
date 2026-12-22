/** Enquanto o editor carrega: ajustes à esquerda e folha à direita, como na tela pronta. */
export default function Loading() {
  return (
    <div role="status" aria-label="Carregando" className="animate-pulse">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div className="flex flex-col gap-3">
          <div className="h-3 w-20 rounded bg-white/[0.04]" />
          <div className="h-6 w-56 rounded bg-white/[0.07]" />
          <div className="h-4 w-40 rounded bg-white/[0.04]" />
        </div>
        <div className="hidden h-9 w-72 rounded-lg bg-white/[0.05] sm:block" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[330px_minmax(0,1fr)] xl:grid-cols-[392px_minmax(0,1fr)]">
        <div className="surface h-[560px]" />
        <div className="hidden h-[640px] rounded-2xl bg-white/[0.04] lg:block" />
      </div>
    </div>
  );
}
