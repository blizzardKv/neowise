import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createApp } from "../app.mjs";
import { classify as mock } from "../mock-ai.mjs";

const MANUAL_REVIEW = { status: "manual_review", topic: null, draft: null };

async function post(t, body, classify = mock) {
  const server = createApp(classify).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, "listening");
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return { code: response.status, body: await response.json() };
}

const postText = (t, text, classify) => post(t, JSON.stringify({ text }), classify);

const invalidBodies = {
  "пустое тело": "",
  "битый JSON": "{",
  "JSON null": "null",
  "нет поля text": "{}",
  "пустая строка": '{"text":""}',
  "только пробелы": '{"text":" \\n "}',
  "число": '{"text":42}',
};
for (const [name, body] of Object.entries(invalidBodies)) {
  test(`400 на неверный ввод: ${name}`, async (t) => {
    assert.deepEqual(await post(t, body), { code: 400, body: { status: "invalid_input" } });
  });
}

const validTexts = { delivery: "Где моя доставка?", pricing: "Какая цена?", other: "Здравствуйте" };
for (const [topic, text] of Object.entries(validTexts)) {
  test(`готовый черновик по теме ${topic}`, async (t) => {
    assert.deepEqual(await postText(t, text), {
      code: 200,
      body: { status: "ready", topic, draft: "Спасибо за обращение. Уточним детали заявки." },
    });
  });
}

for (const label of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`ручной разбор при сбое имитатора ${label}`, async (t) => {
    assert.deepEqual(await postText(t, `Где доставка? ${label}`), { code: 200, body: MANUAL_REVIEW });
  });
}

for (const answer of ["null", "[]", '{"topic":"other"}', '{"topic":"other","draft":7}']) {
  test(`ручной разбор при ответе модели ${answer}`, async (t) => {
    const reply = await postText(t, "Вопрос", async () => answer);
    assert.deepEqual(reply, { code: 200, body: MANUAL_REVIEW });
  });
}

test("лишние поля модели не попадают в ответ", async (t) => {
  const answer = { status: "hacked", topic: "other", draft: "Ответ", extra: 1 };
  const reply = await postText(t, "Вопрос", async () => JSON.stringify(answer));
  assert.deepEqual(reply.body, { status: "ready", topic: "other", draft: "Ответ" });
});

test("ждём около 300 мс, даже если модель игнорирует signal", { timeout: 5000 }, async (t) => {
  const started = performance.now();
  const reply = await postText(t, "Вопрос", () => new Promise(() => {}));
  const elapsed = performance.now() - started;
  assert.deepEqual(reply, { code: 200, body: MANUAL_REVIEW });
  assert.ok(elapsed >= 280 && elapsed < 1000, `прошло ${elapsed} мс`);
});
