/**
 * Roda só na página do Farol em que a extensão é conectada. A página entrega o código de conexão e a
 * extensão responde se deu certo. Nenhum outro site consegue falar com a extensão.
 */
(() => {
  const answer = (message) => window.postMessage({ source: "farol-extension", version: chrome.runtime.getManifest().version, ...message }, location.origin);

  const ask = async (message) => {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch {
      return { ok: false, error: "A extensão foi atualizada. Recarregue esta página." };
    }
  };

  window.addEventListener("message", async (event) => {
    if (event.source !== window || event.origin !== location.origin || event.data?.source !== "farol") return;
    if (event.data.type === "ping") {
      const status = await ask({ type: "farol:status" });
      answer({ type: "status", connected: Boolean(status?.connected), profile: status?.profile?.label ?? null });
    } else if (event.data.type === "connect" && typeof event.data.token === "string") {
      const result = await ask({ type: "farol:connect", token: event.data.token });
      answer({ type: "connected", ok: Boolean(result?.ok), error: result?.ok ? null : (result?.error ?? "A extensão não respondeu."), profile: result?.profile?.label ?? null });
    }
  });

  void ask({ type: "farol:status" }).then((status) => answer({ type: "status", connected: Boolean(status?.connected), profile: status?.profile?.label ?? null }));
})();
