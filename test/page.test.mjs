import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// Выполняем настоящий скрипт страницы с минимальной заменой DOM, без зависимостей.
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];

function openPage() {
  const elements = {};
  const find = (selector) => (elements[selector] ??= { textContent: "", value: "" });
  let onSubmit;
  let reply;
  find("form").addEventListener = (_, handler) => (onSubmit = handler);
  new Function("document", "fetch", script)({ querySelector: find }, () => reply);
  return {
    find,
    submit(nextReply) {
      reply = nextReply;
      return onSubmit({ preventDefault() {} });
    },
  };
}

const replyWith = async (body) => ({ json: async () => body });
const ready = () => replyWith({ status: "ready", topic: "delivery", draft: "Старый черновик" });

const failures = {
  "manual_review": () => replyWith({ status: "manual_review", topic: null, draft: null }),
  "ошибке сервера": () => replyWith({ status: "server_error" }),
  "обрыве сети": () => Promise.reject(new TypeError("fetch failed")),
};
for (const [name, failure] of Object.entries(failures)) {
  test(`страница очищает прежний черновик при ${name}`, async () => {
    const { find, submit } = openPage();
    await submit(ready());
    assert.equal(find("#topic").textContent, "Доставка");
    assert.equal(find("#draft").textContent, "Старый черновик");
    assert.equal(find("#answer").hidden, false);

    const pending = submit(failure());
    assert.equal(find("#draft").textContent, "", "черновик убран ещё до ответа");
    await pending;
    assert.equal(find("#topic").textContent, "");
    assert.equal(find("#draft").textContent, "");
    assert.equal(find("#answer").hidden, true);
    assert.match(find("#notice").textContent, /вручную/);
    assert.equal(find("button").disabled, false);
  });
}

test("страница просит ввести текст при invalid_input", async () => {
  const { find, submit } = openPage();
  await submit(replyWith({ status: "invalid_input" }));
  assert.equal(find("#notice").textContent, "Введите текст заявки.");
  assert.equal(find("#answer").hidden, true);
});
