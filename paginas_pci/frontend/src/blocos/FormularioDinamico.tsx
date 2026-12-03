import { DynamicForm, type ExtrasEnvio } from '@pci/formulario-dinamico';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ErroValidacao } from '../api';
import { criarBuscarOpcoes } from '../cache/opcoes';
import { buscarRegistroComCopia } from '../cache/registro';
import { useNotificar } from '../componentes/Notificacoes';
import { AvisoCache, Carregando, Icone, MensagemErro, classesBotao } from '../componentes/ui';
import { usePaginas } from '../contexto';
import type { Desfecho } from '../fila/envio';
import { enviarItem } from '../fila/esvaziar';
import { PRECISA_INTERNET, enviarComArquivos, erroDoEnvioComArquivo, temArquivo } from '../fila/arquivos';
import { descartar, enfileirar, novaChave, substituir } from '../fila/fila';
import { useCorrecao } from '../hooks/useCorrecao';
import { avisarEnfileirado } from '../hospedeira';
import type { AposSalvar, FormularioEmbutido } from '../tipos';
import estilos from './blocos.module.css';

type Resultado = 'enviado' | 'na_fila' | 'requer_login';

const SEM_CONEXAO: Desfecho = { tipo: 'pendente', mensagem: 'Sem conexão.' };

/**
 * Para onde ir depois de um envio confirmado pelo servidor, ou null (fica).
 * Com `campo_id`, o id vem da resposta; sem ele na resposta, fica.
 */
export function destinoAposSalvar(aposSalvar: AposSalvar | undefined, resposta: unknown): string | null {
  if (!aposSalvar) return null;
  if (!aposSalvar.campo_id) return aposSalvar.url;
  const valor = resposta && typeof resposta === 'object' ? (resposta as Record<string, unknown>)[aposSalvar.campo_id] : undefined;
  if (valor === null || valor === undefined || valor === '' || typeof valor === 'object') return null;
  return `${aposSalvar.url}?id=${encodeURIComponent(String(valor))}`;
}

/** Abre o destino (separado para os testes trocarem). */
export const navegacao = { ir: (url: string) => window.location.assign(url) };

/** Lê ?id= da URL para abrir o formulário em modo edição. */
function lerIdEdicao(): string | null {
  return new URLSearchParams(window.location.search).get('id');
}

/**
 * Carregado sob demanda por Formulario.tsx: o DynamicForm e suas
 * dependências (react-hook-form, zod, imask) só são baixados se a página
 * tiver um formulário.
 *
 * Todo envio é gravado na fila offline antes de ir para a rede: sem
 * conexão, os dados ficam no aparelho e são reenviados depois (ver fila/).
 * Um 400 com a rede no ar volta para o formulário como antes.
 *
 * Com `?id=` na URL e `permite_edicao`, o formulário entra em modo edição:
 * busca o registro existente via GET e envia como PUT.
 */
export const SO_EDICAO = 'Este formulário só edita registros existentes: abra-o a partir do registro.';
export const SEM_EDICAO = 'Este formulário não permite edição.';

/**
 * Mensagem no lugar do formulário, ou null para mostrá-lo:
 * `?id=` num formulário sem edição (não criaria no lugar de editar), salvo
 * com `id_preenche`, e formulário só de edição sem `?id=` (a criação vazia
 * seria recusada).
 */
export function impedimentoDoFormulario(
  idEdicao: string | null | undefined,
  formulario: Pick<FormularioEmbutido, 'permite_edicao' | 'permite_criacao'>,
  idPreenche?: string,
): string | null {
  if (idEdicao && !formulario.permite_edicao && !idPreenche) return SEM_EDICAO;
  if (!idEdicao && formulario.permite_criacao === false) return SO_EDICAO;
  return null;
}

/**
 * Valor inicial da criação: com `id_preenche` e `?id=` num formulário sem
 * edição, `{campo: id}` (o servidor valida como qualquer envio).
 */
