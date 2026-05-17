# Release Guard

Release Guard is a Google Cloud Rapid Agent Hackathon project for the GitLab MCP track.

It is a Gemini-ready agent that reads GitLab merge request context through MCP-style tools, scores release risk, and recommends whether a release train should ship, hold, or block.

## Hackathon Fit

Target: [Google Cloud Rapid Agent Hackathon](https://rapid-agent.devpost.com/)  
Track: GitLab MCP  
Deadline: June 11, 2026, 2:00 PM PDT  
Prize pool: $60,000 cash across partner tracks

The contest asks for a functional agent powered by Gemini and Google Cloud Agent Builder that integrates a partner MCP server. This repository provides:

- a working release-risk agent UI;
- a Node API that calls MCP-style GitLab tools;
- an optional Gemini call path through `GEMINI_API_KEY`;
- a deterministic fallback so judges can run the demo without secrets;
- a migration path from the simulator to GitLab's official MCP endpoint.

GitLab MCP docs: https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server/

## Run

```bash
cd /Users/ang/Desktop/YG/ideas/rapid-agent-gitlab-guard
npm start
```

Open `http://localhost:4188`.

With Gemini:

```bash
GEMINI_API_KEY=... npm start
```

## What It Demonstrates

Release Guard acts like a release manager:

1. Lists merge requests through a GitLab-compatible MCP tool.
2. Reads pipeline status, approvals, discussion notes, labels, and diff size.
3. Scores each merge request by release risk.
4. Blocks risky changes, holds medium-risk work for owners, and keeps safe work moving.
5. Produces next actions suitable for posting into a release issue.

## Production Google Cloud Path

For the full hackathon submission, deploy this server to Cloud Run, connect the agent through Google Cloud Agent Builder, and replace the simulator with GitLab's HTTP MCP endpoint:

```text
https://gitlab.com/api/v4/mcp
```

Recommended deployment shape:

- Cloud Run: host this web/API app.
- Secret Manager: store `GEMINI_API_KEY` and GitLab OAuth/client credentials.
- Agent Builder or Vertex AI: route agent planning through Gemini.
- GitLab MCP: provide live merge request context.

## Devpost Draft

Project name: Release Guard

Short description:
A Gemini-ready GitLab MCP agent that protects release trains by reading merge request context, scoring risk, and deciding whether to ship, hold, or block changes.

Inspiration:
Engineering teams often use release trains, but one failed contract test or missing approval can break checkout, payments, or onboarding. Release Guard gives teams an agentic release manager that reasons over GitLab data before the deploy window.

What it does:
Release Guard calls GitLab-compatible MCP tools, gathers merge request metadata, reads pipeline and approval status, detects unresolved safety discussions, scores risk, and produces a release decision plus concrete next actions.

How it was built:
Node.js, static HTML/CSS/JS, MCP-style tool adapter, optional Gemini JSON planning through `GEMINI_API_KEY`, and deterministic fallback planning for no-secret local demos.

What is next:
Deploy to Cloud Run, connect Google Cloud Agent Builder, switch from simulated MCP tools to GitLab's official HTTP MCP endpoint, and add a write-back action to post the release-risk summary into GitLab.
