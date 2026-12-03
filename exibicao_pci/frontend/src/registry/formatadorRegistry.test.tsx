import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatarData, formatarDataHora } from '../formatadores/datas';
import { formatarCnpj, formatarCpf, formatarTelefone } from '../formatadores/documentos';
import { formatarMoeda, formatarNumero } from '../formatadores/numeros';
import type { ColunaSchema } from '../types/schema';
import { formatadorRegistry, formatarTotal, formatarValor } from './formatadorRegistry';

function coluna(parcial: Partial<ColunaSchema>): ColunaSchema {
  return {
    name: 'c', label: 'C', tipo: 'texto', ordenavel: true, buscavel: false, filtravel: false,
    filtro: null, totalizar: '', config: {}, opcoes: null, ...parcial,
  };
}

function texto(no: ReturnType<typeof formatarValor>): string {
  return render(<>{no}</>).container.textContent ?? '';
}

// O Intl separa "R$" do número com espaço não separável.
const nbsp = (s: string) => s.replace(/ /g, ' ');

describe('formatadores', () => {
  it('números no padrão pt-BR', () => {
    expect(formatarNumero(1234.5)).toBe('1.234,5');
    expect(formatarNumero('12.50', 2)).toBe('12,50');
    expect(formatarNumero(3, 0)).toBe('3');
    expect(formatarNumero('abc')).toBe('abc');
    expect(nbsp(formatarMoeda('1234.5'))).toBe('R$ 1.234,50');
  });

  it('datas sem deslocar o dia pelo fuso', () => {
    expect(formatarData('2026-03-01')).toBe('01/03/2026');
    expect(formatarData('ontem')).toBe('ontem');
    const iso = '2026-03-10T14:30:00-03:00';
    expect(formatarDataHora(iso)).toBe(
      new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso)),
    );
    expect(formatarDataHora('x')).toBe('x');
  });

  it('documentos e telefone', () => {
    expect(formatarCpf('12345678909')).toBe('123.456.789-09');
    expect(formatarCnpj('11222333000181')).toBe('11.222.333/0001-81');
    expect(formatarTelefone('11912345678')).toBe('(11) 91234-5678');
    expect(formatarTelefone('1132345678')).toBe('(11) 3234-5678');
    expect(formatarCpf('123')).toBe('123');
  });
});

describe('decimal', () => {
  const decimal = (config: Record<string, unknown>) => coluna({ tipo: 'decimal', config });

  it('inteiro sem casas, fracionário com as casas do campo', () => {
    expect(texto(formatarValor('4.00', decimal({ casas: 2 })))).toBe('4');
    expect(texto(formatarValor('1234.00', decimal({ casas: 2 })))).toBe('1.234');
    expect(texto(formatarValor('4.5', decimal({ casas: 2 })))).toBe('4,50');
    expect(texto(formatarValor(-3, decimal({ casas: 2 })))).toBe('-3');
  });

  it('casas_fixas mantém as casas sempre', () => {
    expect(texto(formatarValor('4.00', decimal({ casas: 2, casas_fixas: true })))).toBe('4,00');
  });

  it('moeda não muda', () => {
    expect(nbsp(texto(formatarValor('4', coluna({ tipo: 'moeda' }))))).toBe('R$ 4,00');
  });

  it('rodapé segue a regra da coluna', () => {
    expect(texto(formatarTotal('12.00', coluna({ tipo: 'decimal', totalizar: 'soma', config: { casas: 2 } })))).toBe('Total: 12');
    expect(texto(formatarTotal('12.25', coluna({ tipo: 'decimal', totalizar: 'soma', config: { casas: 2 } })))).toBe('Total: 12,25');
  });
});

describe('formatarValor', () => {
  it('vazio vira traço', () => {
    for (const valor of [null, undefined, '']) expect(texto(formatarValor(valor, coluna({})))).toBe('—');
  });

  it('usa o formatador do tipo, com prefixo e sufixo', () => {
    expect(texto(formatarValor('10.5', coluna({ tipo: 'decimal', config: { casas: 2, sufixo: ' kg' } })))).toBe('10,50 kg');
    expect(texto(formatarValor(true, coluna({ tipo: 'booleano' })))).toBe('Sim');
    expect(texto(formatarValor(false, coluna({ tipo: 'booleano' })))).toBe('Não');
    expect(texto(formatarValor({ a: 1 }, coluna({ tipo: 'desconhecido' })))).toBe('{"a":1}');
  });

  it('email vira link', () => {
    const { getByRole } = render(<>{formatarValor('a@b.com', coluna({ tipo: 'email' }))}</>);
    expect(getByRole('link')).toHaveAttribute('href', 'mailto:a@b.com');
  });

  it('o host pode registrar formatadores', () => {
    formatadorRegistry.estrela = (valor) => '★'.repeat(Number(valor));
    expect(texto(formatarValor(3, coluna({ tipo: 'estrela' })))).toBe('★★★');
    delete formatadorRegistry.estrela;
  });

  it('totais: contagem inteira e média de inteiros com 2 casas', () => {
    expect(texto(formatarTotal(3, coluna({ tipo: 'texto', totalizar: 'contagem' })))).toBe('Qtd.: 3');
    expect(texto(formatarTotal(14 / 3, coluna({ tipo: 'numero', totalizar: 'media' })))).toBe('Média: 4,67');
    expect(nbsp(texto(formatarTotal('114.75', coluna({ tipo: 'moeda', totalizar: 'soma' }))))).toBe('Total: R$ 114,75');
  });
});
