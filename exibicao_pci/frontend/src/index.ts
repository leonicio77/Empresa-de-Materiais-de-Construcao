export { ExibicaoDados } from './components/ExibicaoDados';
export type { ExibicaoDadosProps, InfoCache } from './components/ExibicaoDados';

export { useExibicao } from './hooks/useExibicao';
export type { EstadoExibicao } from './hooks/useExibicao';

export { consultarLocal } from './dados/local';
export type { CopiaOffline } from './dados/local';

export { baixarCsv, comQuery, ehErroDoServidor, ErroHttp, fontePadrao, paramsParaExportacao, paramsParaQuery } from './dados/consulta';

export { formatadorRegistry, formatarValor } from './registry/formatadorRegistry';
export type { Formatador } from './registry/formatadorRegistry';
export { formatarMoeda, formatarNumero } from './formatadores/numeros';
export { formatarData, formatarDataHora } from './formatadores/datas';
export { formatarCnpj, formatarCpf, formatarTelefone } from './formatadores/documentos';

export type {
  ColunaSchema,
  ExibicaoEmbutida,
  ExibicaoSchema,
  FonteDados,
  Linha,
  OpcaoColuna,
  ParametrosConsulta,
  RespostaDados,
  TipoColuna,
  TipoFiltro,
  Totalizacao,
} from './types/schema';
