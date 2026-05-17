import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const port = Number(process.env.PORT || 4188);

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const sampleMergeRequests = [
  {
    iid: 1842,
    title: "Switch checkout service to async capture flow",
    author: "payments-platform",
    branch: "checkout-async-capture",
    labels: ["payments", "backend", "release-candidate"],
    diffStats: { additions: 814, deletions: 203, files: 29 },
    pipeline: { status: "failed", failedJobs: ["contract-test:stripe-webhook"], duration: "18m 42s" },
    approvals: { required: 2, approved: 1, missing: ["security"] },
    discussions: [
      "Webhook replay idempotency still needs an integration test.",
      "Rollout flag defaults to 100% in staging. Please confirm production default.",
    ],
  },
  {
    iid: 1847,
    title: "Add regional retry queue for order events",
    author: "growth-systems",
    branch: "order-event-retry-queue",
    labels: ["orders", "infra"],
    diffStats: { additions: 231, deletions: 91, files: 11 },
    pipeline: { status: "success", failedJobs: [], duration: "9m 16s" },
    approvals: { required: 1, approved: 1, missing: [] },
    discussions: ["Looks good, but monitor queue depth after deploy."],
  },
  {
    iid: 1851,
    title: "Refactor signup copy and onboarding cards",
    author: "design-systems",
    branch: "onboarding-copy-refresh",
    labels: ["frontend", "copy"],
    diffStats: { additions: 94, deletions: 67, files: 7 },
    pipeline: { status: "success", failedJobs: [], duration: "6m 02s" },
    approvals: { required: 1, approved: 0, missing: ["product"] },
    discussions: ["Screenshots approved in design review."],
  },
];

const mcpTools = {
  "gitlab.list_merge_requests": async () => sampleMergeRequests,
  "gitlab.get_merge_request": async ({ iid }) => sampleMergeRequests.find((mr) => mr.iid === Number(iid)),
};

function json(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body, null, 2));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new Error("request_too_large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(data ? JSON.parse(data) : {}));
    req.on("error", reject);
  });
}

async function callMcpTool(name, args = {}) {
  if (!mcpTools[name]) {
    throw new Error(`Unknown MCP tool: ${name}`);
  }
  return mcpTools[name](args);
}

function deterministicAgentPlan({ releaseName, mergeRequests }) {
  const enriched = mergeRequests.map((mr) => {
    let score = 10;
    const reasons = [];
    if (mr.pipeline.status !== "success") {
      score += 38;
      reasons.push(`pipeline is ${mr.pipeline.status}`);
    }
    if (mr.approvals.approved < mr.approvals.required) {
      score += 22;
      reasons.push(`missing approval from ${mr.approvals.missing.join(", ") || "required reviewer"}`);
    }
    if (mr.diffStats.files > 20) {
      score += 16;
      reasons.push(`${mr.diffStats.files} files changed`);
    }
    if (mr.labels.includes("payments")) {
      score += 18;
      reasons.push("payments surface");
    }
    if (mr.discussions.some((note) => /idempotency|rollout|test/i.test(note))) {
      score += 12;
      reasons.push("unresolved release-safety discussion");
    }
    return {
      ...mr,
      risk: Math.min(100, score),
      reasons,
      action: score >= 70 ? "block" : score >= 45 ? "hold for owner" : "safe to include",
    };
  });

  const blockers = enriched.filter((mr) => mr.action === "block");
  const holds = enriched.filter((mr) => mr.action === "hold for owner");
  return {
    releaseName,
    model: "deterministic fallback",
    summary: blockers.length
      ? `${releaseName} should not ship until ${blockers.length} blocker is fixed.`
      : `${releaseName} can ship after ${holds.length} owner follow-up(s).`,
    mergeRequests: enriched.sort((a, b) => b.risk - a.risk),
    nextActions: [
      "Post a release-risk note to the release issue.",
      "Request missing approvals before the deploy window.",
      "Re-run failed contract tests and attach the logs.",
      "Keep low-risk MRs in the train so the whole release does not stall.",
    ],
  };
}

async function geminiPlan(prompt) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json" },
    }),
  });

  if (!response.ok) {
    throw new Error(`Gemini request failed: ${response.status}`);
  }

  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return null;
  return JSON.parse(text);
}

async function runAgent(payload) {
  const releaseName = payload.releaseName || "May checkout release";
  const mergeRequests = await callMcpTool("gitlab.list_merge_requests");
  const prompt = [
    "You are Release Guard, a Google Cloud Rapid Agent Hackathon agent.",
    "Use the GitLab MCP merge request data to score release risk.",
    "Return JSON with releaseName, summary, mergeRequests, and nextActions.",
    `Release: ${releaseName}`,
    JSON.stringify(mergeRequests, null, 2),
  ].join("\n\n");

  const gemini = await geminiPlan(prompt).catch((error) => ({ error: error.message }));
  if (gemini && !gemini.error) {
    return { ...gemini, model: "Gemini 2.5 Flash", mcpServer: "GitLab MCP compatible simulator" };
  }

  return {
    ...deterministicAgentPlan({ releaseName, mergeRequests }),
    geminiNote: gemini?.error || "Set GEMINI_API_KEY to route planning through Gemini.",
    mcpServer: "GitLab MCP compatible simulator",
  };
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const requestPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = normalize(requestPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(publicDir, safePath);

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const file = await readFile(filePath);
    res.writeHead(200, { "content-type": mime[extname(filePath)] || "application/octet-stream" });
    res.end(file);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/api/agent/run") {
      const payload = await readBody(req);
      json(res, 200, await runAgent(payload));
      return;
    }

    if (req.method === "GET" && req.url === "/api/mcp/tools") {
      json(res, 200, {
        endpoint: "https://gitlab.com/api/v4/mcp",
        simulator: Object.keys(mcpTools),
        docs: "https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server/",
      });
      return;
    }

    if (req.method === "GET") {
      await serveStatic(req, res);
      return;
    }

    json(res, 405, { error: "method_not_allowed" });
  } catch (error) {
    json(res, 500, { error: error.message });
  }
});

server.listen(port, () => {
  console.log(`Release Guard running at http://localhost:${port}`);
});
