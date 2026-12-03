import { comQuery, ExibicaoDados, type ExibicaoEmbutida, type Linha } from '@pci/exibicao-dados';
import { useMemo } from 'react';
import { parametrosDaPagina } from '../api';
import { criarFonteDados } from '../cache/exibicao';
import { preCarregarRegistros } from '../cache/registro';
import { AvisoCache, Icone } from '../componentes/ui';
import { usePaginas } from '../contexto';
import type { LinkEditar } from '../tipos';
import estilos from './blocos.module.css';

/** O leitor (e o decodificador) só é baixado quando a pessoa toca no botão. */
const lerQR = async () => (await import('@pci/leitor-qrcode')).abrirLeitorQRCode();

/**
 * Carregado sob demanda por Exibicao.tsx: o ExibicaoDados só é baixado se
 * a página tiver uma exibição.
 *
 * Os dados vêm do exibicao_pci com o cache offline do componente, e a
 * tabela recarrega quando um formulário da página envia dados
 * (versaoDados). O link "Editar" abre a página do formulário com ?id=.
 */
export default function ExibicaoDinamica({
  blocoId,
  titulo,
  exibicao,
  editar,
}: {
  blocoId: number;
  titulo: string;
  exibicao: ExibicaoEmbutida;
  editar?: LinkEditar;
}) {
  const { api, versaoDados } = usePaginas();
  const preCarregar = editar?.pre_carregar;
  const campoId = editar?.campo_id;
  const fonte = useMemo(
    () => criarFonteDados(
      api,
      // Linhas com link para uma página de edição offline: o aparelho guarda
      // os registros visíveis, e o formulário abre depois sem internet.
      preCarregar?.length && campoId
        ? (resposta) => {
            const ids = resposta.linhas.map((linha) => String(linha[campoId] ?? ''));
            preCarregarRegistros(preCarregar, ids, api.getAuthHeaders()).catch(() => {});
          }
        : undefined,
      exibicao.schema,
    ),
    [api, preCarregar, campoId, exibicao.schema],
  );
  // O ?id= da página vai nos dados e no CSV; a URL entra na chave do cache.
  const daPagina = new URLSearchParams(parametrosDaPagina());
  const dadosUrl = comQuery(exibicao.dados_url, daPagina);
  const exportarUrl = exibicao.exportar_url ? comQuery(exibicao.exportar_url, daPagina) : exibicao.exportar_url;

  const acoesLinha = editar
    ? (linha: Linha) => (
        <a
          href={`${editar.url}?id=${encodeURIComponent(String(linha[editar.campo_id] ?? ''))}`}
          className={estilos.editarLink}
        >
          <Icone nome={editar.icone ?? 'bi-pencil'} /> {editar.rotulo ?? 'Editar'}
        </a>
      )
    : undefined;

  return (
    <ExibicaoDados
      schema={exibicao.schema}
      dadosUrl={dadosUrl}
      exportarUrl={exportarUrl}
      fonte={fonte}
      versao={versaoDados}
      acoesLinha={acoesLinha}
      renderAviso={(info) => <AvisoCache {...info} />}
      chaveArmazenamento={`bloco-${blocoId}`}
      idPrefix={`pci-exibicao-${blocoId}-`}
      titulo={titulo || exibicao.nome}
      className={estilos.exibicao}
      lerQR={lerQR}
    />
  );
}
