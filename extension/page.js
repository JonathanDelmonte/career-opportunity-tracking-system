/**
 * Leitor de formulários: a parte da extensão que roda dentro da página, só na aba em que a pessoa usou o
 * Farol. Lê perguntas e opções, escreve as respostas que o Farol mandou e percebe quando a candidatura
 * sai. O que já estava digitado não sai da página; campo de senha não é lido; aceite, assunto sensível e
 * CAPTCHA ficam com a pessoa.
 */
(() => {
  if (globalThis.__farol) return false;

  // ───── Texto e espera ─────

  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const norm = (s) =>
    clean(s)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}+#]+/gu, " ")
      .trim();
  const digits = (s) => String(s ?? "").replace(/\D/g, "");

  async function until(test, ms = 1500, every = 40) {
    const end = Date.now() + ms;
    for (;;) {
      const found = test();
      if (found) return found;
      if (Date.now() >= end) return null;
      await wait(every);
    }
  }

  // ───── Página, inclusive dentro de componentes ─────

  /** Documento e raízes abertas de componentes: alguns sites de vagas escondem o formulário nelas. */
  function roots() {
    const found = [document];
    for (let i = 0; i < found.length && i < 500; i++) for (const el of found[i].querySelectorAll("*")) if (el.shadowRoot) found.push(el.shadowRoot);
    return found;
  }
  const all = (selector) => roots().flatMap((root) => [...root.querySelectorAll(selector)]);
  const parentOf = (el) => el.parentElement ?? (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);
  function closest(el, selector) {
    for (let n = el; n; n = parentOf(n)) if (n.matches(selector)) return n;
    return null;
  }
  const holds = (box, el) => {
    for (let n = el; n; n = parentOf(n)) if (n === box) return true;
    return false;
  };
  const byId = (near, id) => near.getRootNode().getElementById?.(id) ?? document.getElementById(id);
  const labelOf = (el) => (el.id ? el.getRootNode().querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);

  const rendered = (el) => el.checkVisibility({ checkVisibilityCSS: true });
  /** À vista de quem usa: campos-armadilha (transparentes, minúsculos ou fora da tela) não contam. */
  function visible(el) {
    if (!el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && r.right + scrollX > 0 && r.bottom + scrollY > 0;
  }

  const NOISE = 'script, style, svg, noscript, template, select, textarea, button, [aria-hidden="true"], [role="alert"], [role="listbox"], [role="status"], [role="log"]';

  /** Texto de um elemento, sem enfeites nem mensagens de erro. Com `stop`, só o que vem antes dele. */
  function textOf(root, stop = null) {
    const parts = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => {
      if (n === stop || n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      return n.matches(NOISE) && !(stop && n.contains(stop)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    });
    let last = null;
    for (let n = walker.nextNode(); n && n !== stop; n = walker.nextNode()) {
      // Pedaços vizinhos são o mesmo texto ("+" e "55"); entre elementos, há um espaço.
      if (last && n.previousSibling === last) parts[parts.length - 1] += n.data;
      else parts.push(n.data);
      last = n;
    }
    return clean(parts.join(" "));
  }

  const REQUIRED_MARK = /[*✱＊]|\((?:required|obrigat[óo]ri[oa]|requerido|obligatorio|obbligatorio|pflichtfeld)\)/i;
  const tidy = (label) => clean(label.replace(/[*✱＊]+/g, " ").replace(/\((?:required|obrigat[óo]ri[oa]|requerido|obligatorio|obbligatorio|pflichtfeld)\)/gi, " ")).slice(0, 600);

  // ───── Rótulos ─────

  const CONTROL = 'input:not([type="hidden"]):not([aria-hidden="true"]), textarea, select, [role="combobox"], [contenteditable=""], [contenteditable="true"], button[aria-pressed]';
  const LABELISH = 'label, legend, h1, h2, h3, h4, h5, h6, strong, b, [class*="label" i], [class*="question" i], [class*="title" i], [class*="heading" i]';
  /** Botões de anexar costumam ser o "rótulo" do campo de arquivo; a pergunta está em volta. */
  const ACTION_LABEL = /^(attach|upload|browse|choose|select|add|anexar|anexe|enviar|escolher|escolha|selecionar|selecione|adicionar|adjuntar|subir|carica|scegli|datei|parcourir|joindre)\b/;

  function labelledBy(el) {
    const ids = clean(el.getAttribute("aria-labelledby"));
    return ids ? clean(ids.split(" ").map((id) => byId(el, id)).filter(Boolean).map((n) => textOf(n)).join(" ")) : "";
  }

  /** Rótulo ligado ao campo no HTML. */
  function ownLabel(el) {
    const by = labelledBy(el);
    if (by) return by;
    const linked = labelOf(el);
    const text = linked ? textOf(linked, linked.contains(el) ? el : null) || textOf(linked) : "";
    if (text) return text;
    const wrap = el.closest("label");
    if (wrap) {
      const named = [...wrap.querySelectorAll('[class*="label" i], [class*="question" i], [class*="title" i]')].find((n) => !n.contains(el) && n.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && textOf(n));
      const around = named ? textOf(named) : textOf(wrap, el) || textOf(wrap);
      if (around) return around;
    }
    return clean(el.getAttribute("aria-label"));
  }

  const hasOther = (node, mine) => {
    const found = [...(node.matches(CONTROL) ? [node] : []), ...node.querySelectorAll(CONTROL)];
    return found.some((c) => !mine.includes(c));
  };

  /** Pergunta escrita perto do campo, sem ligação no HTML: o começo do bloco em que ele está. */
  function nearbyLabel(start, mine) {
    let node = start;
    for (let depth = 0; depth < 10 && node; depth++) {
      const blocks = [];
      for (let s = node.previousSibling; s; s = s.previousSibling) {
        if (s.nodeType === Node.TEXT_NODE) {
          if (clean(s.data)) blocks.unshift({ text: clean(s.data), strong: false });
          continue;
        }
        if (s.nodeType !== Node.ELEMENT_NODE || s.matches(NOISE)) continue;
        if (hasOther(s, mine)) break;
        const text = textOf(s);
        if (text) blocks.unshift({ text, strong: s.matches(LABELISH) || Boolean(s.querySelector(LABELISH)) });
      }
      const best = blocks.find((b) => b.strong) ?? blocks[0];
      if (best) return best.text;
      node = parentOf(node);
      if (!node || node.matches("form, main, body")) return "";
    }
    return "";
  }

  function commonBox(els) {
    let box = parentOf(els[0]);
    while (box && !els.every((e) => holds(box, e))) box = parentOf(box);
    return box ?? document.body;
  }

  /** Pergunta de um conjunto de opções: a legenda, o rótulo do grupo ou o texto antes da primeira opção. */
  function groupLabel(els) {
    const common = commonBox(els);
    const box = closest(common, 'fieldset, [role="radiogroup"], [role="group"]');
    const own = box && !hasOther(box, els) ? box : common;
    const legend = own.querySelector("legend");
    const text = (legend && textOf(legend)) || labelledBy(own) || clean(own.getAttribute("aria-label"));
    if (text) return text;
    if (els.length > 1) {
      let first = els[0];
      while (parentOf(first) && parentOf(first) !== own && !els.slice(1).some((e) => holds(parentOf(first), e))) first = parentOf(first);
      const before = own.getRootNode() === first.getRootNode() ? textOf(own, first) : "";
      if (before) return before;
    }
    return nearbyLabel(own, els);
  }

  function optionText(el) {
    const wrap = el.closest("label");
    const text = (wrap && textOf(wrap)) || (labelOf(el) && textOf(labelOf(el))) || labelledBy(el) || clean(el.getAttribute("aria-label"));
    if (text) return text;
    for (let s = el.nextSibling; s; s = s.nextSibling) {
      const next = s.nodeType === Node.TEXT_NODE ? clean(s.data) : s.nodeType === Node.ELEMENT_NODE && !s.matches(CONTROL) ? textOf(s) : "";
      if (next) return next;
    }
    return textOf(el) || clean(el.value);
  }

  const HEADING = 'h1, h2, h3, h4, h5, h6, [role="heading"], [class*="section-header" i], [class*="section-title" i]';
  const DEMOGRAPHIC = '[id*="demographic" i], [class*="demographic" i], [class^="eeo" i], [class*=" eeo" i], [id^="eeo" i], [class*="diversity" i], [id*="diversity" i]';

  /** Título do bloco em que o campo está: é ele que entrega uma pesquisa de diversidade, por exemplo. */
  function sectionOf(el, label) {
    const hint = closest(el, DEMOGRAPHIC) ? "Demographic survey. " : "";
    for (let node = el, depth = 0; node && depth < 14; node = parentOf(node), depth++) {
      const legend = node.matches("fieldset") ? node.querySelector("legend") : null;
      if (legend && textOf(legend) && tidy(textOf(legend)) !== label) return `${hint}${textOf(legend)}`.slice(0, 400);
      for (let s = node.previousElementSibling; s; s = s.previousElementSibling) {
        // Título dentro de um bloco com campos é daquele bloco, não deste.
        const title = s.matches(HEADING) ? s : s.querySelector(CONTROL) ? null : [...s.querySelectorAll(HEADING)].pop();
        const text = title ? textOf(title) : "";
        if (text && tidy(text) !== label) return `${hint}${text}`.slice(0, 400);
      }
      if (node.matches("form, body")) break;
    }
    return hint.trim() || null;
  }

  function isRequired(els, label) {
    if (els.some((e) => e.required || e.getAttribute("aria-required") === "true")) return true;
    if (REQUIRED_MARK.test(label)) return true;
    const boxes = [labelOf(els[0]), els[0].closest("label"), closest(els[0], 'fieldset, [role="group"], [role="radiogroup"]')].filter(Boolean);
    return boxes.some((b) => b.getAttribute("aria-required") === "true" || /(^|[\s_-])required/i.test(b.className?.baseVal ?? b.className ?? "") || (b.matches("label") && REQUIRED_MARK.test(b.textContent)));
  }

  // ───── Campos ─────

  const SKIP_AREA = 'nav, footer, [role="search"], [role="navigation"], [role="listbox"], [role="menu"], [id*="cookie" i], [class*="cookie" i], [id*="onetrust" i], [class*="newsletter" i], .iti__dropdown-content, .grecaptcha-badge';
  const TEXT_TYPES = new Set(["text", "email", "tel", "url", "number", "date", "month", ""]);
  const CAPTCHA_NAME = /captcha|turnstile/i;
  const TRAP_LABEL = /\b(leave (this|it)( field)? (blank|empty)|nao preench\w+|deixe (este campo )?em branco|honeypot)\b/;
  const EMPTY_CHOICE = /^((please )?(select|choose|pick)( (an? )?(option|one|answer|value))?|selecion(e|ar)( uma opcao)?|escolh(a|er)( uma opcao)?|seleccion(a|e|ar)( una opcion)?|elige|selezion(a|are)|scegli|bitte (aus)?wahlen|auswahlen|choisi(r|ssez)|selectionne[rz]|start typing|type here|digite( aqui)?|none selected|nenhum selecionado)?$/;
  const DATE_FORMAT = /^(dd|mm|yyyy|aaaa)([/.\-])(dd|mm|yyyy|aaaa)\2(dd|mm|yyyy|aaaa)$/i;

  function skipped(el) {
    const area = closest(el, SKIP_AREA);
    return Boolean(area) && area !== document.body && area !== document.documentElement && !area.querySelector('input[type="file"], textarea');
  }

  const comboBox = (el) => el.closest('[class*="select__control"], [class*="Select-control"], [class*="-control"]') ?? el;

  /** O que está escolhido numa lista personalizada (react-select e parecidas). */
  function comboValue(el) {
    const box = comboBox(el);
    const many = [...box.querySelectorAll('[class*="multi-value__label"], [class*="multiValueLabel"]')].map((n) => textOf(n));
    if (many.length) return many;
    const one = box.querySelector('[class*="single-value"], [class*="singleValue"]');
    if (one) return [textOf(one)].filter(Boolean);
    if (el.tagName === "INPUT") return [clean(el.value)].filter(Boolean);
    const text = textOf(el);
    return text && !EMPTY_CHOICE.test(norm(text)) && !el.querySelector('[class*="placeholder" i]') ? [text] : [];
  }

  const isOn = (el) => el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-pressed") === "true" || el.getAttribute("aria-selected") === "true" || /(^|[\s_-])(active|selected|checked)\b/i.test(el.className?.baseVal ?? el.className ?? "");

  /** Conteúdo do campo como a pessoa vê: texto ou nomes das opções. */
  function valueOf(d) {
    switch (d.kind) {
      case "select":
        return [...d.el.selectedOptions].filter((o) => o.value !== "" && !EMPTY_CHOICE.test(norm(o.text))).map((o) => clean(o.text));
      case "radio":
      case "checkboxes":
        return d.options.filter((o) => o.el.checked ?? isOn(o.el)).map((o) => o.text);
      case "buttons":
        return d.options.filter((o) => isOn(o.el)).map((o) => o.text);
      case "checkbox":
        return (d.el.checked ?? isOn(d.el)) ? ["on"] : [];
      case "file":
        return files.get(d.el)?.name ? [files.get(d.el).name] : [...(d.el.files ?? [])].map((f) => f.name);
      case "combo":
        return comboValue(d.el);
      case "editable":
        return [clean(d.el.innerText)].filter(Boolean);
      default:
        return [d.el.value].filter((v) => v.trim());
    }
  }

  const nameOf = (el) => el.name || el.id || labelOf(el)?.htmlFor || closest(el, "[data-automation-id], [data-testid], [data-qa]")?.dataset.automationId || "";

  /** Descobre os campos da página e junta as opções de cada pergunta. */
  function collect() {
    const found = [];
    const used = new Set();
    const add = (d) => {
      d.els.forEach((e) => used.add(e));
      found.push(d);
    };
    const nodes = all(`${CONTROL}, [role="radio"], [role="checkbox"], [role="switch"], button[aria-haspopup="listbox"]`).filter((el) => !skipped(el) && !el.disabled && !el.closest("[inert]"));

    // Botões "Sim | Não" que marcam uma caixa escondida.
    const pressed = nodes.filter((el) => el.matches("button[aria-pressed]") && visible(el));
    for (const b of pressed) {
      if (used.has(b)) continue;
      const box = parentOf(b);
      const set = pressed.filter((x) => parentOf(x) === box);
      if (set.length < 2 || set.length > 8) continue;
      const hidden = [...box.querySelectorAll('input[type="checkbox"], input[type="radio"], input[type="hidden"]')];
      hidden.forEach((h) => used.add(h));
      add({ kind: "buttons", el: set[0], els: set, named: hidden[0] ?? set[0], options: set.map((el) => ({ el, text: textOf(el) })) });
    }

    const near = (el) => visible(el) || (rendered(el) && [labelOf(el), el.closest("label"), parentOf(el)].some((n) => n && visible(n)));
    const radios = nodes.filter((el) => (el.type === "radio" || el.getAttribute("role") === "radio") && near(el));
    for (const r of radios) {
      if (used.has(r)) continue;
      const box = closest(r, '[role="radiogroup"], fieldset, form') ?? document.body;
      const set = radios.filter((x) => (r.name ? x.name === r.name && x.form === r.form : !x.name && holds(box, x)));
      add({ kind: "radio", el: set[0], els: set, options: set.map((el) => ({ el, text: optionText(el) })) });
    }

    const checks = nodes.filter((el) => (el.type === "checkbox" || ["checkbox", "switch"].includes(el.getAttribute("role"))) && !used.has(el) && near(el));
    for (const c of checks) {
      if (used.has(c)) continue;
      const box = closest(c, 'fieldset, [role="group"], ul');
      const mates = checks.filter((x) => !used.has(x) && ((c.name && x.name === c.name && x.form === c.form) || (box && holds(box, x))));
      const inBox = box ? !hasOther(box, [...mates, ...checks]) : false;
      const set = inBox ? mates : mates.filter((x) => c.name && x.name === c.name);
      const members = set.length ? set : [c];
      const legend = members.length === 1 && box?.matches("fieldset, [role='group']") && inBox ? tidy(groupLabel(members)) : "";
      if (members.length > 1 || legend) add({ kind: "checkboxes", el: c, els: members, options: members.map((el) => ({ el, text: optionText(el) })) });
      else add({ kind: "checkbox", el: c, els: [c], options: [] });
    }

    for (const el of nodes) {
      if (used.has(el) || CAPTCHA_NAME.test(`${el.name ?? ""} ${el.id ?? ""} ${el.className?.baseVal ?? el.className ?? ""}`)) continue;
      const role = el.getAttribute("role");
      if (el.type === "file") {
        if (rendered(el) || (parentOf(el) && rendered(parentOf(el)))) add({ kind: "file", el, els: [el], options: [] });
      } else if (el.tagName === "SELECT") {
        if (visible(el)) add({ kind: "select", el, els: [el], options: [...el.options].filter((o) => !o.disabled && o.value !== "" && !EMPTY_CHOICE.test(norm(o.text))).map((o) => ({ el: o, text: clean(o.text) })) });
      } else if (role === "combobox" || el.matches('button[aria-haspopup="listbox"]')) {
        const inner = el.tagName !== "INPUT" && nodes.find((x) => x.tagName === "INPUT" && el.contains(x) && TEXT_TYPES.has(x.type));
        if (!inner && (visible(comboBox(el)) || visible(parentOf(el)))) add({ kind: "combo", el, els: [el], options: [] });
      } else if (el.tagName === "TEXTAREA") {
        if (visible(el)) add({ kind: "area", el, els: [el], options: [] });
      } else if (el.tagName === "INPUT") {
        if (TEXT_TYPES.has(el.type) && visible(el) && !(el.tabIndex < 0 && el.autocomplete === "off")) add({ kind: "text", el, els: [el], options: [] });
      } else if (el.isContentEditable && visible(el)) add({ kind: "editable", el, els: [el], options: [] });
    }
    return found;
  }

  function fieldType(d) {
    switch (d.kind) {
      case "file":
        return "FILE";
      case "checkbox":
        return "CHECKBOX";
      case "checkboxes":
        return d.options.length === 1 ? "CHECKBOX" : "MULTI_SELECT";
      case "select":
        return d.el.multiple ? "MULTI_SELECT" : "SELECT";
      case "radio":
      case "buttons":
        return "SELECT";
      case "combo":
        return d.options.length ? (d.multiple ? "MULTI_SELECT" : "SELECT") : "TEXT";
      case "area":
      case "editable":
        return "LONG_TEXT";
      default:
        if (d.el.type === "number") return "NUMBER";
        return d.el.type === "date" || d.el.type === "month" || DATE_FORMAT.test(clean(d.el.placeholder)) ? "DATE" : "TEXT";
    }
  }

  function labelFor(d) {
    if (d.kind === "radio" || d.kind === "checkboxes" || d.kind === "buttons") return groupLabel(d.els);
    if (d.kind === "checkbox") return optionText(d.el);
    if (d.kind === "file") {
      const box = closest(d.el, '[role="group"], fieldset');
      const around = box && box.querySelectorAll('input[type="file"]').length === 1 ? labelledBy(box) || clean(box.getAttribute("aria-label")) || textOf(box.querySelector("legend") ?? document.createElement("i")) : "";
      if (around) return around;
      const own = ownLabel(d.el);
      return own && !ACTION_LABEL.test(norm(own)) ? own : nearbyLabel(d.el, d.els) || own;
    }
    const own = ownLabel(d.el);
    if (own && !EMPTY_CHOICE.test(norm(own))) return own;
    return nearbyLabel(d.kind === "combo" ? comboBox(d.el) : d.el, d.els) || own || clean(d.el.placeholder);
  }

  // ───── Listas personalizadas ─────

  const emit = (el, type, Kind = Event, init = {}) => el.dispatchEvent(new Kind(type, { bubbles: true, composed: true, cancelable: true, ...init }));

  /** Foco de verdade só acontece com a janela ativa; sem ela, avisa a página do mesmo jeito. */
  function focusOn(el) {
    el.focus({ preventScroll: true });
    if (document.hasFocus()) return;
    emit(el, "focus", FocusEvent, { bubbles: false });
    emit(el, "focusin", FocusEvent);
  }
  function blurFrom(el) {
    const quiet = !document.hasFocus();
    el.blur();
    if (!quiet) return;
    emit(el, "blur", FocusEvent, { bubbles: false });
    emit(el, "focusout", FocusEvent);
  }

  /** A sequência de um clique comum: cada biblioteca de componentes escuta uma parte dela. */
  function press(el) {
    const r = el.getBoundingClientRect();
    const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, view: window };
    const pointer = { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true };
    emit(el, "pointerover", PointerEvent, pointer);
    emit(el, "mouseover", MouseEvent, at);
    emit(el, "pointermove", PointerEvent, pointer);
    emit(el, "mousemove", MouseEvent, at);
    emit(el, "pointerdown", PointerEvent, { ...pointer, buttons: 1 });
    emit(el, "mousedown", MouseEvent, { ...at, buttons: 1 });
    emit(el, "pointerup", PointerEvent, pointer);
    emit(el, "mouseup", MouseEvent, at);
    if (typeof el.click === "function") el.click();
    else emit(el, "click", MouseEvent, at);
  }
  const key = (el, name) => {
    emit(el, "keydown", KeyboardEvent, { key: name, code: name });
    emit(el, "keyup", KeyboardEvent, { key: name, code: name });
  };

  const SUGGESTIONS = '[role="option"], .pac-container .pac-item, [class*="dropdown-results" i] > *, [class*="suggestion" i] li, [class*="autocomplete" i] li';

  /** Opções à mostra da lista ligada ao campo (ou, se a página não ligar, das que apareceram). */
  function listed(d) {
    const el = d.el;
    const ids = `${el.getAttribute("aria-controls") ?? ""} ${el.getAttribute("aria-owns") ?? ""}`.split(/\s+/).filter(Boolean);
    const linked = ids.map((id) => byId(el, id)).find((n) => n && rendered(n));
    const items = linked ? [...linked.querySelectorAll('[role="option"]')] : [];
    const near = items.length ? items : [...(comboBox(el).parentElement?.querySelectorAll('[class*="__option"], [role="option"]') ?? [])];
    const list = near.length ? near : all(SUGGESTIONS).filter((n) => rendered(n) && !d.before?.has(n) && !closest(n, ".iti__dropdown-content"));
    return list
      .filter((n) => rendered(n) && n.getAttribute("aria-disabled") !== "true")
      .map((n) => ({ el: n, text: textOf(n) || clean(n.textContent) }))
      .filter((o) => o.text && !EMPTY_CHOICE.test(norm(o.text)));
  }

  const NO_OPTIONS = /^(no (options|results|matches)( found)?|nenhum(a)? (opcao|resultado)( encontrad[ao])?|loading|carregando|sin (opciones|resultados)|type to search|start typing)/;
  const realOptions = (d) => listed(d).filter((o) => !NO_OPTIONS.test(norm(o.text)));

  async function openCombo(d, ms = 700) {
    const { el } = d;
    d.before = new Set(all(SUGGESTIONS).filter(rendered));
    if (el.getAttribute("aria-expanded") !== "true") {
      press(comboBox(el));
      if (el.tagName === "INPUT") focusOn(el);
    }
    return until(() => (realOptions(d).length ? realOptions(d) : null), ms);
  }

  async function closeCombo(d) {
    const { el } = d;
    blurFrom(el);
    await wait(40);
    const open = listed(d);
    if (el.getAttribute("aria-expanded") !== "true" && !open.length) return;
    // Sair do campo não bastou: Esc na própria lista, para não fechar uma janela que contenha o formulário.
    key(open[0]?.el.closest('[role="listbox"]') ?? el, "Escape");
    await wait(40);
  }

  const COMBOS_MAX = 40;
  const OPTIONS_READ_MAX = 400;

  /** Abre a lista só para ler as opções e fecha de novo. */
  async function readCombo(d) {
    const options = await openCombo(d);
    d.multiple = /multi/i.test(comboBox(d.el).className) || Boolean(comboBox(d.el).querySelector('[class*="--is-multi"], [class*="value-container--is-multi"]')) || closest(d.el, '[aria-multiselectable="true"]') !== null;
    // Lista enorme (cidades, faculdades): digitar e escolher é mais confiável do que mandar tudo.
    if (options && options.length <= OPTIONS_READ_MAX) d.options = options.map((o) => ({ text: o.text }));
    d.read = true;
    await closeCombo(d);
  }

  // ───── Formulário da candidatura ─────

  const RESUME = /\b(resume|cv|curriculo|curriculum|lebenslauf)\b/;
  /** O que um formulário de candidatura costuma ter, e quanto isso conta. */
  const SIGNS = [
    [RESUME, 5],
    [/\b(e ?mail)\b/, 3],
    [/\b(first name|last name|full name|name|nome|nombre|vorname|sobrenome)\b/, 2],
    [/\b(phone|telefone|celular|telefono|mobile)\b/, 2],
    [/\b(cover letter|carta|linkedin|portfolio|salar\w+|pretensao)\b/, 2],
  ];

  const state = { form: null, following: false, fields: new Map(), plan: new Map(), written: new Map(), attached: new Map(), armed: false, sentAt: 0, url: "", lines: new Set(), watch: null };

  /** Com `strict`, só o que tem cara de formulário de candidatura; sem, também a etapa de uma que já começou. */
  function choose(found, strict) {
    const groups = new Map();
    for (const d of found) {
      const form = closest(d.el, "form") ?? document;
      groups.set(form, [...(groups.get(form) ?? []), d]);
    }
    const ranked = [...groups].map(([form, list]) => {
      const words = list.map((d) => norm(`${d.label} ${nameOf(d.named ?? d.el)}`)).join(" | ");
      return { form, list, score: SIGNS.reduce((sum, [re, points]) => sum + (re.test(words) ? points : 0), 0) + Math.min(list.length, 8) / 2 + (list.some((d) => d.kind === "file") ? 3 : 0) };
    });
    ranked.sort((a, b) => b.score - a.score);
    // O formulário que já se reconheceu continua sendo ele, mesmo numa etapa sem dados de contato.
    const same = !strict && state.fields.size ? ranked.find((g) => g.form === state.form) : null;
    if (same) return same;
    const [best] = ranked;
    if (best && best.score >= 4.5 && best.list.length >= 2) return best;
    // Etapa seguinte de uma candidatura já em andamento nesta aba: pode ter uma pergunta só.
    return !strict && (state.following || state.fields.size) ? (ranked.find((g) => advances(g.form)) ?? null) : null;
  }
  /** Arquivo escolhido em cada campo: alguns sites enviam na hora e limpam o campo em seguida. */
  const files = new Map();

  const idOf = (d, taken) => {
    const base = (nameOf(d.named ?? d.el) || norm(d.label) || d.kind).slice(0, 180);
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}~${n}`;
    taken.add(id);
    return id;
  };

  const AUTOFILL = /\bauto ?fill\w*\b|\bpreench\w+ automatic\w+/;

  /** Anexo que só serve para o site copiar os dados do currículo: o Farol já preenche os campos. */
  function forAutofill(d) {
    if (d.kind !== "file") return false;
    let box = parentOf(d.el);
    for (let i = 0; i < 5 && box && parentOf(box) && !hasOther(parentOf(box), d.els); i++) box = parentOf(box);
    return Boolean(closest(d.el, '[class*="autofill" i], [id*="autofill" i]')) || (box && AUTOFILL.test(norm(textOf(box))));
  }

  const isResume = (d) => d.kind === "file" && RESUME.test(norm(`${d.label} ${nameOf(d.el)}`));

  function survey(strict = false) {
    const found = collect();
    for (const d of found) {
      d.rawLabel = labelFor(d);
      d.label = tidy(d.rawLabel);
    }
    const best = choose(found.filter((d) => !TRAP_LABEL.test(norm(d.label))), strict);
    if (!best) return null;
    const extra = best.list.filter(forAutofill);
    if (best.list.some((d) => isResume(d) && !extra.includes(d))) best.list = best.list.filter((d) => !extra.includes(d));
    best.list.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const taken = new Set();
    for (const d of best.list) {
      d.id = idOf(d, taken);
      d.required = isRequired(d.els, d.rawLabel);
      d.section = sectionOf(d.el, d.label);
    }
    return best;
  }

  const asField = (d) => ({
    id: d.id,
    label: d.label,
    type: fieldType(d),
    options: d.options.map((o) => o.text.slice(0, 600)).filter(Boolean).slice(0, 600),
    required: d.required,
    name: nameOf(d.named ?? d.el).slice(0, 300) || null,
    autocomplete: (d.el.getAttribute("autocomplete") ?? "").slice(0, 150) || null,
    section: d.section,
  });

  function remember(best) {
    state.form = best.form;
    state.fields = new Map(best.list.map((d) => [d.id, d]));
  }

  // ───── O que a extensão não resolve ─────

  const CAPTCHA =
    'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"], iframe[src*="arkoselabs"], iframe[src*="funcaptcha"], .g-recaptcha, .h-captcha, .cf-turnstile, #cf-turnstile, .grecaptcha-badge, textarea[name="g-recaptcha-response"], textarea[name="h-captcha-response"], input[name="cf-turnstile-response"], script[src*="recaptcha"], script[src*="hcaptcha"], script[src*="challenges.cloudflare.com/turnstile"], script[src*="arkoselabs"]';
  const TEST_WORDS = /\b(teste|prova|quiz|assessment|avaliacao|questionario (de perfil|comportamental)|test de)\b/;

  function obstacles() {
    const titles = all("h1, h2, h3").filter(visible).map((h) => norm(textOf(h))).slice(0, 12);
    return {
      captcha: all(CAPTCHA).length > 0,
      login: all('input[type="password"]').some(visible),
      test: titles.some((t) => TEST_WORDS.test(t) && t.split(" ").length <= 8),
    };
  }

  const BUTTON = 'button, input[type="submit"], input[type="button"], [role="button"], a[class*="btn" i], a[class*="button" i]';
  const SUBMIT_TEXT = new RegExp(
    `^(${[
      "enviar( (a |minha |sua )?(candidatura|inscricao|formulario|curriculo|dados|agora))?",
      "(quero )?(me )?candidatar( se| me)?( agora| a vaga)?",
      "(finalizar|concluir|confirmar)( (a |minha |sua )?(candidatura|inscricao|envio))?",
      "(submit|send)( (my |your |the )?(application|form|resume|now))?",
      "apply( now| for (this )?(job|position|role))?",
      "complete (my |your )?application",
      "enviar (la |mi )?(solicitud|postulacion)",
      "postular(me)?|inscribirme|solicitar empleo",
      "(bewerbung |jetzt |formular )?(ab|ein|ver)?(senden|schicken|reichen)|jetzt bewerben|bewerben",
      "envoyer( (ma |la )?candidature)?|postuler|soumettre( ma candidature)?",
      "invia( (la |la tua )?candidatura)?|candidati( ora)?",
    ].join("|")})$`,
  );
  const NEXT_TEXT = /^(proxim[oa]( (etapa|passo|pagina))?|avancar|continuar|seguir|salvar e continuar|next( step| page)?|continue|save (and|&) continue|weiter|suivant|avanti|siguiente)$/;
  const buttonText = (b) => norm(b.tagName === "INPUT" ? b.value : textOf(b) || b.getAttribute("aria-label"));

  /** O bloco tem um botão de enviar ou de avançar? */
  const advances = (form) => all(BUTTON).some((b) => rendered(b) && (form === document || b.form === form || holds(form, b)) && (SUBMIT_TEXT.test(buttonText(b)) || NEXT_TEXT.test(buttonText(b))));

  function buttons(test) {
    const list = all(BUTTON).filter((b) => rendered(b) && test.test(buttonText(b)) && (!state.form || state.form === document || b.form === state.form || holds(state.form, b)));
    return list.length ? list : state.form && state.form !== document ? all(BUTTON).filter((b) => rendered(b) && test.test(buttonText(b))) : [];
  }

  function submitInfo() {
    const list = buttons(SUBMIT_TEXT);
    const next = buttons(NEXT_TEXT);
    const main = list.find((b) => b.type === "submit") ?? list[list.length - 1] ?? null;
    return { el: main, found: Boolean(main), many: list.length > 1 && !list.every((b) => buttonText(b) === buttonText(main)), disabled: Boolean(main?.disabled || main?.getAttribute("aria-disabled") === "true"), next: next.length > 0 };
  }

  const invalid = (d) => d.els.some((e) => e.getAttribute("aria-invalid") === "true");

  /** O site redesenhou o formulário ou passou para outra etapa: acompanha os elementos novos. */
  function refresh() {
    const lost = [...state.fields].filter(([, d]) => !d.el.isConnected && !(d.kind === "file" && state.attached.has(d.id)));
    if (!lost.length) return;
    const now = survey();
    if (!now) return;
    const fresh = new Map(now.list.map((d) => [d.id, d]));
    for (const [id, old] of lost) {
      const d = fresh.get(id);
      if (!d) continue;
      if (d.kind === "combo" && old.kind === "combo") Object.assign(d, { options: old.options, multiple: old.multiple, read: old.read });
      state.fields.set(id, d);
    }
    if (state.form !== document && !state.form?.isConnected) state.form = now.form;
  }

  /** Situação de agora: o que falta, o que a página exige e se dá para enviar. */
  function status() {
    refresh();
    const { found, many, disabled, next } = submitInfo();
    const live = [...state.fields.values()].filter((d) => d.el.isConnected);
    return {
      url: location.href,
      /** Campos que ainda estão na página: zero quando o formulário passou para outra etapa. */
      live: live.length,
      // Só os nomes dos campos: o conteúdo deles não sai da página.
      answered: [...state.fields.values()].filter((d) => valueOf(d).length > 0).map((d) => d.id),
      missing: live.filter((d) => d.required && !valueOf(d).length).map((d) => ({ id: d.id, label: d.label })),
      invalid: live.filter(invalid).map((d) => ({ id: d.id, label: d.label })),
      submit: { found, many, disabled, next },
      ...obstacles(),
    };
  }

  /** Vaga descrita na própria página, para registrar uma que o Farol não conhecia. */
  function job() {
    const flat = (v) => (Array.isArray(v) ? v.flatMap(flat) : v && typeof v === "object" ? [v, ...flat(v["@graph"] ?? [])] : []);
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const posting = flat(JSON.parse(s.textContent)).find((x) => [x["@type"]].flat().includes("JobPosting"));
        if (posting?.title) return { title: clean(posting.title).slice(0, 200), company: clean(posting.hiringOrganization?.name).slice(0, 160) || null };
      } catch {
        // JSON inválido na página: segue para o título.
      }
    }
    const h1 = [...document.querySelectorAll("h1")].find((h) => visible(h) && textOf(h));
    const site = document.querySelector('meta[property="og:site_name"]')?.content;
    return { title: clean(h1 ? textOf(h1) : document.title).slice(0, 200) || null, company: clean(site).slice(0, 160) || null };
  }

  /** Olhada rápida, sem abrir listas: há um formulário aqui? */
  function look() {
    const best = survey();
    return { url: location.href, found: Boolean(best), score: best?.score ?? 0, fields: best?.list.length ?? 0, job: window === window.top ? job() : null, apply: !best && buttons(SUBMIT_TEXT).length > 0, ...obstacles() };
  }

  /** Leitura completa do formulário, inclusive as opções das listas personalizadas. */
  async function scan() {
    const best = survey();
    if (!best) return null;
    const before = state.fields;
    remember(best);
    let combos = 0;
    for (const d of best.list) {
      if (d.kind !== "combo") continue;
      const known = before.get(d.id);
      if (known?.kind === "combo" && known.read) Object.assign(d, { options: known.options, multiple: known.multiple, read: true });
      else if (++combos <= COMBOS_MAX) await readCombo(d);
    }
    arm();
    return { url: location.href, score: best.score, fields: best.list.slice(0, 200).map(asField), ...status() };
  }

  // ───── Preenchimento ─────

  function find(id) {
    if (!state.fields.get(id)?.el.isConnected) refresh();
    const d = state.fields.get(id);
    return d?.el.isConnected ? d : null;
  }

  function setNative(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    emit(el, "input", InputEvent, { inputType: "insertText", data: value });
  }

  async function writeText(d, value) {
    const { el } = d;
    focusOn(el);
    setNative(el, value);
    emit(el, "change");
    blurFrom(el);
    await wait(15);
    return el.value;
  }

  const inFormat = (iso, format) => {
    const [y, m, day] = iso.split("-");
    return format.toLowerCase().replace("dd", day).replace("mm", m).replace(/yyyy|aaaa/, y);
  };

  /** Telefone: o campo pode querer o código do país ou recusá-lo; confere o que ficou e corrige. */
  async function writePhone(d, value, national) {
    const got = digits(await writeText(d, value));
    if (got === digits(value) || (national && got === national)) return true;
    if (!national) return got.length >= 6;
    return digits(await writeText(d, national)).endsWith(national.slice(-8));
  }

  /** O que a lista mostra é a opção pedida? Algumas abreviam a escolhida ("+55" para "Brazil +55"). */
  const shows = (d, value) => {
    const want = norm(value);
    const isOption = (v) => d.options.some((o) => norm(o.text) === v);
    return comboValue(d.el)
      .map(norm)
      .some((v) => v === want || (v.length > 1 && !isOption(v) && (want.startsWith(`${v} `) || want.endsWith(` ${v}`))));
  };

  async function pickListed(d, wanted) {
    const chosen = (value) => shows(d, value);
    for (const value of wanted) {
      if (chosen(value)) continue;
      const match = (list) => (list ?? []).find((o) => norm(o.text) === norm(value));
      let option = match(await openCombo(d, 1500));
      if (!option && d.el.tagName === "INPUT") {
        // Lista longa, que só mostra uma parte: filtra pelo texto da opção.
        setNative(d.el, value);
        option = await until(() => match(realOptions(d)), 1500);
      }
      if (!option) {
        if (d.el.tagName === "INPUT" && d.el.value === value) setNative(d.el, "");
        await closeCombo(d);
        return false;
      }
      option.el.scrollIntoView?.({ block: "nearest" });
      press(option.el);
      await until(() => chosen(value), 900);
    }
    await closeCombo(d);
    return wanted.every(chosen);
  }

  const within = (text, terms) => (terms ?? []).some((t) => norm(t) && ` ${text} `.includes(` ${norm(t)} `));
  /** Palavras que continuam o nome do lugar: "São Paulo de Olivença" não é "São Paulo". */
  const NAME_GOES_ON = /^(de|do|da|dos|das|del|della|di|d|e|y|am|an|sur|la|las|los)\b/;

  /** Palavras que só descrevem o estado ou a região ("State of São Paulo"). */
  const PLACE_WORDS = /\b(state|province|region|estado|provincia|regiao|federal|of|de|do|da|del|di)\b/g;
  function without(text, terms) {
    let rest = ` ${text} `;
    for (const term of (terms ?? []).map(norm).filter(Boolean).sort((a, b) => b.length - a.length)) while (rest.includes(` ${term} `)) rest = rest.replace(` ${term} `, " ");
    return rest.trim();
  }

  /** A sugestão que é a cidade da pessoa: mesmo nome e mesmo estado. Sem o estado, só se for a única. */
  function samePlace(options, { city, region, country }) {
    const name = norm(city);
    // "São Paulo, Brasil": quando a cidade tem o nome do estado, muitos sites mostram um só.
    const capital = (region ?? []).some((r) => norm(r) === name);
    const found = options.flatMap((o) => {
      const text = norm(o.text);
      const rest = text.slice(name.length).trim();
      if ((text !== name && !text.startsWith(`${name} `)) || NAME_GOES_ON.test(rest)) return [];
      // Sobrou outro nome: é um bairro ou uma cidade homônima ("São Paulo, Pariquera-Açu, São Paulo").
      if (without(without(rest, region), country).replace(PLACE_WORDS, "").trim()) return [];
      const here = !rest || within(rest, country);
      return [{ el: o.el, region: within(rest, region) || (capital && here), country: here }];
    });
    const sure = found.find((o) => o.region && o.country) ?? found.find((o) => o.region);
    if (sure) return { el: sure.el, sure: true };
    return found.length === 1 && found[0].country ? { el: found[0].el, note: "Confira a cidade escolhida: o site não mostrou o estado." } : null;
  }

  function sameOption(options, value) {
    const exact = options.find((o) => norm(o.text) === norm(value));
    if (exact) return { el: exact.el, sure: true };
    const near = options.filter((o) => within(norm(o.text), [value]));
    return near.length === 1 ? { el: near[0].el, note: "Confira a opção escolhida." } : null;
  }

  /** Campo que sugere enquanto se digita: digita, espera as sugestões e escolhe a certa. */
  async function pickTyped(d, value, hints) {
    const { el } = d;
    const place = hints?.city ? hints : null;
    d.before = new Set(all(SUGGESTIONS).filter(rendered));
    if (el.tagName !== "INPUT") press(comboBox(el));
    const input = el.tagName === "INPUT" ? el : document.activeElement;
    if (input?.tagName !== "INPUT") return { ok: false };
    const seek = () => (place ? samePlace(realOptions(d), place) : sameOption(realOptions(d), value));
    let suggested = false;
    for (const query of new Set(place ? [place.city, value] : [value])) {
      focusOn(input);
      setNative(input, query);
      key(input, query.slice(-1));
      if (!(await until(() => realOptions(d).length > 0, 2500, 100))) continue;
      suggested = true;
      const found = (await until(() => (seek()?.sure ? seek() : null), 1500, 120)) ?? seek();
      if (!found) continue;
      press(found.el);
      await until(() => !found.el.isConnected || !rendered(found.el), 800);
      blurFrom(input);
      await wait(60);
      const now = d.kind === "combo" ? comboValue(d.el) : [input.value];
      if (now.some((v) => norm(v).includes(norm(place?.city ?? value)))) return { ok: true, note: found.note ?? null };
    }
    if (d.kind === "combo") {
      setNative(input, "");
      await closeCombo(d);
      return { ok: false };
    }
    // Campo de texto comum, ou um que não sugeriu a cidade: fica o texto completo.
    setNative(input, value);
    emit(input, "change");
    blurFrom(input);
    await wait(60);
    const guided = suggested || el.hasAttribute("aria-autocomplete") || /autocomplete|typeahead|location-input/i.test(`${el.className} ${el.id}`);
    return { ok: clean(input.value) === value, note: guided ? "Confira a cidade: nenhuma sugestão do site era a sua." : null };
  }

  async function attach(d, file) {
    const accept = clean(d.el.accept).toLowerCase();
    if (accept && !/pdf|\*\/\*|application\/\*/.test(accept)) return { ok: false, note: "Este campo não aceita PDF: anexe outro formato pela página." };
    const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
    const item = new File([bytes], file.name, { type: file.mimeType });
    const transfer = new DataTransfer();
    transfer.items.add(item);
    files.set(d.el, { name: file.name, sha256: file.sha256, data: null, ours: true, item });
    state.attached.set(d.id, file.sha256);
    d.el.files = transfer.files;
    emit(d.el, "input");
    emit(d.el, "change");
    await wait(60);
    return { ok: true };
  }

  async function toggle(d, wanted) {
    const want = wanted.map(norm);
    for (const o of d.options) {
      const on = o.el.checked ?? isOn(o.el);
      const should = want.includes(norm(o.text));
      if (on === should || (!should && d.kind === "radio")) continue;
      if (o.el.tagName === "INPUT") o.el.click();
      else press(o.el);
      await wait(20);
    }
    return Boolean(await until(() => want.every((w) => valueOf(d).some((v) => norm(v) === w)), 600));
  }

  async function write(d, item) {
    const values = item.values ?? [];
    const [value = ""] = values;
    if (item.file) return attach(d, item.file);
    if (!value) return { ok: false };
    switch (d.kind) {
      case "radio":
      case "checkboxes":
      case "buttons":
        return { ok: await toggle(d, values) };
      case "select": {
        const chosen = values.map((v) => [...d.el.options].find((o) => norm(o.text) === norm(v))).filter(Boolean);
        if (chosen.length !== values.length) return { ok: false };
        focusOn(d.el);
        if (d.el.multiple) for (const o of d.el.options) o.selected = chosen.includes(o);
        else d.el.value = chosen[0].value;
        emit(d.el, "input");
        emit(d.el, "change");
        blurFrom(d.el);
        return { ok: true };
      }
      case "combo":
        return d.options.length ? { ok: await pickListed(d, values) } : pickTyped(d, value, item.hints);
      case "editable":
        focusOn(d.el);
        document.execCommand("selectAll");
        document.execCommand("insertText", false, values.join("\n"));
        blurFrom(d.el);
        return { ok: clean(d.el.innerText).length > 0 };
      case "area":
      case "text": {
        const text = values.join("\n");
        if (item.kind === "phone") return { ok: await writePhone(d, text, item.hints?.national ?? null) };
        if (item.hints?.city && d.kind === "text") return pickTyped(d, text, item.hints);
        const format = clean(d.el.placeholder);
        const shaped = d.el.type === "month" ? text.slice(0, 7) : d.el.type !== "date" && DATE_FORMAT.test(format) && /^\d{4}-\d{2}-\d{2}$/.test(text) ? inFormat(text, format) : text;
        const max = d.el.maxLength > 0 ? d.el.maxLength : Infinity;
        const got = await writeText(d, shaped.slice(0, max));
        if (shaped.length > max) return { ok: Boolean(got), note: `O campo aceita só ${max} caracteres: confira o final do texto.` };
        return { ok: norm(got) === norm(shaped) || (item.type === "NUMBER" && Number(got) === Number(shaped)) || digits(got) === (digits(shaped) || null) };
      }
      default:
        return { ok: false };
    }
  }

  const sameText = (a, b) => norm(a.join(" ")) === norm(b.join(" "));

  const WORKING = /\b(analy[sz]ing|parsing|uploading|processing|loading|analisando|processando|enviando arquivo|carregando|analizando|cargando)\b/;

  /** Alguns sites leem o currículo anexado e preenchem campos sozinhos: espera eles terminarem. */
  async function settle() {
    const now = () => [...state.fields.values()].map((d) => valueOf(d).join("|")).join("\n");
    const busy = () => [...state.fields.values()].some((d) => d.kind === "file" && d.box?.isConnected && WORKING.test(norm(d.box.innerText)));
    const end = Date.now() + 12_000;
    let last = now();
    for (let quiet = 0; quiet < 3 && Date.now() < end; ) {
      await wait(300);
      const next = now();
      quiet = next === last && !busy() ? quiet + 1 : 0;
      last = next;
    }
  }

  async function fillOne(item, wasEmpty) {
    const d = find(item.id);
    // O site recebeu o arquivo e trocou o campo pelo nome dele: já está anexado.
    if (item.file && state.attached.get(item.id) === item.file.sha256 && !(d && !valueOf(d).length)) return { state: "filled" };
    if (!d) return { state: "missing" };
    const before = valueOf(d);
    if (!item.file && !(item.values ?? []).length) {
      mark(d, before.length ? null : item.mark);
      return { state: before.length ? "kept" : "empty" };
    }
    const same = Boolean(item.values?.length) && sameText(before, item.values);
    const mine = wasEmpty || state.written.get(item.id) === norm(before.join(" "));
    if (before.length && !mine && !same) {
      mark(d, null);
      return { state: "kept" };
    }
    let done = { ok: true };
    if (!same) {
      try {
        done = await write(d, item);
      } catch {
        done = { ok: false };
      }
    }
    if (done.ok) state.written.set(item.id, norm(valueOf(d).join(" ")));
    mark(d, done.ok ? (done.note ? "review" : item.mark) : "person");
    return { state: done.ok ? "filled" : "failed", note: done.note ?? null };
  }

  /**
   * Escreve cada resposta. O que a pessoa já tinha digitado fica como está. Os arquivos vão primeiro: o
   * que o site preencher a partir deles é corrigido em seguida.
   */
  async function fill(items) {
    const empty = new Set();
    for (const item of items) {
      state.plan.set(item.id, { status: item.status, kind: item.kind });
      const d = find(item.id);
      if (d && !valueOf(d).length) empty.add(item.id);
    }
    const results = new Map();
    const files = items.filter((i) => i.file);
    const fresh = files.some((i) => state.attached.get(i.id) !== i.file.sha256);
    for (const item of files) results.set(item.id, await fillOne(item, empty.has(item.id)));
    if (fresh && files.some((i) => results.get(i.id).state === "filled")) await settle();
    const rest = items.filter((i) => !i.file);
    for (const item of rest) results.set(item.id, await fillOne(item, empty.has(item.id)));
    // O que o próprio site mudou enquanto o resto era preenchido volta ao que devia ser.
    await wait(250);
    for (const item of rest) {
      const d = state.fields.get(item.id);
      if (results.get(item.id).state !== "filled" || !d?.el.isConnected || state.written.get(item.id) === norm(valueOf(d).join(" "))) continue;
      results.set(item.id, await fillOne(item, true));
    }
    return { results: [...results].map(([id, r]) => ({ id, ...r })), ...status() };
  }

  /** Parte da página que mostra o campo: a caixa dele ou, num grupo espalhado, cada opção. */
  function boxesOf(d) {
    if (d.kind === "combo") return [comboBox(d.el)];
    if (d.kind === "text" || d.kind === "area" || d.kind === "select" || d.kind === "editable") return [d.el];
    let box = d.els.length > 1 ? commonBox(d.els) : (parentOf(d.el) ?? d.el);
    while (!visible(box) && parentOf(box) && !hasOther(parentOf(box), d.els)) box = parentOf(box);
    return hasOther(box, d.els) ? d.els.map((e) => labelOf(e) ?? e.closest("label") ?? e) : [box];
  }

  function mark(d, kind) {
    d.boxes ??= boxesOf(d);
    for (const box of d.boxes) {
      if (kind) box.setAttribute("data-farol-mark", kind);
      else box.removeAttribute("data-farol-mark");
    }
    d.box = d.boxes[0];
  }

  function show(id) {
    const d = find(id);
    if (!d) return false;
    const box = d.box ?? (d.kind === "combo" ? comboBox(d.el) : d.el);
    (rendered(box) ? box : parentOf(box)).scrollIntoView({ block: "center", behavior: "smooth" });
    if (d.kind === "text" || d.kind === "area") d.el.focus({ preventScroll: true });
    return true;
  }

  function clearMarks() {
    for (const el of all("[data-farol-mark]")) el.removeAttribute("data-farol-mark");
    return true;
  }

  // ───── Envio ─────

  const OURS_MAX = 2_300_000;

  /** Guarda o arquivo que a pessoa escolheu na página, para o registro do que foi enviado. */
  async function onFile(input, byPerson) {
    const item = input.files?.[0];
    const known = files.get(input);
    // Campo esvaziado: pela pessoa, o arquivo saiu; pelo site, é só a limpeza depois de receber o arquivo.
    if (!item) return void (byPerson && files.delete(input));
    if (known?.item === item || (known?.ours && known.item?.name === item.name && known.item?.size === item.size)) return;
    const entry = { name: item.name.slice(0, 200), sha256: null, data: null, ours: false, item };
    files.set(input, entry);
    if (!globalThis.crypto?.subtle || item.size > 12_000_000) return;
    const bytes = new Uint8Array(await item.arrayBuffer());
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    entry.sha256 = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (bytes.length > OURS_MAX) return;
    let text = "";
    for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768));
    entry.data = btoa(text);
  }

  /** Respostas como estão agora. Sensíveis, aceites e documentos não entram. */
  function snapshot() {
    const answers = [];
    let resume;
    let letter = "none";
    for (const d of state.fields.values()) {
      const plan = state.plan.get(d.id) ?? (isResume(d) ? { kind: "resume" } : null);
      // Sem passar pelo Farol, não dá para saber se a pergunta é sensível: a resposta não sai da página.
      if (!plan) continue;
      if (d.kind === "file") {
        const attached = files.get(d.el);
        if (plan.kind === "resume") resume = attached?.sha256 ? { name: attached.name, sha256: attached.sha256, data: attached.ours ? null : attached.data } : attached || !d.el.isConnected ? undefined : null;
        if (plan.kind === "coverLetter" && attached) letter = "file";
        continue;
      }
      if (plan.status === "SENSITIVE" || plan.status === "PAGE" || d.kind === "checkbox") continue;
      const values = valueOf(d);
      if (!values.length) continue;
      if (plan.kind === "coverLetter") letter = "text";
      else answers.push({ field: asField(d), values: values.map((v) => v.slice(0, 8000)) });
    }
    return { url: location.href, answers, letter, ...(resume === undefined ? {} : { resume }) };
  }

  const tell = (message) => {
    try {
      chrome.runtime.sendMessage(message)?.catch?.(() => {});
    } catch {
      // A extensão foi atualizada com a página aberta: nada a avisar.
    }
  };

  const CONFIRMED = new RegExp(
    [
      "(candidatura|inscricao|curriculo|aplicacao|formulario) (foi |ja foi )?(enviad|recebid|registrad|realizad|concluid|cadastrad)[ao]",
      "recebemos (a |o )?(sua|seu|tua|teu) (candidatura|inscricao|aplicacao|curriculo|cadastro)",
      "obrigad[oa] (por|pela|pelo) (se candidatar|candidatar|sua candidatura|sua inscricao|seu interesse|enviar)",
      "application (has been |was |is )?(successfully )?(submitted|received|sent|complete)",
      "thank(s| you) (so much |very much )?for (applying|your application|submitting|your interest)",
      "(we ve|we have|we) (successfully )?received your (application|resume|submission)",
      "successfully (submitted|applied)",
      "(solicitud|postulacion) (ha sido |fue )?(enviada|recibida|registrada)",
      "gracias por (postular|tu (solicitud|postulacion|interes)|su (solicitud|postulacion|interes)|aplicar|inscribir)",
      "candidature (a bien ete |a ete |est )?(envoyee|recue|transmise|enregistree)",
      "merci (pour (votre|ta) candidature|d avoir postule)",
      "bewerbung (wurde |ist )?(erfolgreich )?(gesendet|versendet|ubermittelt|eingegangen|abgeschickt|erhalten)",
      "dank fur (ihre|deine) bewerbung",
      "candidatura (e stata )?(inviata|ricevuta)",
      "grazie per (la tua candidatura|esserti candidat|aver inviato)",
    ].join("|"),
  );
  const DENIED = /\b(not|nao|unable|failed|falhou|erro|error|could|couldn|no se|nicht|echec)\b/;
  const THANKS_URL = /\/(confirmation|confirmacao|thanks|thank[-_]?you|obrigad[oa]|sucesso|success|submitted|gracias|merci|danke|grazie)\b/i;

  /** Texto à vista, linha por linha, inclusive dentro de componentes. */
  const lines = () =>
    roots()
      .flatMap((root) => (root === document ? [document.body] : [...root.children]))
      .flatMap((el) => (el?.innerText ?? "").split("\n"))
      .map(norm)
      .filter((l) => l && l.length <= 400);
  const formGone = () => ![...state.fields.values()].some((d) => d.kind !== "file" && d.el.isConnected && rendered(d.el));

  /** Isto também se lê no meio do caminho ("currículo recebido, agora responda…"). */
  const HALFWAY = /\b(curriculo|formulario|cadastro|interesse|resume|submission|interest|interes)\b/;

  /**
   * A página diz que a candidatura foi recebida? Só vale texto que não estava lá antes do clique. Na página
   * que abriu depois dele (`fresh`), um formulário de candidatura quer dizer que ela ainda não acabou; outros,
   * como o de receber novidades, só atrapalham quando a frase pode ser de uma etapa.
   */
  function confirmed(fresh) {
    if (THANKS_URL.test(location.pathname) && location.href !== state.url && (fresh ? !survey(true) : formGone())) return true;
    const said = lines().filter((l) => CONFIRMED.test(l) && !DENIED.test(l) && !state.lines.has(l));
    return said.length > 0 && (!fresh || !survey(said.some((l) => !HALFWAY.test(l))));
  }

  const CONFIRM_FOR = 10 * 60_000;

  /**
   * Espera a página confirmar o envio: logo depois do clique, de perto; depois, com mais folga. Um clique novo
   * recomeça a espera; uma página que só avisou que carregou não interrompe a que já existe.
   */
  async function watchConfirmation(fresh = false) {
    if (fresh && state.watch) return false;
    const watch = (state.watch = {});
    const test = () => state.watch !== watch || confirmed(fresh);
    const seen = (await until(test, 25_000, 400)) || (!fresh && (await until(test, CONFIRM_FOR, 2_500)));
    if (state.watch !== watch) return false;
    state.watch = null;
    if (!seen) return false;
    state.sentAt = 0;
    tell({ type: "page:confirmed", url: location.href });
    return true;
  }

  /** O clique não enviou nada: o próprio formulário apontou campos a corrigir. */
  async function watchRefusal(at) {
    for (const ms of [900, 2500, 4000]) {
      await wait(ms);
      if (state.sentAt !== at || formGone()) return;
      const broken = [...state.fields.values()].filter((d) => d.el.isConnected && (invalid(d) || d.els.some((e) => e.matches(":invalid"))));
      if (!broken.length) continue;
      state.sentAt = 0;
      tell({ type: "page:refused", fields: broken.slice(0, 8).map((d) => d.label.slice(0, 120)) });
      return;
    }
  }

  function onSubmit() {
    if (Date.now() - state.sentAt < 800) return;
    state.sentAt = Date.now();
    state.url = location.href;
    state.lines = new Set(lines());
    tell({ type: "page:submit", snapshot: snapshot() });
    void watchConfirmation();
    void watchRefusal(state.sentAt);
  }

  /** Passa a perceber o clique em Enviar. Avançar de etapa guarda as respostas daquela tela. */
  function arm() {
    if (state.armed) return true;
    state.armed = true;
    document.addEventListener(
      "click",
      (event) => {
        const b = event.composedPath().find((n) => n instanceof Element && n.matches(BUTTON));
        if (!b || b.disabled || !state.fields.size) return;
        const text = buttonText(b);
        if (!SUBMIT_TEXT.test(text) && !NEXT_TEXT.test(text)) return;
        refresh();
        const inForm = state.form === document || b.form === state.form || holds(state.form, b);
        if (inForm && SUBMIT_TEXT.test(text)) onSubmit();
        else if (inForm) tell({ type: "page:step", snapshot: snapshot() });
      },
      true,
    );
    document.addEventListener("submit", (event) => state.fields.size && event.composedPath()[0] === state.form && onSubmit(), true);
    document.addEventListener("change", (event) => event.composedPath()[0]?.type === "file" && void onFile(event.composedPath()[0], event.isTrusted), true);
    return true;
  }

  /** Liga o acompanhamento numa página já associada a uma candidatura, sem abrir listas nem preencher. */
  async function follow() {
    state.following = true;
    arm();
    if (state.fields.size) return true;
    const best = await until(survey, 12_000, 700);
    if (best && !state.fields.size) remember(best);
    return state.fields.size > 0;
  }

  /** Clique em Enviar pela pessoa: só com tudo preenchido e nada que dependa dela. */
  function submit() {
    const now = status();
    const { el } = submitInfo();
    const reason = now.captcha ? "captcha" : now.login ? "login" : now.test ? "test" : now.missing.length ? "missing" : !el ? "button" : now.submit.many || now.submit.next ? "unclear" : now.submit.disabled ? "disabled" : null;
    if (reason) return { clicked: false, reason };
    press(el);
    return { clicked: true, reason: null };
  }

  globalThis.__farol = { look, scan, fill, status, show, clearMarks, snapshot, follow, submit, watchConfirmation, formGone };
  return true;
})();
