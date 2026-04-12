# fixci

**Fix your failed CI in 3 seconds. No setup. No AI.**

Works even without internet.

## Try it

```bash
cat logs.txt | npx fixci
```

```
❌ Dependency Error

Do this:
→ npm install --legacy-peer-deps

Cause:
React version conflict

Confidence: 91% [instant]
```

Done. Back to coding.

---

## Install

```bash
npx fixci logs.txt
```

Or install globally:

```bash
npm install -g fixci
```

## Add AI (optional)

```bash
ANTHROPIC_API_KEY=sk-... npx fixci logs.txt
```

No AI required. It works instantly without it.

---

## GitHub Action

```yaml
- name: Fix CI Failure
  if: failure()
  uses: Bharath-970/fixci@v1
  with:
    github-token: ${{ secrets.GITHUB_TOKEN }}
    # anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}  # optional
```

Posts the fix as a PR comment. No AI key needed.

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
