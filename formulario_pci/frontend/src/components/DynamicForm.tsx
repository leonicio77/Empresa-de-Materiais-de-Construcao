import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm, useWatch, type FieldErrors as ErrosRHF } from 'react-hook-form';
import { regrasDoFormulario, removerEscondidos, type Atributos } from '../regras/regras';
import { buildZodSchema } from '../validation/buildZodSchema';
import { AtributosContext, type RegistrarAtributos } from './AtributosContext';
import { Campo, EscondidosContext } from './Campo';
import { etapaComErro, etapaVisivel, etapaVizinha, montarEtapas, nomesDaEtapa } from './etapas';
import { cx, FieldIdPrefixContext } from './fields/fieldProps';
import { BuscarOpcoesContext, buscarOpcoesPadrao } from './fields/opcoes';
import { InlineBlock, linhaVazia } from './inline/InlineBlock';
import { RemocoesContext } from './inline/remocoes';
import { Revisao } from './Revisao';
import { resolverRotulos, type Rotulos } from './rotulos';
import { achatarErros, getFieldErrors, type FieldErrors } from './SubmitError';
import type { BuscarOpcoes, FormMode, FormSchema, NestedSchema, SubmitPayload } from '../types/schema';

export interface DynamicFormProps {
  schema: FormSchema;
  initialData?: Record<string, unknown>;
  /** Erros por campo exibidos ao montar (ex.: envio da fila offline que voltou com 400). */
  initialErrors?: FieldErrors;
  /** 'edit': o payload leva `_removidos` (linhas existentes apagadas) e o botão vira "Salvar alterações". */
  mode?: FormMode;
  /**
   * `extras.rotulos()` resolve o texto das opções escolhidas (FK/M2M e
   * `options`, também nos inlines). Só busca quando chamado.
   */
  onSubmit: (payload: SubmitPayload, extras: ExtrasEnvio) => void | Promise<void>;
  onSaved?: () => void;
  /** Conteúdo do botão de envio. Padrão: "Enviar" (criação) ou "Salvar alterações" (edição). */
  submitLabel?: ReactNode;
  /** Classes extras dos botões de avançar/enviar (além de `pci-form-submit`). */
  submitClassName?: string;
  className?: string;
  /** Prefixo dos ids dos campos — necessário com mais de um formulário na página. */
  idPrefix?: string;
  /** Limpa os campos depois de um envio bem-sucedido. */
  resetOnSuccess?: boolean;
  /** Busca de opções dos campos FK/M2M (padrão: GET no endpoint do campo). Ex.: cache offline. */
  buscarOpcoes?: BuscarOpcoes;
  /** Mostra a tela de revisão antes de enviar. Padrão: true. */
  revisar?: boolean;
}

export interface ExtrasEnvio {
  rotulos: () => Promise<Rotulos>;
}

type Removidos = Record<string, unknown[]>;

/** `_removidos` de um envio anterior (modo Corrigir da fila) continua valendo. */
function removidosIniciais(initialData?: Record<string, unknown>): Removidos {
  const anteriores = initialData?._removidos;
  return anteriores && typeof anteriores === 'object' ? structuredClone(anteriores as Removidos) : {};
}

/**
 * Valores iniciais: na criação, inline de número exato de linhas (mínimo =
 * máximo, ex.: a apresentação de um produto novo) e sem dados abre com essas
 * linhas vazias, em vez de exigir "+ Adicionar".
 */
export function valoresIniciais(
  nested: NestedSchema[],
  initialData: Record<string, unknown> | undefined,
  mode: FormMode,
): Record<string, unknown> | undefined {
  if (mode !== 'create') return initialData;
  const faltando = nested.filter((b) => !b.fixas && b.min > 0 && b.max === b.min && !(initialData && b.name in initialData));
  if (faltando.length === 0) return initialData;
  return {
    ...initialData,
    ...Object.fromEntries(faltando.map((b) => [b.name, Array.from({ length: b.min }, () => linhaVazia(b.fields))])),
  };
}

