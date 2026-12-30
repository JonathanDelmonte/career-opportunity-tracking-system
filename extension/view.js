/**
 * Desenho do painel. Cada tela é descrita por inteiro a cada novidade, e na página só muda o que mudou na
 * descrição: o botão que a pessoa está apertando, a lista que ela abriu e o campo em que ela escreve continuam
 * os mesmos.
 */

/** Descreve um elemento. O texto entra sempre como texto: o que vem das páginas nunca é interpretado. */
export const h = (tag, props, ...children) => ({ tag, props: props ?? {}, children: shown(children) });

const shown = (children) => children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false);
const textOf = (node) => (typeof node === "object" ? node.children.map(textOf).join("") : String(node));

/**
 * O que faz dois desenhos serem do mesmo elemento. Um botão com outro texto é outro botão: apertar um nunca
 * vale como clique no que entrou no lugar dele. Em listas, `key` diz de que item é cada um.
 */
function identity(node) {
  if (typeof node !== "object") return "texto";
  const { tag, props } = node;
  return `${tag}:${props.key ?? (tag === "button" ? textOf(node) : (props.name ?? props["aria-label"] ?? props.className ?? ""))}`;
}

/** O último desenho de cada elemento da página. */
const drawn = new WeakMap();

/** Deixa `parent` com o que está descrito em `children`. */
export function draw(parent, ...children) {
  const wanted = shown(children);
  const left = [...parent.childNodes];
  const kept = wanted.map((want) => {
    const id = identity(want);
    const at = left.findIndex((node) => drawn.get(node)?.id === id);
    return at < 0 ? null : left.splice(at, 1)[0];
  });
  // Tira antes de pôr: assim quem fica não sai do lugar, e tirar um elemento da página perde o clique dele.
  for (const node of left) node.remove();
  let place = parent.firstChild;
  wanted.forEach((want, i) => {
    const node = kept[i] ?? (typeof want === "object" ? document.createElement(want.tag) : document.createTextNode(""));
    update(node, want);
    if (node === place) place = place.nextSibling;
    else parent.insertBefore(node, place);
  });
}

/** O que a pessoa também muda na página: compara com o que está lá, e não com o último desenho. */
const TYPED = new Set(["value", "checked", "selected"]);
const SWITCHES = new Set(["disabled", "hidden", "open"]);

function update(node, want) {
  const { props: before = {}, heard = new Set() } = drawn.get(node) ?? {};
  if (typeof want !== "object") {
    if (node.data !== String(want)) node.data = String(want);
    drawn.set(node, { id: identity(want) });
    return;
  }
  const { props } = want;
  drawn.set(node, { id: identity(want), props, heard });
  draw(node, want.children);
  for (const name of new Set([...Object.keys(before), ...Object.keys(props)])) {
    const value = props[name] ?? null;
    if (name === "key") continue;
    if (name.startsWith("on")) {
      if (heard.has(name)) continue;
      heard.add(name);
      // Vale sempre o desenho mais recente.
      node.addEventListener(name.slice(2), (event) => drawn.get(node).props[name]?.(event));
    } else if (TYPED.has(name)) {
      if (value !== null && node[name] !== value) node[name] = value;
    } else if (value === (before[name] ?? null)) continue;
    else if (SWITCHES.has(name)) node[name] = Boolean(value);
    else if (value === null || value === false) node.removeAttribute(name === "className" ? "class" : name);
    else node.setAttribute(name === "className" ? "class" : name, value === true ? "" : value);
  }
}

// ───── Clique em curso ─────

/** Depois de soltar, o clique ainda leva um instante para chegar (no toque, ele vem por último). */
const CLICK_MS = 350;
/** Se o navegador não avisar que a pessoa soltou, o painel não fica parado. */
const PRESS_MAX_MS = 5_000;

let press = null;

function release(which = press) {
  if (!which || which !== press) return;
  clearTimeout(press.timer);
  press = null;
  which.done();
}
const releaseIn = (ms) => {
  const which = press;
  if (which) setTimeout(() => release(which), ms);
};

addEventListener(
  "pointerdown",
  (event) => {
    // A lista de opções do navegador continua aberta depois de soltar, e ele nem sempre avisa que ela fechou.
    if (event.button !== 0 || event.target.closest("select") || !event.target.closest("button, a, summary, label, input, textarea")) return;
    release();
    const which = {};
    which.free = new Promise((done) => (which.done = done));
    which.timer = setTimeout(() => release(which), PRESS_MAX_MS);
    press = which;
  },
  true,
);
addEventListener("pointerup", () => releaseIn(CLICK_MS), true);
addEventListener("pointercancel", () => release(), true);
addEventListener("click", () => releaseIn(0), true);

/** Espera o clique em curso terminar: enquanto a pessoa aperta, nada na tela sai do lugar. */
export const clickDone = () => press?.free ?? Promise.resolve();
