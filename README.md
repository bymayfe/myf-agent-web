# MYF web UI

Thin Next.js client of the MYF engine (`docs/ENGINE_PROTOCOL.md`). The browser talks only to
`/api/engine/*`, a server-side proxy that reads `~/.myfcli/engine.json` and adds the bearer token.

```bash
npm run dev            # http://localhost:3111 (real engine: start CLI or `python agent_system/web_server.py`)
npm run fake-engine    # scripted fake engine, no Python (set MYF_ENGINE_FILE=/tmp/e.json for both processes to keep the real file untouched)
npm test               # reducer unit tests (node:test)
```
