import { useEffect, useRef, useState } from 'react';
import type { Chart as ChartJS, ChartConfiguration } from 'chart.js';
import { MensagemErro } from '../componentes/ui';
import { CORES_GRAFICO } from '../estilos/cores';
import { useBlocoDados } from '../hooks/useBlocoDados';
import type { BlocoDoTipo, DadosGrafico, TipoGrafico } from '../tipos';
import estilos from './blocos.module.css';
import { ComDados, SEM_DATASOURCE } from './dinamicos';

const CIRCULARES: TipoGrafico[] = ['pie', 'doughnut', 'polarArea'];

export function montarConfiguracao(dados: DadosGrafico, tipoPadrao: TipoGrafico): ChartConfiguration {
  const tipo = dados.tipo_grafico ?? tipoPadrao;
  const cores = dados.cores?.length ? dados.cores : CORES_GRAFICO;
  const circular = CIRCULARES.includes(tipo);

  return {
    type: tipo,
    data: {
      labels: dados.labels,
      datasets: dados.datasets.map((ds, i) => {
        const cor = cores[i % cores.length];
        return {
          label: ds.label,
          data: ds.data,
          // Gráficos circulares colorem cada fatia; os demais, cada série.
          backgroundColor: circular ? cores : cor,
          borderColor: circular ? '#ffffff' : cor,
          borderWidth: 1,
          tension: 0.1,
        };
      }),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: dados.datasets.length > 1 || circular,
          position: 'bottom',
        },
      },
    },
  };
}

function Canvas({ dados, tipoPadrao }: { dados: DadosGrafico; tipoPadrao: TipoGrafico }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let grafico: ChartJS | undefined;
    let cancelado = false;

    // Chart.js (~200 KB) só é baixado se a página tiver um gráfico.
    import('chart.js/auto')
      .then(({ default: Chart }) => {
        if (cancelado || !canvasRef.current) return;
        grafico = new Chart(canvasRef.current, montarConfiguracao(dados, tipoPadrao));
      })
      .catch((e: unknown) => {
        console.error('paginas_pci: falha ao carregar Chart.js', e);
        if (!cancelado) setErro('Não foi possível carregar o gráfico.');
      });

    return () => {
      cancelado = true;
      grafico?.destroy();
    };
  }, [dados, tipoPadrao]);

  if (erro) return <MensagemErro texto={erro} />;
  return <canvas ref={canvasRef} role="img" aria-label="Gráfico" />;
}

function GraficoDinamico({ bloco }: { bloco: BlocoDoTipo<'grafico'> }) {
  const estado = useBlocoDados<DadosGrafico>(bloco.id);
  const altura = bloco.config.altura ?? 300;
  return (
    <div className={estilos.grafico} style={{ height: altura }}>
      <ComDados estado={estado}>
        {(dados) => <Canvas dados={dados} tipoPadrao={bloco.config.tipo_grafico ?? 'bar'} />}
      </ComDados>
    </div>
  );
}

export function Grafico({ bloco }: { bloco: BlocoDoTipo<'grafico'> }) {
  if (!bloco.dinamico) return <MensagemErro texto={SEM_DATASOURCE} />;
  return <GraficoDinamico bloco={bloco} />;
}
