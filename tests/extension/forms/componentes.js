/**
 * Imita, no essencial, o que os sites de vagas fazem e que complica o preenchimento: listas que só
 * mostram as opções quando abertas, sugestões de cidade que chegam depois, anexo lido na hora e validação.
 */
(() => {
  const make = (tag, attrs = {}, ...children) => {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) if (value !== null && value !== false) el.setAttribute(name, value === true ? "" : value);
    el.append(...children);
    return el;
  };
  const CIDADES = globalThis.CIDADES ?? ["São Paulo de Olivença, Amazonas, Brazil", "São Paulo, São Paulo, Brazil", "São Paulo, Texas, United States", "Belo Horizonte, Minas Gerais, Brazil"];
  let count = 0;

  /**
   * Lista personalizada. `<div data-lista="Sim|Não" data-id="q1" data-rotulo="Pergunta" data-obrigatoria>`
   * Com `data-cidades`, as opções só aparecem ao digitar, com atraso, como numa busca de endereços.
   */
  function lista(host) {
    const { id, rotulo } = host.dataset;
    const cidades = "cidades" in host.dataset;
    const varias = "varias" in host.dataset;
    const required = "obrigatoria" in host.dataset;
    const options = cidades ? [] : host.dataset.lista.split("|");
    const n = ++count;
    const chosen = [];
    const label = make("label", { class: "label", id: `rotulo-${n}`, for: id }, rotulo, required ? make("span", { "aria-hidden": true }, "*") : "");
    const input = make("input", { class: "select__input", role: "combobox", type: "text", id, "aria-autocomplete": "list", "aria-expanded": "false", "aria-required": required || null, autocomplete: "off", "aria-labelledby": `rotulo-${n}` });
    const values = make("div", { class: `select__value-container${varias ? " select__value-container--is-multi" : ""}` });
    const control = make("div", { class: "select__control" }, values);
    const shell = make("div", { class: "select-shell" }, control);
    let menu = null;
    let shown = options;

    const draw = () => {
      values.replaceChildren(
        ...(chosen.length ? chosen.map((c) => (varias ? make("div", { class: "select__multi-value" }, make("div", { class: "select__multi-value__label" }, c)) : make("div", { class: "select__single-value" }, c))) : [make("div", { class: "select__placeholder" }, "Select...")]),
        input,
      );
    };
    const close = () => {
      menu?.remove();
      menu = null;
      input.setAttribute("aria-expanded", "false");
    };
    const open = () => {
      close();
      const box = make("div", { class: "select__menu-list", role: "listbox", id: `lista-${n}` });
      shown.forEach((text, i) => {
        const option = make("div", { class: "select__option", role: "option", id: `opcao-${n}-${i}` }, text);
        option.addEventListener("click", () => {
          if (varias) chosen.push(text);
          else chosen.splice(0, 1, text);
          input.value = "";
          shown = cidades ? [] : options;
          draw();
          close();
          host.dispatchEvent(new Event("escolhida", { bubbles: true }));
        });
        box.append(option);
      });
      if (!shown.length) box.append(make("div", { class: "select__menu-notice" }, cidades ? "Start typing..." : "No options"));
      menu = make("div", { class: "select__menu" }, box);
      shell.append(menu);
      input.setAttribute("aria-expanded", "true");
      input.setAttribute("aria-controls", `lista-${n}`);
    };
    control.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      if (menu && e.target !== input) return close();
      input.focus();
      if (!menu) open();
    });
    input.addEventListener("blur", () => {
      input.value = "";
      shown = cidades ? [] : options;
      close();
    });
    input.addEventListener("keydown", (e) => e.key === "Escape" && close());
    let timer = 0;
    input.addEventListener("input", () => {
      const query = input.value.toLowerCase();
      if (!cidades) {
        shown = options.filter((o) => o.toLowerCase().includes(query));
        return open();
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        shown = query ? CIDADES.filter((c) => c.toLowerCase().startsWith(query)) : [];
        open();
      }, 250);
    });
    host.escolha = () => chosen;
    draw();
    host.append(label, shell);
  }

  /** Campo de cidade que sugere numa lista abaixo dele, sem marcação de acessibilidade. */
  function sugestoes(input) {
    const results = make("div", { class: "dropdown-results", hidden: true });
    input.after(results);
    let timer = 0;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const found = input.value ? CIDADES.filter((c) => c.toLowerCase().startsWith(input.value.toLowerCase())) : [];
        results.replaceChildren(
          ...found.map((text) => {
            const item = make("div", {}, text);
            item.addEventListener("mousedown", (e) => {
              e.preventDefault();
              input.value = text;
              results.hidden = true;
            });
            return item;
          }),
        );
        results.hidden = !found.length;
      }, 250);
    });
  }

  /** Máscara de celular brasileiro: descarta o que não couber em (00) 00000-0000. */
  function mascara(input) {
    input.addEventListener("input", () => {
      const d = input.value.replace(/\D/g, "").slice(0, 11);
      input.value = d.length > 6 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d;
    });
  }

  document.querySelectorAll("[data-lista], [data-cidades]").forEach(lista);
  document.querySelectorAll("[data-sugestoes]").forEach(sugestoes);
  document.querySelectorAll("[data-mascara]").forEach(mascara);
  document.querySelectorAll("[data-sim-nao]").forEach((group) => {
    const box = group.querySelector('input[type="checkbox"]');
    for (const b of group.querySelectorAll("button"))
      b.addEventListener("click", () => {
        for (const x of group.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
        box.checked = b.textContent.trim() === "Yes";
      });
  });
})();
