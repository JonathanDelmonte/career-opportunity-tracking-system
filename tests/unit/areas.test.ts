import { describe, expect, it } from "vitest";
import { AREA_LABELS, areaLabel, isArea, UNKNOWN_AREA, type Area } from "@/modules/sources/areas";
import { detectArea } from "@/modules/sources/detect-area";

/** Títulos de anúncios reais, sem o nome da empresa, nos idiomas das fontes. */
const TITLES: Record<Area, string[]> = {
  SOFTWARE: ["Desenvolvedor Back-end Java Pleno", "Estágio em Desenvolvimento de Software", "Estagiário de Sistemas de Informação", "Senior Systems Software Engineer, GPU Compute", "Backend Developer (Java/Spring Boot, AWS) – Internal (m/f/d) | Munich | Hybrid", "Desarrollador Full Stack", "Embedded-Entwickler (m/w/d) – Hardware und Software"],
  DATA: ["Analista de Dados Pleno", "Data Analyst Intern", "Senior Data Engineer, Ads Data (AI Native)", "Analista de Business Intelligence", "Cientista de Dados", "Estágio em Estatística", "Intern - Data Analysis and Visualization"],
  IT: ["Estagiário de TI", "Analista de Infraestrutura", "Cloud Operations Engineer I (Weekend Shift)", "Monitor de Informática"],
  PRODUCT: ["Senior Product Manager - Financials", "Projektleiter TGA / Fachplaner HLS (m/w/d)", "Scrum Master", "Gerente de Projetos"],
  DESIGN: ["UX/UI Designer", "Designer Gráfico", "Senior Level Designer", "Creative Manager (m/w/d)"],
  MARKETING: ["Estágio em Marketing", "Event Manager", "Social Media", "Events Manager Growth (UK Based"],
  SALES: ["Vendedor(a) de Loja", "Senior Business Development Specialist", "Trainee Comercial", "Corretor de Imóveis"],
  SUPPORT: ["Atendente de Telemarketing", "Jovem Aprendiz - Atendimento", "Jovem Aprendiz - Teleatendimento", "Customer Success Manager"],
  MANAGEMENT: ["Jovem Aprendiz Administrativo", "Auxiliar de Escritório", "Recepcionista", "Jovem Aprendiz - Recepção", "Assistant administratif"],
  FINANCE: ["Assistente Financeiro", "Senior Bookkeeper - Beds, Bucks and Herts (Part-time, Self-employed)", "Contable", "Estágio em Ciências Econômicas", "Spezialist Bewertung Investment Portfolio"],
  HR: ["Healthcare Recruiter", "Analista de Departamento Pessoal", "Estágio em Recursos Humanos"],
  LEGAL: ["Advogado Trabalhista", "Estágio em Direito", "Legal Counsel", "Gabinete da 2 Vara Cível e da Fazenda Pública", "Secretaria da 1ª Vara da Infância e Juventude da Comarca de Vitória"],
  ENGINEERING: ["Eletricista de Manutenção", "Programador CNC", "Engenheiro Civil", "Feinwerkmechaniker (m/w/d)", "Auxiliar de Produção", "Estágio em Engenharia Química", "Estágio - Técnico em Edificações"],
  LOGISTICS: ["Auxiliar de Logística", "Manager Supply Chain Operations", "Chef d'équipe logistique / Team Leader H/F", "Entregador"],
  AGRO: ["Engenheiro Agrônomo", "Gerente de Fazenda", "Ingénieur Agronome /nouvelle aquitaine"],
  HEALTH: ["Técnico de Enfermagem", "Infirmier(ère)", "Cuidador de Idosos", "Estágio em Nutrição", "Terapia Ocupacional"],
  EDUCATION: ["Professor de Matemática", "Auxiliar de Sala", "Lab Technician, Lab Operations", "Bolsista Ensino Médio", "Estágio Superior em Letras"],
  SERVICES: ["Operador de Caixa", "Camarero/a", "Auxiliar de Limpeza", "Vendeur en boutique"],
};

describe("área profissional da vaga", () => {
  it.each(Object.entries(TITLES))("%s", (area, titles) => {
    expect(titles.map((title) => [title, detectArea(title)])).toEqual(titles.map((title) => [title, area]));
  });

  it("o cargo vem antes do time, do assunto e das etiquetas; elas só decidem quando o título não diz", () => {
    expect(detectArea("Healthcare Recruiter", ["Engineering"])).toBe("HR");
    expect(detectArea("Senior Product Manager - Data Platform", ["Data"])).toBe("PRODUCT");
    expect(detectArea("Werkstudent (m/w/d)", ["Marketing & Sales"])).toBe("SALES");
    expect(detectArea("Programa de Trainee 2027", ["Logística"])).toBe("LOGISTICS");
    expect(detectArea("Teamleitung", ["Business Development"])).toBe("SALES");
  });

  it("consultoria existe em qualquer área: fica na do assunto e, sem assunto, na de gestão", () => {
    expect(detectArea("Full-Stack Web Development Consultant")).toBe("SOFTWARE");
    expect(detectArea("Portfolio Data Consultant")).toBe("DATA");
    expect(detectArea("Senior Consultant (m/w/d)", ["Supply Chain"])).toBe("LOGISTICS");
    expect(detectArea("Unternehmensberater (m/w/d)")).toBe("MANAGEMENT");
    expect(detectArea("Associate Manager", ["Business Consulting"])).toBe("MANAGEMENT");
  });

  it("o que nem o título nem as etiquetas dizem fica como não identificado", () => {
    for (const title of ["Programa de Trainee 2027", "Menor Aprendiz", "Open application", ""]) expect(detectArea(title)).toBe(UNKNOWN_AREA);
    expect([areaLabel(UNKNOWN_AREA), areaLabel(null)]).toEqual(["Área não identificada", "Área não identificada"]);
    expect(areaLabel("DATA")).toBe(AREA_LABELS.DATA);
    // Nomes herdados de Object não são áreas.
    expect(isArea("toString")).toBe(false);
  });
});