export function valorInicialDoId(
  idEdicao: string | null | undefined,
  formulario: Pick<FormularioEmbutido, 'permite_edicao'>,
  idPreenche?: string,
): Record<string, unknown> | undefined {
  if (!idEdicao || !idPreenche || formulario.permite_edicao) return undefined;
  return { [idPreenche]: idEdicao };
}

export default function FormularioDinamico({
  blocoId,
  formulario,
  botaoTexto,
  aposSalvar,
  idPreenche,
}: {
  blocoId: number;
  formulario: FormularioEmbutido;
  botaoTexto: string;
  aposSalvar?: AposSalvar;
  idPreenche?: string;
}) {
  const { api } = usePaginas();
  const buscarOpcoes = useMemo(() => criarBuscarOpcoes(api.getAuthHeaders), [api]);

  const idEdicao = lerIdEdicao();
  const modoEdicao = Boolean(idEdicao && formulario.permite_edicao);
  const registroUrl = formulario.registro_url;

  const impedimento = impedimentoDoFormulario(idEdicao, formulario, idPreenche);
  if (impedimento) return <MensagemErro texto={impedimento} />;

  if (modoEdicao && registroUrl) {
    return (
      <FormularioEdicao
        blocoId={blocoId}
        formulario={formulario}
        botaoTexto={botaoTexto}
        idRegistro={idEdicao!}
        registroUrl={registroUrl}
        buscarOpcoes={buscarOpcoes}
        aposSalvar={aposSalvar}
      />
    );
  }

  return (
    <FormularioCriacao
      blocoId={blocoId}
      formulario={formulario}
      botaoTexto={botaoTexto}
      buscarOpcoes={buscarOpcoes}
      aposSalvar={aposSalvar}
      valorInicial={valorInicialDoId(idEdicao, formulario, idPreenche)}
    />
  );
}

// ── Criação ──

