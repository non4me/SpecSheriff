// A scripted stand-in for the model that the agents talk to. One server serves Anthropic's Messages API, OpenAI's Responses
// API, OpenAI's Chat Completions API and Google's Gemini API, following a scenario. The agents, the plugins and the plugins' hooks run as they would
// for a user, and every decision that a model would make is written in the test.
import { createServer } from "node:http";

/**
 * A scenario is `{ agent, reviewer }`:
 * - `agent` lists the agent's steps, each `{ tool, input }` or `{ text }`. The reply to a request is the step whose index,
 *   counted from zero, equals the number of tool results in the request. Each session therefore starts at the first step.
 *   Codex CLI offers some tools, such as `apply_patch`, as custom tools, whose input is text rather than JSON. In a
 *   step that calls such a tool, `input` is that text.
 * - `reviewer` lists the verdicts that the commit reviewer returns, one per review, in order.
 * A request that offers no tools, such as one that asks for a title for the session, gets a short text reply.
 */
export function startModel(scenario) {
  const requests = [];
  let reviews = 0;
  let turns = 0;
  let n = 0;

  const agentStep = (results, tools) => {
    const step = scenario.agent?.[results];
    if (step?.tool && tools.includes(step.tool)) return step;
    if (step?.text) return step;
    return { text: "Done." };
  };

  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      let body = {};
      try {
        body = JSON.parse(raw || "{}");
      } catch {}
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      requests.push({ path, body });
      if (path === "/v1/messages/count_tokens") return json(res, 200, { input_tokens: 10 });
      if (path === "/v1/messages" && req.method === "POST") return anthropic(res, body);
      if (path === "/v1/responses" && req.method === "POST") return openai(res, body);
      if (path === "/v1/chat/completions" && req.method === "POST") return chat(res, body);
      if (/:(stream)?generateContent$/i.test(path)) return gemini(res, body, /:stream/.test(path));
      // A request that the documentation of none of these APIs describes fails with a message that names the request. If a new version of an agent
      // changes its requests, the failure shows what the new version asks for.
      return json(res, 400, { error: { type: "invalid_request_error", message: `the stand-in for the model does not know ${req.method} ${path}` } });
    });
  });

  function anthropic(res, body) {
    const tools = (body.tools ?? []).map((t) => t.name);
    const results = (body.messages ?? []).filter((m) => m.role === "user" && Array.isArray(m.content) && m.content.some((c) => c.type === "tool_result")).length;
    let step;
    // The commit reviewer runs Claude Code with a JSON Schema, and Claude Code then offers the model a tool for structured
    // output. Claude Code also offers the placeholder tool `DeferredToolPlaceholder` alongside that tool. No agent session in
    // these tests is given a JSON Schema.
    const structured = tools.find((t) => /structured/i.test(t));
    if (structured) step = results ? { text: "Done." } : { tool: structured, input: scenario.reviewer?.[reviews++] ?? {} };
    else step = tools.length ? agentStep(results, tools) : { text: "ok" };
    if (!structured && tools.length && !step.tool) turns++;
    const id = ++n;
    const content = step.tool ? [{ type: "tool_use", id: `toolu_${id}`, name: step.tool, input: step.input }] : [{ type: "text", text: step.text }];
    const stop = step.tool ? "tool_use" : "end_turn";
    const usage = { input_tokens: 10, output_tokens: 5 };
    if (!body.stream) return json(res, 200, { id: `msg_${id}`, type: "message", role: "assistant", model: body.model, content, stop_reason: stop, stop_sequence: null, usage });
    const ev = sse(res);
    ev("message_start", { message: { id: `msg_${id}`, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } });
    if (step.tool) {
      ev("content_block_start", { index: 0, content_block: { type: "tool_use", id: `toolu_${id}`, name: step.tool, input: {} } });
      ev("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(step.input) } });
    } else {
      ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
      ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: step.text } });
    }
    ev("content_block_stop", { index: 0 });
    ev("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } });
    ev("message_stop", {});
    res.end();
  }

  function openai(res, body) {
    const tools = (body.tools ?? []).map((t) => t.name ?? t.type);
    const results = (Array.isArray(body.input) ? body.input : []).filter((i) => ["function_call_output", "custom_tool_call_output"].includes(i.type)).length;
    const reviewing = Boolean(body.text?.format?.schema);
    const step = reviewing ? { text: JSON.stringify(scenario.reviewer?.[reviews++] ?? {}) } : agentStep(results, tools);
    const id = ++n;
    const custom = step.tool && (body.tools ?? []).some((t) => t.type === "custom" && t.name === step.tool);
    const item = custom
      ? { type: "custom_tool_call", id: `ctc_${id}`, call_id: `call_${id}`, name: step.tool, input: step.input, status: "completed" }
      : step.tool
      ? { type: "function_call", id: `fc_${id}`, call_id: `call_${id}`, name: step.tool, arguments: JSON.stringify(step.input), status: "completed" }
      : { type: "message", id: `msg_${id}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: step.text, annotations: [] }] };
    const usage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 15 };
    const ev = sse(res);
    ev("response.created", { response: { id: `resp_${id}`, object: "response", status: "in_progress", output: [] } });
    ev("response.output_item.added", { output_index: 0, item: { ...item, status: "in_progress" } });
    if (!step.tool) ev("response.output_text.delta", { output_index: 0, content_index: 0, item_id: item.id, delta: step.text });
    ev("response.output_item.done", { output_index: 0, item });
    ev("response.completed", { response: { id: `resp_${id}`, object: "response", status: "completed", output: [item], usage } });
    res.end();
  }

  function chat(res, body) {
    const tools = (body.tools ?? []).map((t) => t.function?.name);
    const results = (body.messages ?? []).filter((m) => m.role === "tool").length;
    const step = tools.length ? agentStep(results, tools) : { text: "ok" };
    const id = ++n;
    const message = step.tool
      ? { role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${id}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.input) } }] }
      : { role: "assistant", content: step.text };
    const finish = step.tool ? "tool_calls" : "stop";
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    const base = { id: `chatcmpl_${id}`, created: 1, model: body.model };
    if (!body.stream) return json(res, 200, { ...base, object: "chat.completion", choices: [{ index: 0, message, finish_reason: finish }], usage });
    // The events of this API have no name, and the last one is the text [DONE].
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const chunk = (data) => res.write(`data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", ...data })}\n\n`);
    chunk({ choices: [{ index: 0, delta: message, finish_reason: null }] });
    chunk({ choices: [{ index: 0, delta: {}, finish_reason: finish }], usage });
    res.end("data: [DONE]\n\n");
  }

  function gemini(res, body, stream) {
    const tools = (body.tools ?? []).flatMap((t) => t.functionDeclarations ?? []).map((f) => f.name);
    const results = (body.contents ?? []).flatMap((m) => m.parts ?? []).filter((p) => p.functionResponse).length;
    // The commit reviewer gives its verdict by calling the tool `finish`, and Antigravity CLI offers it no tool that runs commands.
    const reviewing = tools.includes("finish") && !tools.includes("run_command");
    const step = reviewing ? { tool: "finish", input: scenario.reviewer?.[reviews++] ?? {} } : tools.length ? agentStep(results, tools) : { text: "ok" };
    const part = step.tool ? { functionCall: { name: step.tool, args: step.input } } : { text: step.text };
    const reply = {
      candidates: [{ index: 0, content: { role: "model", parts: [part] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
      modelVersion: "stand-in-model",
    };
    if (!stream) return json(res, 200, reply);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    res.end(`data: ${JSON.stringify(reply)}\n\n`);
  }

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        /** How many times the stand-in for the model has ended an agent's turn in Claude Code with a text reply. */
        get turns() {
          return turns;
        },
        close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }),
      });
    });
  });
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function sse(res) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  return (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
}
