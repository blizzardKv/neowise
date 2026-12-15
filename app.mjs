import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const MODEL_TIMEOUT_MS = 300;
const TOPICS = ["delivery", "pricing", "other"];

const html = await readFile(new URL("./index.html", import.meta.url));

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

const isFilledString = (value) => typeof value === "string" && value.trim() !== "";

// Возвращает текст заявки или null, если ввод не подходит.
async function readText(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  try {
    const text = JSON.parse(Buffer.concat(chunks).toString("utf8"))?.text;
    return isFilledString(text) ? text : null;
  } catch {
    return null;
  }
}

// Возвращает проверенный ответ модели или бросает ошибку.
async function askModel(classify, text) {
  const signal = AbortSignal.timeout(MODEL_TIMEOUT_MS);
  // Гонка нужна на случай, если модель не реагирует на signal.
  const timeout = new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  const answer = JSON.parse(await Promise.race([classify(text, { signal }), timeout]));

  if (!TOPICS.includes(answer?.topic) || !isFilledString(answer.draft)) {
    throw new TypeError("Unexpected model answer");
  }
  return { topic: answer.topic, draft: answer.draft };
}

async function handleTriage(classify, request, response) {
  const text = await readText(request);
  if (text === null) return json(response, 400, { status: "invalid_input" });

  try {
    const { topic, draft } = await askModel(classify, text);
    return json(response, 200, { status: "ready", topic, draft });
  } catch (error) {
    // Только тип ошибки: в её тексте могут оказаться данные клиента.
    console.warn(`manual_review: ${error?.name}`);
    return json(response, 200, { status: "manual_review", topic: null, draft: null });
  }
}

export function createApp(classify) {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }
    try {
      await handleTriage(classify, request, response);
    } catch {
      json(response, 500, { status: "server_error" });
    }
  });
}
