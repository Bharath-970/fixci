# ⚡ fixci

**Fix your failed CI in 3 seconds. Instant fixes. Optional AI. Zero friction.**

`fixci` is a context-aware CI debugger that explains failures and provides actionable fixes immediately. It combines a local regex-based heuristic engine for common issues with a deep-reasoning multi-provider AI engine for complex failures.

[![GitHub Action](https://img.shields.io/badge/GitHub-Action-red?logo=github)](https://github.com/marketplace/actions/fixci)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

---

## 🚀 Why `fixci`?

Most CI debuggers are slow or require 100% reliance on expensive LLMs. `fixci` is different:
- **Instant Mode**: Deterministic fixes for common issues (TS errors, dependency conflicts, lint failures) using a lightning-fast local engine. **No internet or API key required.**
- **Adaptive Truncation**: Intelligently scans your entire log (up to 10MB) to find root causes, even in interleaved parallel logs.
- **Multi-Player AI**: Use **Claude**, **GPT-4o**, **Gemini**, or even **Ollama** (Local LLM) for deep diagnostics.

## 🛠️ Usage

### GitHub Action (Recommended)
Add this to your workflow to get PR comments on failure:

```yaml
- name: fixci
  uses: Bharath-970/fixci@main
  if: failure()
  with:
    anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }} # Optional
```

### CLI
Install globally and pipe your logs:

```bash
npm install -g fixci
cat logs.txt | fixci
```

## 🧠 The Multi-Player AI Engine

`fixci` supports the "Big Three" plus Local LLMs. Just set the relevant key:

| Provider | Env Var | Mode |
| :--- | :--- | :--- |
| **Anthropic** | `ANTHROPIC_API_KEY` | Default (Claude 3.5 Sonnet) |
| **OpenAI** | `OPENAI_API_KEY` | `--provider openai --model gpt-4o` |
| **Google** | `GEMINI_API_KEY` | `--provider google --model gemini-1.5-pro` |
| **Ollama** | N/A | `--provider ollama (Runs locally)` |

## 🛡️ Privacy & Performance
- **Zero Junk**: We strip timestamps, ANSI codes, and noise *before* analysis.
- **Local First**: AI is only invoked when heuristics can't solve the problem or when configured.
- **Never-Fail**: Designed to never break your CI pipeline. If analysis fails, it exits silently.

---

## What it fixes

| Error | You get |
|-------|---------|
| `TS2322: Type 'string' is not assignable` | Exact file + type fix |
| `npm ERR! ERESOLVE` | `npm install --legacy-peer-deps` |
| `expect(received).toEqual(expected)` | Expected vs actual + test file |
| `Cannot read properties of undefined` | Null check + exact file:line |
| `3 problems (3 errors, 0 warnings)` | `npx eslint --fix .` |
| `Module build failed` | Source file + fix |

---

## Modes

| Mode | What happens |
|------|-------------|
| `--mode instant` | No AI. No API key. Deterministic fixes. Instant. |
| `--mode ai` | Claude-powered. Requires `ANTHROPIC_API_KEY`. |
| `--mode hybrid` | **(default)** AI if key exists, otherwise instant. |

---

## How it works

```
CI logs → Parser → Classifier → Instant Fix Engine → Fix
                                      ↓ (if API key)
                                  Claude AI boost
```

The Instant Fix Engine is the product. AI is a bonus.

---

## License

MIT
