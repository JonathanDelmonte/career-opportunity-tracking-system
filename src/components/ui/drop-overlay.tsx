import { UploadCloud } from "lucide-react";

/** Cobre a página enquanto um arquivo é arrastado sobre ela: dá para soltar em qualquer lugar. */
export function DropOverlay({ text }: { text: string }) {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 flex animate-fade-in items-center justify-center bg-ink-950/85 p-6">
      <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-accent bg-ink-900 px-16 py-12 text-center">
        <UploadCloud className="size-10 text-accent" />
        <p className="mt-4 text-lg font-semibold text-fg">{text}</p>
      </div>
    </div>
  );
}
