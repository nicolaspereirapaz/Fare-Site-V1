import { buscarProdutos, resumoProdutos, substituirProdutos } from "@/lib/nfe/db";
import { produtosDaPlanilha } from "@/lib/nfe/planilha";
import { exigirEquipe, json } from "@/lib/nfse/rotas";

export const dynamic = "force-dynamic";

/** ?q= código, código de barras ou parte do nome. Sem q: só o resumo do cadastro. */
export async function GET(request: Request) {
  const acesso = await exigirEquipe(request);
  if ("erro" in acesso) return acesso.erro;
  const q = new URL(request.url).searchParams.get("q")?.slice(0, 80) ?? "";
  return json({ resumo: resumoProdutos(), produtos: q ? buscarProdutos(q) : [] });
}

/** Envio do relatório de produtos (.xlsx, campo "planilha"): substitui o cadastro inteiro. */
export async function POST(request: Request) {
  const acesso = await exigirEquipe(request);
  if ("erro" in acesso) return acesso.erro;
  const form = await request.formData().catch(() => null);
  const arquivo = form?.get("planilha");
  if (!(arquivo instanceof File)) return json({ ok: false, erros: ["Escolha o arquivo .xlsx do relatório de produtos."] }, 400);
  if (arquivo.size > 20 * 1024 * 1024) return json({ ok: false, erros: ["Planilha maior que 20 MB."] }, 400);
  try {
    const produtos = produtosDaPlanilha(Buffer.from(await arquivo.arrayBuffer()));
    if (!produtos.length) return json({ ok: false, erros: ["A planilha não tem produtos."] }, 422);
    substituirProdutos(produtos);
    const problemas = produtos.filter((p) => p.problema).map((p) => ({ codigo: p.codigo, descricao: p.descricao, problema: p.problema }));
    return json({ ok: true, total: produtos.length, problemas });
  } catch (e) {
    return json({ ok: false, erros: [(e as Error).message || "Não consegui ler a planilha."] }, 422);
  }
}
