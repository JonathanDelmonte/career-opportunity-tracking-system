/** Referências legais citadas nos resultados de elegibilidade (exibidas ao usuário). */
export type LegalRef = { id: string; label: string; url?: string };

export const LEGAL = {
  CF_7_XXXIII: {
    id: "CF_7_XXXIII",
    label: "Constituição Federal, art. 7º, XXXIII",
    url: "https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm",
  },
  CLT_MENOR: {
    id: "CLT_MENOR",
    label: "CLT, arts. 402 a 441 (proteção do trabalho do menor)",
    url: "https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm",
  },
  CLT_APRENDIZ: {
    id: "CLT_APRENDIZ",
    label: "CLT, arts. 428 a 433 (contrato de aprendizagem)",
    url: "https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm",
  },
  LEI_APRENDIZAGEM: {
    id: "LEI_APRENDIZAGEM",
    label: "Lei 10.097/2000 (aprendizagem profissional)",
    url: "https://www.planalto.gov.br/ccivil_03/leis/l10097.htm",
  },
  DECRETO_APRENDIZAGEM: {
    id: "DECRETO_APRENDIZAGEM",
    label: "Decreto 9.579/2018 (regulamenta a aprendizagem)",
    url: "https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/decreto/d9579.htm",
  },
  LEI_ESTAGIO: {
    id: "LEI_ESTAGIO",
    label: "Lei 11.788/2008 (Lei do Estágio), arts. 1º, 3º e 10",
    url: "https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2008/lei/l11788.htm",
  },
  ECA: {
    id: "ECA",
    label: "ECA — Lei 8.069/1990, arts. 60 a 69",
    url: "https://www.planalto.gov.br/ccivil_03/leis/l8069.htm",
  },
  LISTA_TIP: {
    id: "LISTA_TIP",
    label: "Decreto 6.481/2008 (Lista das Piores Formas de Trabalho Infantil — TIP)",
    url: "https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2008/decreto/d6481.htm",
  },
  LEI_VOLUNTARIADO: {
    id: "LEI_VOLUNTARIADO",
    label: "Lei 9.608/1998 (serviço voluntário)",
    url: "https://www.planalto.gov.br/ccivil_03/leis/l9608.htm",
  },
  CC_CAPACIDADE: {
    id: "CC_CAPACIDADE",
    label: "Código Civil, arts. 4º e 5º (capacidade civil e emancipação)",
    url: "https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm",
  },
  TST_ESTAGIO_16: {
    id: "TST_ESTAGIO_16",
    label: "Entendimento do TST/MPT: a vedação do art. 7º, XXXIII, da CF alcança o estágio (mínimo de 16 anos)",
  },
  DIRETIVA_94_33: {
    id: "DIRETIVA_94_33",
    label: "Diretiva 94/33/CE (proteção dos jovens no trabalho)",
    url: "https://eur-lex.europa.eu/legal-content/PT/ALL/?uri=CELEX:31994L0033",
  },
  TFUE_45: {
    id: "TFUE_45",
    label: "TFUE, art. 45 (livre circulação de trabalhadores)",
    url: "https://eur-lex.europa.eu/legal-content/PT/TXT/?uri=CELEX:12012E045",
  },
  DIRETIVA_2004_38: {
    id: "DIRETIVA_2004_38",
    label: "Diretiva 2004/38/CE (direito de residência de cidadãos da UE)",
    url: "https://eur-lex.europa.eu/legal-content/PT/ALL/?uri=CELEX:32004L0038",
  },
  REG_492_2011: {
    id: "REG_492_2011",
    label: "Regulamento (UE) 492/2011 (igualdade de acesso ao emprego)",
    url: "https://eur-lex.europa.eu/legal-content/PT/ALL/?uri=CELEX:32011R0492",
  },
  ACORDO_EEE: { id: "ACORDO_EEE", label: "Acordo sobre o Espaço Econômico Europeu, art. 28" },
  ACORDO_SUICA: {
    id: "ACORDO_SUICA",
    label: "Acordo UE–Suíça sobre a Livre Circulação de Pessoas (1999)",
  },
  MERCOSUL_RESIDENCIA: {
    id: "MERCOSUL_RESIDENCIA",
    label: "Acordo sobre Residência para Nacionais dos Estados Partes do Mercosul, Bolívia e Chile (2002)",
  },
  CTB_140: {
    id: "CTB_140",
    label: "Código de Trânsito Brasileiro, art. 140 (habilitação exige 18 anos)",
    url: "https://www.planalto.gov.br/ccivil_03/leis/l9503compilada.htm",
  },
} as const satisfies Record<string, LegalRef>;
