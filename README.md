# Base de Propostas

Base unificada das propostas de vendas (Planium/GNDI-Hapvida + PDFs anexados manualmente).

- **Site** (Next.js, Vercel) — lista com busca/filtros; clique no titular abre empresa, planos, beneficiários, assistenciais, vendedor/praça; atalho para baixar o PDF; botão **Anexar proposta** (lê o PDF no navegador e salva no mesmo padrão).
- **Banco**: Postgres (Neon via Vercel) — tabela `propostas` criada automaticamente.
- **PDFs**: Google Drive `BITIX CONTRATOS/<praça>` via Apps Script (`apps-script/Code.gs`).
- **Robô** (`robot/robo.mts`, GitHub Actions `.github/workflows/robo.yml`): 2x por dia entra em cada acesso do portal, baixa as propostas novas, lê, envia ao Drive e à base, e atualiza status.

## Variáveis
Vercel: `DATABASE_URL` (Neon), `SITE_PASSWORD`, `SESSION_SECRET`, `INGEST_TOKEN`, `DRIVE_WEBAPP_URL`, `DRIVE_SECRET`.
GitHub secrets: `PLANIUM_ACCOUNTS`, `SITE_URL`, `INGEST_TOKEN`, `DRIVE_WEBAPP_URL`, `DRIVE_SECRET`.