function FormularioCriacao({
  blocoId,
  formulario,
  botaoTexto,
  buscarOpcoes,
  aposSalvar,
  valorInicial,
}: {
  blocoId: number;
  formulario: FormularioEmbutido;
  botaoTexto: string;
  buscarOpcoes: ReturnType<typeof criarBuscarOpcoes>;
  aposSalvar?: AposSalvar;
  /** Correção pendente da fila vence. */
  valorInicial?: Record<string, unknown>;
}) {
  const { api, pagina, recarregarDados } = usePaginas();
  const notificar = useNotificar();
  const [correcao, encerrarCorrecao] = useCorrecao(formulario.submit_url);
  const resultado = useRef<Resultado>('enviado');
  const resposta = useRef<unknown>(null);
  const destinoOffline = useRef<string | null>(null);

  if (correcao === undefined) return <Carregando texto="Carregando envio pendente…" />;

  async function enviar(dados: Record<string, unknown>, extras: ExtrasEnvio) {
    if (temArquivo(dados)) return enviarArquivo(dados);
    const chave = correcao ? correcao.chave : novaChave();
    if (correcao) {
      await substituir(chave, dados);
    } else {
      await enfileirar({
        chave,
        url: formulario.submit_url,
        csrfUrl: api.urls.csrf,
        dados,
        formulario: { slug: formulario.slug, nome: formulario.nome },
        pagina,
      });
    }
    destinoOffline.current = null;

    const desfecho = navigator.onLine ? await enviarItem(chave, { headers: api.getAuthHeaders() }) : SEM_CONEXAO;

    switch (desfecho?.tipo) {
      case 'enviado':
        resultado.current = 'enviado';
        resposta.current = desfecho.resposta;
        return;
      case 'pendente':
      case 'requer_login':
        resultado.current = desfecho.tipo === 'pendente' ? 'na_fila' : 'requer_login';
        // Ficou no aparelho: a hospedeira pode guardar algo junto (ex.: o QR do GP).
        destinoOffline.current = await avisarEnfileirado({ formulario: formulario.slug, chave, dados }, extras.rotulos);
        return;
      case 'erro_validacao':
        if (!correcao) await descartar(chave);
        throw new ErroValidacao('Verifique os campos destacados.', desfecho.erros);
      case 'erro':
        if (!correcao) await descartar(chave);
        throw new Error(desfecho.mensagem);
      default:
        throw new Error('O envio não foi encontrado na fila.');
    }
  }

  /** Com arquivo: direto ao servidor, só com internet; nada vai para a fila. */
  async function enviarArquivo(dados: Record<string, unknown>) {
    destinoOffline.current = null;
    if (!navigator.onLine) throw new Error(PRECISA_INTERNET);
    const desfecho = await enviarComArquivos(formulario.submit_url, api.urls.csrf, dados, api.getAuthHeaders());
    if (desfecho.tipo === 'enviado') {
      resultado.current = 'enviado';
      resposta.current = desfecho.resposta;
      return;
    }
    if (desfecho.tipo === 'erro_validacao') throw new ErroValidacao('Verifique os campos destacados.', desfecho.erros);
    throw new Error(erroDoEnvioComArquivo(desfecho));
  }

  return (
    <DynamicForm
      key={correcao?.chave ?? 'novo'}
      schema={formulario.schema}
      initialData={correcao?.dados ?? valorInicial}
      initialErrors={correcao?.erros}
      buscarOpcoes={buscarOpcoes}
      idPrefix={`pci-form-${blocoId}-`}
      className={estilos.formulario}
      submitClassName={classesBotao('primario', estilos.formularioRodape)}
      submitLabel={<><Icone nome="bi-check-lg" />{botaoTexto}</>}
      resetOnSuccess
      onSubmit={enviar}
      onSaved={() => {
        if (resultado.current === 'enviado') {
          notificar('sucesso', 'Dados enviados com sucesso.');
          const destino = destinoAposSalvar(aposSalvar, resposta.current);
          if (destino) {
            if (correcao) encerrarCorrecao();
            navegacao.ir(destino);
            return;
          }
          recarregarDados();
        } else {
          notificar('aviso', resultado.current === 'requer_login'
            ? 'Sua sessão expirou: os dados foram salvos no aparelho e serão enviados depois que você entrar de novo.'
            : 'Sem conexão: os dados foram salvos no aparelho e serão enviados automaticamente.');
          if (destinoOffline.current) {
            if (correcao) encerrarCorrecao();
            navegacao.ir(destinoOffline.current);
            return;
          }
        }
        if (correcao) encerrarCorrecao();
      }}
    />
  );
}

// ── Edição (?id= na URL) ──

