const reduced = new WeakMap<File, number>();

/** Tamanho que a foto tinha antes de ser reduzida por `shrinkPhoto`. */
export const originalSize = (file: File) => reduced.get(file);

/**
 * Foto acima do limite (comum na câmera do celular): refaz em JPEG menor, ainda nítida para ler um
 * documento. Outros arquivos, ou uma imagem que não abre, voltam como vieram.
 */
export async function shrinkPhoto(file: File, maxBytes: number): Promise<File> {
  if (file.size <= maxBytes || !/^image\/(jpeg|png)$/.test(file.type)) return file;
  try {
    const photo = await createImageBitmap(file);
    for (const side of [3200, 2400, 1600]) {
      const scale = Math.min(1, side / Math.max(photo.width, photo.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(photo.width * scale);
      canvas.height = Math.round(photo.height * scale);
      const ctx = canvas.getContext("2d")!;
      // JPEG não tem transparência: sem o fundo branco, um PNG recortado sairia sobre preto.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.86));
      if (blob && blob.size <= maxBytes) {
        const small = new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" });
        reduced.set(small, file.size);
        return small;
      }
    }
  } catch {
    // Imagem danificada ou sem memória no aparelho: segue o original, e o limite de tamanho avisa.
  }
  return file;
}
