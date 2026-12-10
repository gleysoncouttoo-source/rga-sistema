// E-mails da Área do representante (redefinir senha, acesso liberado).
// Ordem: 1) caixa de e-mail da Hostinger por SMTP (SMTP_USER/SMTP_PASS na Vercel: sai assinado, chega no Gmail);
// 2) Resend, se configurado; 3) e-mail da hospedagem do site (enviar-email.php, PHP mail(): o Gmail costuma recusar).
import "server-only";
import nodemailer from "nodemailer";
import { db } from "./db";

const URL_SITE = "https://rgaindustria.com.br/representantes/enviar-email.php";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Monta o HTML simples com a marca (grafite + âmbar). `linhas` são parágrafos; `botao` vira um botão. */
export function htmlEmail(titulo: string, linhas: string[], botao?: { texto: string; url: string }, rodape?: string) {
  return `<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#1f2328">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="background:#121314;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0;font-weight:bold;letter-spacing:.5px">R.G.A <span style="color:#f2a900">·</span> Área do representante</div>
<div style="background:#fff;padding:22px 20px;border-radius:0 0 10px 10px;border:1px solid #e5e7eb;border-top:0">
<h2 style="margin:0 0 14px;font-size:20px">${esc(titulo)}</h2>
${linhas.map((l) => `<p style="margin:0 0 12px;line-height:1.5">${l}</p>`).join("")}
${botao ? `<p style="margin:20px 0"><a href="${esc(botao.url)}" style="background:#f5a623;color:#121314;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px;display:inline-block">${esc(botao.texto)}</a></p>` : ""}
${rodape ? `<p style="margin:16px 0 0;color:#6b7280;font-size:13px;line-height:1.5">${rodape}</p>` : ""}
</div></div></body></html>`;
}

/** Guarda a tentativa (sem o conteúdo do e-mail). Nunca derruba o envio. */
export async function registrarEmailRep(para: string, assunto: string, ok: boolean, via: string | null, detalhe: string | null) {
  try {
    await db.repEmail.create({ data: { para: para.slice(0, 190), assunto: assunto.slice(0, 190), ok, via, detalhe: detalhe?.slice(0, 500) ?? null } });
  } catch (e) {
    console.error("Não guardou o registro do e-mail", (e as Error).message);
  }
}

/** Manda e devolve como foi: ok, por onde saiu e o erro de cada caminho que falhou. */
export async function enviarEmailRepDetalhe(para: string, assunto: string, texto: string, html: string): Promise<{ ok: boolean; via: string | null; detalhe: string | null }> {
  const erros: string[] = [];
  const fim = async (ok: boolean, via: string | null) => {
    const detalhe = erros.length ? erros.join(" | ") : null;
    await registrarEmailRep(para, assunto, ok, via, detalhe);
    return { ok, via, detalhe };
  };
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    try {
      const porta = Number(process.env.SMTP_PORT || 465);
      const t = nodemailer.createTransport({
        host: process.env.SMTP_HOST || "smtp.hostinger.com", port: porta, secure: porta === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 20_000,
      });
      const info = await t.sendMail({ from: { name: "R.G.A Indústria", address: process.env.SMTP_USER }, to: para, subject: assunto, text: texto, html });
      if (info.rejected?.length) erros.push(`SMTP recusou o destinatário: ${String(info.response ?? "").slice(0, 150)}`);
      else return fim(true, "smtp");
    } catch (e) {
      console.error("SMTP falhou", (e as Error).message);
      erros.push(`SMTP: ${(e as Error).message}`);
    }
  } else erros.push("SMTP não configurado (SMTP_USER/SMTP_PASS)");
  if (process.env.RESEND_API_KEY && process.env.EMAIL_REMETENTE) {
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: process.env.EMAIL_REMETENTE, to: [para], subject: assunto, text: texto, html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (r.ok) return fim(true, "resend");
      const t = (await r.text()).slice(0, 200);
      console.error("Resend falhou", r.status, t);
      erros.push(`Resend ${r.status}: ${t}`);
    } catch (e) {
      erros.push(`Resend: ${(e as Error).message}`);
    }
  }
  const token = process.env.SITE_API_TOKEN;
  if (!token) return fim(false, null);
  try {
    const r = await fetch(URL_SITE, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "X-Rga-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({ para, assunto, texto, html }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await r.json().catch(() => null)) as { ok?: boolean } | null;
    if (r.ok && j?.ok) return fim(true, "site (PHP mail, o Gmail costuma recusar)");
    console.error("E-mail pelo site falhou", r.status);
    erros.push(`Site (PHP) ${r.status}`);
  } catch (e) {
    erros.push(`Site (PHP): ${(e as Error).message}`);
  }
  return fim(false, null);
}

export async function enviarEmailRep(para: string, assunto: string, texto: string, html: string): Promise<boolean> {
  return (await enviarEmailRepDetalhe(para, assunto, texto, html)).ok;
}

export { esc as escHtml };
