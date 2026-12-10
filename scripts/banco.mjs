// Atualiza a estrutura do banco e roda a carga inicial.
// Na Vercel, só o deploy de PRODUÇÃO mexe no banco: as prévias (branches)
// usam o mesmo banco e uma branch antiga apagaria colunas novas.
import { execSync } from "node:child_process";

const amb = process.env.VERCEL_ENV;
if (amb && amb !== "production") {
  console.log(`Prévia (${amb}): banco não é alterado.`);
  process.exit(0);
}
execSync("prisma db push --skip-generate", { stdio: "inherit" });
execSync("node prisma/seed.mjs", { stdio: "inherit" });
