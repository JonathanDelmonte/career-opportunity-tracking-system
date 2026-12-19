/** Enquanto a seção carrega: o cabeçalho e o menu continuam na tela (estão no layout). */
export default function Loading() {
  return (
    <div role="status" aria-label="Carregando" className="animate-pulse">
      <div className="mb-5 flex items-center gap-4">
        <div className="size-11 rounded-xl bg-white/[0.05]" />
        <div className="flex flex-col gap-2">
          <div className="h-4 w-36 rounded bg-white/[0.07]" />
          <div className="h-3 w-56 rounded bg-white/[0.04]" />
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <div className="surface h-28" />
        <div className="surface h-28" />
        <div className="surface h-28" />
      </div>
    </div>
  );
}