export function DynamicForm({
  schema,
  initialData,
  initialErrors,
  mode = 'create',
  onSubmit,
  onSaved,
  submitLabel,
  submitClassName,
  className,
  idPrefix = '',
  resetOnSuccess = false,
  buscarOpcoes = buscarOpcoesPadrao,
  revisar = true,
}: DynamicFormProps) {
  const nested = useMemo(() => schema.nested ?? [], [schema]);
  const etapas = useMemo(() => montarEtapas(schema), [schema]);
  // Atributos das opções escolhidas nos campos FK (condições com `via`), registrados pelos pickers.
  const [atributos, setAtributos] = useState<Atributos>({});
  const atributosRef = useRef(atributos);
  atributosRef.current = atributos;
  const registrarAtributos = useCallback<RegistrarAtributos>((campo, valor, daOpcao) => {
    setAtributos((atual) => {
      if (daOpcao) {
        if (atual[campo]?.valor === valor && atual[campo]?.atributos === daOpcao) return atual;
        return { ...atual, [campo]: { valor, atributos: daOpcao } };
      }
      if (atual[campo]?.valor !== valor) return atual;
      const { [campo]: _removido, ...resto } = atual;
      return resto;
    });
  }, []);

  const resolver = useMemo(
    () => zodResolver(buildZodSchema(schema.fields, nested, () => atributosRef.current)),
    [schema, nested],
  );
  const methods = useForm({ resolver, defaultValues: valoresIniciais(nested, initialData, mode) });
  const valores = useWatch({ control: methods.control }) as Record<string, unknown> | undefined;
  const regras = useMemo(() => regrasDoFormulario(schema.fields, nested, valores ?? {}, atributos), [schema.fields, nested, valores, atributos]);
  const [etapaAtual, setEtapaAtual] = useState(0);
  const [emRevisao, setEmRevisao] = useState<SubmitPayload | null>(null);
  // Escondidos de quando a revisão abriu: com os campos fora da tela, os pickers
  // desregistram os atributos da FK e as condições com `via` mudariam.
  const escondidosDaRevisao = useRef<Set<string>>(new Set());
  const [enviando, setEnviando] = useState(false);
  const removidos = useRef<Removidos>(removidosIniciais(initialData));
  const registrarRemocao = useCallback((relacao: string, id: unknown) => {
    (removidos.current[relacao] ??= []).push(id);
  }, []);

  // O schema pode ser trocado por um com menos etapas.
  const indiceEtapa = Math.min(etapaAtual, etapas.length - 1);
  const etapa = etapas[indiceEtapa]!;
  // Etapa sem nenhum campo visível é pulada e não conta no "Etapa X de Y".
  const proxima = etapaVizinha(etapas, indiceEtapa, 1, regras.escondidos);
  const anterior = etapaVizinha(etapas, indiceEtapa, -1, regras.escondidos);
  const ultimaEtapa = proxima === -1;
  const visiveis = etapas.filter((e, i) => i === indiceEtapa || etapaVisivel(e, regras.escondidos));
  const posicao = visiveis.indexOf(etapa) + 1;
  const rotuloEnvio = submitLabel ?? (mode === 'edit' ? 'Salvar alterações' : 'Enviar');

  /** Erros junto de cada campo (inclusive nas linhas); os demais no erro geral. Devolve a etapa com erro, ou -1. */
  function aplicarErros(fieldErrors: FieldErrors, extras: string[]): number {
    const nomesCampos = new Set(schema.fields.map((f) => f.name));
    const camposDaLinha = new Map(nested.map((n) => [n.name, new Set(n.fields.map((f) => f.name))]));
    const mensagensForm = [...extras];
    const comErro: string[] = [];
    for (const { caminho, mensagem } of achatarErros(fieldErrors, new Set(camposDaLinha.keys()))) {
      const [raiz = '', indice, campo] = caminho.split('.');
      const daLinha = camposDaLinha.get(raiz);
      const conhecido = daLinha
        ? indice === 'root' || (campo !== undefined && daLinha.has(campo))
        : nomesCampos.has(raiz) && indice === undefined;
      if (conhecido) {
        methods.setError(caminho, { message: mensagem });
        comErro.push(raiz);
      } else {
        mensagensForm.push(mensagem);
      }
    }
    if (mensagensForm.length > 0) methods.setError('root', { message: mensagensForm.join(' ') });
    return etapaComErro(etapas, comErro);
  }

  useEffect(() => {
    // Calculados acompanham os campos de que dependem (só escreve quando muda, para não entrar em laço).
    for (const [caminho, valor] of regras.calculados) {
      if (!Object.is(methods.getValues(caminho) ?? null, valor)) methods.setValue(caminho, valor);
    }
  }, [regras, methods]);

  useEffect(() => {
    // Só na montagem: quem quiser erros novos remonta o formulário (key).
    if (!initialErrors) return;
    const indice = aplicarErros(initialErrors, []);
    if (indice > 0) setEtapaAtual(indice);
  }, []);

  async function enviar(dados: SubmitPayload) {
    setEnviando(true);
    try {
      const extras: ExtrasEnvio = { rotulos: () => resolverRotulos(schema.fields, nested, dados, buscarOpcoes) };
      await onSubmit(mode === 'edit' ? { ...dados, _removidos: structuredClone(removidos.current) } : dados, extras);
      setEmRevisao(null);
      removidos.current = {};
      if (resetOnSuccess) {
        methods.reset();
        setEtapaAtual(0);
      }
      onSaved?.();
    } catch (error) {
      setEmRevisao(null);
      const indice = aplicarErros(getFieldErrors(error), [
        error instanceof Error ? error.message : 'Erro ao enviar o formulário.',
      ]);
      if (indice >= 0) setEtapaAtual(indice);
    } finally {
      setEnviando(false);
    }
  }

  function aoValidar(dados: SubmitPayload) {
    const { escondidos } = regrasDoFormulario(schema.fields, nested, dados, atributos);
    const limpos = removerEscondidos(dados, escondidos);
    escondidosDaRevisao.current = escondidos;
    if (revisar) setEmRevisao(limpos);
    else return enviar(limpos);
  }

  function aoInvalidar(erros: ErrosRHF) {
    const indice = etapaComErro(etapas, Object.keys(erros));
    if (indice >= 0) setEtapaAtual(indice);
  }

  async function avancar() {
    if (!(await methods.trigger(nomesDaEtapa(etapa)))) return;
    if (proxima !== -1) setEtapaAtual(proxima);
  }

  function aoSubmeter(evento: FormEvent<HTMLFormElement>) {
    if (!ultimaEtapa) {
      evento.preventDefault();
      void avancar();
      return;
    }
    return methods.handleSubmit(aoValidar, aoInvalidar)(evento);
  }

  const rootError = methods.formState.errors.root?.message;
  const classeBotao = cx('pci-form-submit', submitClassName);

  return (
    <FormProvider {...methods}>
      <BuscarOpcoesContext.Provider value={buscarOpcoes}>
        <FieldIdPrefixContext.Provider value={idPrefix}>
          <RemocoesContext.Provider value={registrarRemocao}>
            <EscondidosContext.Provider value={regras.escondidos}>
              <AtributosContext.Provider value={registrarAtributos}>
                {emRevisao ? (
                  <Revisao
                    etapas={etapas}
                    valores={emRevisao}
                    escondidos={escondidosDaRevisao.current}
                    enviando={enviando}
                    onEditar={(indice) => {
                      setEmRevisao(null);
                      setEtapaAtual(indice);
                    }}
                    onConfirmar={() => void enviar(emRevisao)}
                    confirmarLabel={rotuloEnvio}
                    confirmarClassName={classeBotao}
                    className={className}
                  />
                ) : (
                  <form className={className} data-mode={mode} onSubmit={aoSubmeter}>
                    {visiveis.length > 1 && (
                      <p className="pci-form-etapa">
                        Etapa {posicao} de {visiveis.length}
                        {etapa.titulo && ` · ${etapa.titulo}`}
                      </p>
                    )}
                    {etapa.fields.map((field) => <Campo key={field.name} field={field} />)}
                    {etapa.nested.map((bloco) => <InlineBlock key={bloco.name} bloco={bloco} />)}
                    {rootError && (
                      <span role="alert" className="pci-form-error">
                        {rootError}
                      </span>
                    )}
                    <div className="pci-form-navegacao">
                      {anterior >= 0 && (
                        <button type="button" className="pci-form-voltar" onClick={() => setEtapaAtual(anterior)}>
                          Voltar
                        </button>
                      )}
                      <button
                        type="submit"
                        className={classeBotao}
                        disabled={enviando}
                        // Duplo clique no "Próximo": o 2º clique cai no mesmo botão, já como "Revisar"/"Enviar".
                        onClick={(evento) => evento.detail > 1 && evento.preventDefault()}
                      >
                        {!ultimaEtapa ? 'Próximo' : revisar ? 'Revisar' : rotuloEnvio}
                      </button>
                    </div>
                  </form>
                )}
              </AtributosContext.Provider>
            </EscondidosContext.Provider>
          </RemocoesContext.Provider>
        </FieldIdPrefixContext.Provider>
      </BuscarOpcoesContext.Provider>
    </FormProvider>
  );
}
