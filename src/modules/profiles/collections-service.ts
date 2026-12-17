import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { fieldErrorsFrom, type FieldErrors } from "@/lib/forms";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { assertProfileOwner, NotFoundError } from "./access";
import { collectionSchemas } from "./schemas";
import type { CollectionKind } from "./fields";

/** Nome do delegate Prisma de cada coleção. */
const MODEL: Record<CollectionKind, string> = {
  education: "education",
  experience: "experience",
  skill: "skill",
  language: "languageSkill",
  project: "project",
  certification: "certification",
  nationality: "nationality",
  workAuthorization: "workAuthorization",
  instruction: "profileInstruction",
};

const WITH_SKILLS: ReadonlySet<CollectionKind> = new Set(["experience", "project", "certification"]);

const DUPLICATE_MESSAGES: Partial<Record<CollectionKind, { field: string; message: string }>> = {
  skill: { field: "name", message: "Já existe uma competência com este nome neste perfil." },
  language: { field: "language", message: "Este idioma já está cadastrado." },
  nationality: { field: "countryCode", message: "Esta nacionalidade já está cadastrada." },
};

interface Delegate {
  findFirst(args: { where: Record<string, unknown>; select: Record<string, boolean> }): Promise<{ id: string } | null>;
  count(args: { where: Record<string, unknown> }): Promise<number>;
  create(args: { data: Record<string, unknown>; select: { id: true } }): Promise<{ id: string }>;
  update(args: { where: { id: string }; data: Record<string, unknown>; select: { id: true } }): Promise<{ id: string }>;
  delete(args: { where: { id: string } }): Promise<unknown>;
}

function delegate(client: Prisma.TransactionClient, kind: CollectionKind): Delegate {
  return (client as unknown as Record<string, Delegate>)[MODEL[kind]]!;
}

/** Limite de itens por coleção — evita abuso e mantém currículos legíveis. */
const MAX_ITEMS = 100;

export type CollectionResult = { ok: true; id: string } | { ok: false; message: string; fieldErrors?: FieldErrors };

export async function saveCollectionItem(params: {
  userId: string;
  profileId: string;
  kind: CollectionKind;
  itemId: string | null;
  raw: Record<string, unknown>;
  meta: RequestMeta;
}): Promise<CollectionResult> {
  const { userId, profileId, kind, itemId, raw, meta } = params;
  await assertProfileOwner(userId, profileId);

  const parsed = collectionSchemas[kind].safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Revise os campos destacados.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const { skillIds, translations, ...fields } = parsed.data as Record<string, unknown> & {
    skillIds?: string[];
    translations?: unknown;
  };

  const data: Record<string, unknown> = { ...fields };
  if (translations !== undefined) data.translations = translations ?? Prisma.DbNull;

  try {
    const id = await prisma.$transaction(async (tx) => {
      const d = delegate(tx, kind);

      if (itemId) {
        const existing = await d.findFirst({ where: { id: itemId, profileId }, select: { id: true } });
        if (!existing) throw new NotFoundError("Item não encontrado");
      } else if ((await d.count({ where: { profileId } })) >= MAX_ITEMS) {
        throw new LimitError(`Limite de ${MAX_ITEMS} itens atingido nesta seção.`);
      }

      if (WITH_SKILLS.has(kind)) {
        // Só vincula competências do mesmo perfil — nunca de outro perfil/usuário.
        const owned = skillIds?.length
          ? await tx.skill.findMany({ where: { id: { in: skillIds }, profileId }, select: { id: true } })
          : [];
        const refs = owned.map((s) => ({ id: s.id }));
        data.skills = itemId ? { set: refs } : { connect: refs };
      }

      if (kind === "nationality") {
        const others = await tx.nationality.count({ where: { profileId, ...(itemId ? { NOT: { id: itemId } } : {}) } });
        if (others === 0) data.isPrimary = true; // a única nacionalidade é sempre a principal
        if (data.isPrimary) {
          await tx.nationality.updateMany({
            where: { profileId, isPrimary: true, ...(itemId ? { NOT: { id: itemId } } : {}) },
            data: { isPrimary: false },
          });
        }
      }

      const saved = itemId
        ? await d.update({ where: { id: itemId }, data, select: { id: true } })
        : await d.create({ data: { ...data, profileId }, select: { id: true } });

      if (kind === "nationality" && !data.isPrimary) {
        // Garante que sempre haja uma principal quando houver nacionalidades.
        const primary = await tx.nationality.count({ where: { profileId, isPrimary: true } });
        if (primary === 0) await tx.nationality.update({ where: { id: saved.id }, data: { isPrimary: true } });
      }
      return saved.id;
    });

    await audit({
      action: itemId ? "profile.item.update" : "profile.item.create",
      userId,
      profileId,
      entityType: kind,
      entityId: id,
      ...meta,
    });
    return { ok: true, id };
  } catch (err) {
    return handleWriteError(err, kind);
  }
}

export async function deleteCollectionItem(params: {
  userId: string;
  profileId: string;
  kind: CollectionKind;
  itemId: string;
  meta: RequestMeta;
}): Promise<CollectionResult> {
  const { userId, profileId, kind, itemId, meta } = params;
  await assertProfileOwner(userId, profileId);
  try {
    await prisma.$transaction(async (tx) => {
      const d = delegate(tx, kind);
      const existing = await d.findFirst({ where: { id: itemId, profileId }, select: { id: true } });
      if (!existing) throw new NotFoundError("Item não encontrado");
      await d.delete({ where: { id: itemId } });
      if (kind === "nationality") {
        const primary = await tx.nationality.count({ where: { profileId, isPrimary: true } });
        if (primary === 0) {
          const next = await tx.nationality.findFirst({ where: { profileId }, orderBy: { createdAt: "asc" } });
          if (next) await tx.nationality.update({ where: { id: next.id }, data: { isPrimary: true } });
        }
      }
    });
    await audit({ action: "profile.item.delete", userId, profileId, entityType: kind, entityId: itemId, ...meta });
    return { ok: true, id: itemId };
  } catch (err) {
    return handleWriteError(err, kind);
  }
}

class LimitError extends Error {}

function handleWriteError(err: unknown, kind: CollectionKind): CollectionResult {
  if (err instanceof NotFoundError || err instanceof LimitError) return { ok: false, message: err.message };
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const dup = DUPLICATE_MESSAGES[kind];
      return dup
        ? { ok: false, message: dup.message, fieldErrors: { [dup.field]: [dup.message] } }
        : { ok: false, message: "Registro duplicado." };
    }
    if (err.code === "P2025") return { ok: false, message: "Item não encontrado." };
  }
  const msg = err instanceof Error ? err.message : "";
  if (/check constraint/i.test(msg)) return { ok: false, message: "Datas ou valores inconsistentes. Revise o formulário." };
  throw err;
}