function FormularioEdicao({
  blocoId,
  formulario,
  botaoTexto,
  idRegistro,
  registroUrl,
  buscarOpcoes,
  aposSalvar,
}: {
  blocoId: number;
  formulario: FormularioEmbutido;
  botaoTexto: string;
  idRegistro: string;
  registroUrl: string;
  buscarOpcoes: ReturnType<typeof criarBuscarOpcoes>;
  aposSalvar?: AposSalvar;
}) {
  const { api, pagina, recarregarDados } = usePaginas();
  const notificar = useNotificar();
  const resultado = useRef<Resultado>('enviado');
  const resposta = useRef<unknown>(null);

  const urlRegistro = registroUrl.replace('__id__', idRegistro);

  // Correção na fila: o item com metodo='PUT' cai aqui.
  const [correcao, encerrarCorrecao] = useCorrecao(urlRegistro);

  const [dadosIniciais, setDadosIniciais] = useState<Record<string, unknown> | null>(
    // Se veio de uma correção, os dados já estão no item da fila.
    null,
  );
  const [erro, setErro] = useState<string | null>(null);
  // Registro aberto da cópia do aparelho (sem internet): quando ela foi salva.
  const [salvoEm, setSalvoEm] = useState<number | null>(null);
  const [versaoServidor, setVersaoServidor] = useState<Record<string, unknown> | null>(null);

  // Busca o registro na montagem.
  useEffect(() => {
    if (correcao !== undefined && correcao !== null) return; // dados da fila
    let ativo = true;
    buscarRegistroComCopia(registroUrl, formulario.slug, idRegistro, api.getAuthHeaders())
      .then(({ dados, salvoEm: copiaDe }) => {
        if (!ativo) return;
        setDadosIniciais(dados);
        setSalvoEm(copiaDe);
      })
      .catch((e) => { if (ativo) setErro(e instanceof Error ? e.message : 'Erro ao carregar registro.'); });
    return () => { ativo = false; };
  }, [registroUrl, formulario.slug, idRegistro, api, correcao]);

  // Carregando o registro ou a correção.
  if (correcao === undefined) return <Carregando texto="Carregando envio pendente…" />;
  if (erro) return <MensagemErro texto={erro} />;

  const dadosFinais = correcao?.dados ?? dadosIniciais;
  if (!dadosFinais) return <Carregando texto="Carregando registro…" />;

  async function enviar(dados: Record<string, unknown>) {
    const chave = correcao ? correcao.chave : novaChave();
    if (correcao) {
      await substituir(chave, dados);
    } else {
      await enfileirar({
        chave,
        url: urlRegistro,
        csrfUrl: api.urls.csrf,
        dados,
        formulario: { slug: formulario.slug, nome: formulario.nome },
        pagina,
        metodo: 'PUT',
      });
    }

    const desfecho = navigator.onLine ? await enviarItem(chave, { headers: api.getAuthHeaders() }) : SEM_CONEXAO;

    switch (desfecho?.tipo) {
      case 'enviado':
        resultado.current = 'enviado';
        resposta.current = desfecho.resposta;
        return;
      case 'pendente':
        resultado.current = 'na_fila';
        return;
      case 'requer_login':
        resultado.current = 'requer_login';
        return;
      case 'erro_validacao':
        if (!correcao) await descartar(chave);
        throw new ErroValidacao('Verifique os campos destacados.', desfecho.erros);
      case 'erro':
        if (!correcao) await descartar(chave);
        throw new Error(desfecho.mensagem);
      default:
        throw new Error('O envio não foi encontrado na fila.');
    }
  }

  return (
    <>
      {salvoEm !== null && !correcao && <AvisoCache salvoEm={salvoEm} atualizando={false} />}
      {versaoServidor && (
        <div className={estilos.avisoVersao} role="alert">
          <span>Este registro foi alterado no servidor.</span>
          <button
            type="button"
            className={classesBotao('secundario')}
            onClick={() => {
              setDadosIniciais(versaoServidor);
              setVersaoServidor(null);
            }}
          >
            Carregar versão atual
          </button>
        </div>
      )}
      <DynamicForm
        key={correcao?.chave ?? `edit-${idRegistro}`}
        schema={formulario.schema}
        initialData={dadosFinais}
        initialErrors={correcao?.erros}
        mode="edit"
        buscarOpcoes={buscarOpcoes}
        idPrefix={`pci-form-${blocoId}-`}
        className={estilos.formulario}
        submitClassName={classesBotao('primario', estilos.formularioRodape)}
        submitLabel={<><Icone nome="bi-check-lg" />{botaoTexto}</>}
        onSubmit={enviar}
        onSaved={() => {
          if (resultado.current === 'enviado') {
            notificar('sucesso', 'Alterações salvas com sucesso.');
            const destino = destinoAposSalvar(aposSalvar, resposta.current);
            if (destino) {
              if (correcao) encerrarCorrecao();
              navegacao.ir(destino);
              return;
            }
            recarregarDados();
            // Recarrega o registro para que linhas novas ganhem id.
            buscarRegistroComCopia(registroUrl, formulario.slug, idRegistro, api.getAuthHeaders())
              .then(({ dados, salvoEm: copiaDe }) => {
                setDadosIniciais(dados);
                setSalvoEm(copiaDe);
              })
              .catch(() => {});
          } else if (resultado.current === 'requer_login') {
            notificar('aviso', 'Sua sessão expirou: os dados foram salvos no aparelho e serão enviados depois que você entrar de novo.');
          } else {
            notificar('aviso', 'Sem conexão: os dados foram salvos no aparelho e serão enviados automaticamente.');
          }
          if (correcao) encerrarCorrecao();
        }}
      />
    </>
  );
}
