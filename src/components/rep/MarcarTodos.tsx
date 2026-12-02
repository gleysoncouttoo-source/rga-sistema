"use client";
/** Caixa no cabeçalho que marca ou desmarca todas as caixas com o mesmo nome no formulário. */
export default function MarcarTodos({ nome }: { nome: string }) {
  return <input type="checkbox" aria-label="Marcar todos" onChange={(e) => { e.currentTarget.form?.querySelectorAll<HTMLInputElement>(`input[name="${nome}"]`).forEach((c) => { c.checked = e.currentTarget.checked; }); }} />;
}
