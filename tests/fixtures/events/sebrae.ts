/**
 * Páginas e lista de páginas com a marcação das lojas do Sebrae (22/12/2026). Os eventos, endereços e textos
 * são fictícios.
 */

export interface SebraePageFields {
  name: string;
  /** "Palestra", "Oficina", "Cursos Presenciais", "Missão/Caravana". */
  type: string;
  theme: string;
  place: string;
  city: string | null;
  /** Uma linha por encontro ("03/02/2027: 18:30h - 22:30h") ou uma só ("28/01 às 09:00", "de 23/02 a 05/03"). */
  when: string[];
  /** "aaaammdd", como a loja guarda. */
  day: string;
  price: string;
  available: boolean;
  /** "Ambos", "Pessoa Jurídica". */
  audience: string;
  profile: string | null;
  objective: string;
  about: string;
}

const DEFAULTS: SebraePageFields = {
  name: "Primeiros passos para abrir um negócio",
  type: "Palestra",
  theme: "Empreendedorismo",
  place: "RUA DAS PALMEIRAS - 100 -  - CENTRO - SÃO PAULO",
  city: "SÃO PAULO",
  when: ["28/01 às 09:00"],
  day: "20270128",
  price: "0",
  available: true,
  audience: "Ambos",
  profile: "Potencial Empresário, Microempreendedor Individual",
  objective: "Mostrar o que decidir antes de abrir um pequeno negócio.",
  about: "<p>Conteúdo:</p><ul><li><p>A ideia e o mercado;</p></li><li><p>Os custos do começo.</p></li></ul>",
};

const row = (label: string, value: string) => `            <tr>
                <th class="col label" scope="row">${label}</th>
                <td class="col data" data-th="${label}">${value}</td>
            </tr>`;
const info = (icon: string, name: string, value: string) => `<div class="infos-wrapper">
                        <div class="${icon}">
                            <img class="no-lazy" src="https://sp.loja.sebrae.com.br/static/images/${icon}.svg" />
                        </div>
                        <span class="${name}">
                            ${value}                        </span>
                    </div>`;

export function sebraePage(over: Partial<SebraePageFields> = {}): string {
  const p = { ...DEFAULTS, ...over };
  const slug = p.theme.toLowerCase().replace(/ /g, "");
  const datetime = p.when.length > 1 || p.when[0]!.includes("/20") ? p.when.map((w) => `${w}<br />`).join("\n") : p.when[0]!;
  // O dia vira um campo de preço: 20270128 → "R$ 20.270.128,00".
  const day = `R$ ${Number(p.day).toLocaleString("pt-BR")},00`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
    <title>${p.name}</title>
    <meta property="product:price:amount" content="${p.price}"/>
    <meta property="product:price:currency"
      content="BRL"/>
</head>
<body>
<h1 class="page-title"><span class="base" data-ui-id="page-title-wrapper" itemprop="name">${p.name}</span></h1>
<div class="pdp-image-wrapper">
    <div class="pdp-shorts">
        <span class="short-title">
            ${p.type} /             <span class="${slug}">
                ${p.theme}            </span>
        </span>
    </div>
    <div class="pdp-name">
        <span class="short-name">${p.name}</span></span>
    </div>
    <div class="pdp-duration">
        ${info("building", "place", p.place)}
        ${p.city ? info("marker", "city", p.city) : ""}
        ${info("date", "datetime", datetime)}
    </div>
</div>
<div class="stock ${p.available ? "available" : "unavailable"}" title="Disponibilidade">
    <span>${p.available ? "Em estoque" : "Fora de estoque"}</span>
</div>
<div class="pdp-objective">
    <div class="title">
        <span>O QUE VOCÊ VAI APRENDER</span>
    </div>
            <div class="subtitle">
            <span>Objetivo da ${p.type}</span>
        </div>
        <div class="objective">
            ${p.objective}        </div>
        <div class="subtitle">
        <span>Descrição</span>
    </div>
</div>
<div class="product attribute description">
        <div class="value"><style>#html-body [data-pb-style=JOCM3NM]{display:flex}</style><div data-content-type="row"><div data-content-type="text">${p.about}</div></div></div>
</div>
<script type="text/x-magento-init">{"*": {}}</script>
<div class="additional-attributes-wrapper table-wrapper">
    <table class="data table additional-attributes" id="product-attribute-specs-table">
        <caption class="table-caption">Mais Informações</caption>
        <tbody>
${[
  row("Accept Required", "Não"),
  row("Público do Evento", p.audience),
  p.profile ? row("Perfil", p.profile) : "",
  row("Forma de Execução", p.type),
  row("Temas", p.theme),
  p.city ? row("Cidade", p.city) : "",
  row("Data inicio", `<span class="price">${day}</span>`),
].filter(Boolean).join("\n")}
        </tbody>
    </table>
</div>
</body>
</html>`;
}

/** A lista de páginas que a loja declara no robots.txt: eventos no meio de cursos, vídeos e categorias. */
export function sebraeSitemap(state: string, events: { path: string; modified?: string }[] = []): string {
  const store = `https://${state.toLowerCase()}.loja.sebrae.com.br`;
  const url = (path: string, modified: string | null) => `<url><loc>${store}/${path}</loc>${modified ? `<lastmod>${modified}</lastmod>` : ""}<changefreq>daily</changefreq><priority>1.0</priority><image:image><image:loc>${store}/media/catalog/product/x.png</image:loc><image:title>Exemplo</image:title></image:image></url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${[url("", null), url("eventos", "2026-12-17T03:02:45+00:00"), url("curso-on-line-exemplo-001", "2026-12-16T04:00:16+00:00"), ...events.map((e) => url(e.path, e.modified ?? "2026-12-16T04:00:16+00:00"))].join("\n")}
</urlset>
`;
}

export const SEBRAE_ROBOTS = `User-agent: *
Disallow: /index.php/
Disallow: /*?
Disallow: /checkout/
Disallow: /catalog/
Disallow: /customer/
Disallow: /*SID=

Sitemap: https://sp.loja.sebrae.com.br/media/sitemap/sitemap_sp.xml
`;
