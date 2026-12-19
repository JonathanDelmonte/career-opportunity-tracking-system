import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { assertProfileOwner, listProfiles, NotFoundError, resolveActiveProfileId } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { deleteProfile, followProfile, updatePersonal } from "@/modules/profiles/profile-service";
import { getResumeForUser } from "@/modules/resumes/service";
import { META, makeProfile, makeUser, personalInput, resetDatabase } from "./helpers";

beforeEach(resetDatabase);

describe("criação de perfil", () => {
  it("cria o currículo mestre e torna o perfil ativo", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);

    const resumes = await prisma.resume.findMany({ where: { profileId: profile.id } });
    expect(resumes).toHaveLength(1);
    expect(resumes[0]).toMatchObject({ kind: "MASTER", language: "pt-BR" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).activeProfileId).toBe(profile.id);
  });

  it("calcula a idade a partir da data de nascimento e identifica menores", async () => {
    const userId = await makeUser("ana@example.com");
    const today = new Date();
    const sixteen = `${today.getUTCFullYear() - 16}-01-01`;
    const minor = await makeProfile(userId, { label: "Irmão", fullName: "Caio Teste", birthDate: sixteen });

    const agg = await loadProfileAggregate(userId, minor.id);
    expect(agg.age === 15 || agg.age === 16).toBe(true);
    expect(agg.isMinor).toBe(true);
  });
});

describe("nome do perfil no menu", () => {
  const labelOf = async (id: string) => (await prisma.profile.findUniqueOrThrow({ where: { id } })).label;

  it("nasce com o nome da pessoa e acompanha a correção desse nome", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId, { label: "" });
    expect(await labelOf(profile.id)).toBe("Ana Beatriz Teste");

    await updatePersonal(userId, profile.id, personalInput({ fullName: "Ana Beatriz Souza" }), META);
    expect(await labelOf(profile.id)).toBe("Ana Beatriz Souza");
  });

  it("um apelido escolhido pela pessoa não muda quando o nome é corrigido", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId, { label: "Trabalho" });
    await updatePersonal(userId, profile.id, personalInput({ fullName: "Ana Beatriz Souza" }), META);
    expect(await labelOf(profile.id)).toBe("Trabalho");
  });
});

describe("perfil em uso", () => {
  const activeOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).activeProfileId;

  it("passa a ser o perfil aberto, sem virar registro de atividade", async () => {
    const userId = await makeUser("ana@example.com");
    const first = await makeProfile(userId);
    const second = await makeProfile(userId, { fullName: "Caio Teste" });
    expect(await activeOf(userId)).toBe(second.id);

    await followProfile(userId, first.id);
    expect(await activeOf(userId)).toBe(first.id);
    expect(await prisma.auditLog.count({ where: { userId, action: "profile.activate" } })).toBe(0);
  });

  it("nunca passa a ser o perfil de outra conta", async () => {
    const ana = await makeUser("ana@example.com");
    const bruno = await makeUser("bruno@example.com");
    const profile = await makeProfile(ana);
    await expect(followProfile(bruno, profile.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await activeOf(bruno)).toBeNull();
  });
});

describe("isolamento entre contas", () => {
  it("uma conta não enxerga, não altera e não exclui perfis de outra", async () => {
    const ana = await makeUser("ana@example.com");
    const bruno = await makeUser("bruno@example.com");
    const profile = await makeProfile(ana);
    const master = await prisma.resume.findFirstOrThrow({ where: { profileId: profile.id } });

    await expect(assertProfileOwner(bruno, profile.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(loadProfileAggregate(bruno, profile.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updatePersonal(bruno, profile.id, personalInput({ fullName: "Invasor" }), META)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(deleteProfile(bruno, profile.id, META)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getResumeForUser(bruno, master.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await listProfiles(bruno)).toEqual([]);
    expect(await resolveActiveProfileId(bruno, profile.id)).toBeNull();

    const untouched = await loadProfileAggregate(ana, profile.id);
    expect(untouched.personal?.fullName).toBe("Ana Beatriz Teste");
  });
});

describe("dados pessoais sensíveis", () => {
  it("e-mail de contato, telefone e endereço ficam criptografados no banco", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    await updatePersonal(userId, profile.id, personalInput(), META);

    const raw = await prisma.personalInformation.findUniqueOrThrow({ where: { profileId: profile.id } });
    for (const [enc, plain] of [
      [raw.contactEmailEnc, "ana.contato@example.com"],
      [raw.phoneEnc, "98888-7777"],
      [raw.addressEnc, "Rua Exemplo"],
    ] as const) {
      expect(enc).toBeTruthy();
      expect(enc).not.toContain(plain);
    }

    const agg = await loadProfileAggregate(userId, profile.id);
    expect(agg.personal).toMatchObject({
      contactEmail: "ana.contato@example.com",
      phone: "(31) 98888-7777",
      address: "Rua Exemplo, 100",
    });
  });

  it("um valor cifrado não pode ser copiado de um perfil para outro", async () => {
    const userId = await makeUser("ana@example.com");
    const a = await makeProfile(userId, { label: "A" });
    const b = await makeProfile(userId, { label: "B" });
    await updatePersonal(userId, a.id, personalInput(), META);

    const rawA = await prisma.personalInformation.findUniqueOrThrow({ where: { profileId: a.id } });
    await prisma.personalInformation.update({ where: { profileId: b.id }, data: { phoneEnc: rawA.phoneEnc } });
    await expect(loadProfileAggregate(userId, b.id)).rejects.toThrow();
  });
});
