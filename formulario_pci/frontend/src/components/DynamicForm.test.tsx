import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DynamicForm, valoresIniciais } from './DynamicForm';
import { SubmitError } from './SubmitError';
import { fieldRegistry } from '../registry/fieldRegistry';
import type { BuscarOpcoes, FieldSchema, FormSchema, NestedSchema } from '../types/schema';

function schemaWith(fields: FormSchema['fields']): FormSchema {
  return { fields, nested: [] };
}

describe('DynamicForm', () => {
  it('renders one field per schema entry, resolved via the field registry', () => {
    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
          { name: 'idade', type: 'number', label: 'Idade', required: false, options: null, fk: null, config: {} },
        ])}
        onSubmit={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Nome')).toBeInTheDocument();
    expect(screen.getByLabelText('Idade')).toBeInTheDocument();
  });

  it('silently skips fields whose type has no registered component', () => {
    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
          { name: 'foto', type: 'upload', label: 'Foto', required: false, options: null, fk: null, config: {} },
        ])}
        onSubmit={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Nome')).toBeInTheDocument();
    expect(screen.queryByLabelText('Foto')).not.toBeInTheDocument();
  });

  it('shows initialErrors next to their fields and the others in the form error', async () => {
    const { container } = render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
        ])}
        initialData={{ nome: 'Ana' }}
        initialErrors={{ nome: ['Já existe.'], non_field_errors: ['Tente outro nome.'] }}
        onSubmit={vi.fn()}
      />
    );

    expect(await screen.findByText('Já existe.')).toBeInTheDocument();
    expect(container.querySelector('.pci-form-error')).toHaveTextContent('Tente outro nome.');
    expect(screen.getByLabelText('Nome')).toHaveValue('Ana');
  });

  it('pre-fills fields from initialData', () => {
    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
        ])}
        initialData={{ nome: 'Maria' }}
        onSubmit={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Nome')).toHaveValue('Maria');
  });

  it('blocks submit and shows an error when a required field is empty', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
        ])}
        onSubmit={onSubmit}
      />
    );

    await user.click(screen.getByRole('button', { name: /enviar/i }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('calls onSubmit with the form payload and onSaved once it resolves', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onSaved = vi.fn();

    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
        ])}
        onSubmit={onSubmit}
        onSaved={onSaved}
      />
    );

    await user.type(screen.getByLabelText('Nome'), 'Maria');
    await user.click(screen.getByRole('button', { name: /enviar/i }));

    expect(onSubmit).toHaveBeenCalledWith({ nome: 'Maria' }, expect.anything());
    expect(await screen.findByText(/enviar/i)).toBeInTheDocument();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('entrega os rótulos das opções escolhidas no envio (sob demanda)', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'cor', type: 'select', label: 'Cor', required: true, options: [{ value: 'az', label: 'Azul' }], fk: null, config: {} },
        ])}
        initialData={{ cor: 'az' }}
        onSubmit={onSubmit}
      />
    );
    await user.click(screen.getByRole('button', { name: /enviar/i }));
    const extras = onSubmit.mock.calls[0][1];
    expect(await extras.rotulos()).toEqual({ cor: 'Azul' });
  });

  it('does not call onSaved when onSubmit rejects', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(new Error('falhou'));
    const onSaved = vi.fn();

    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
        ])}
        onSubmit={onSubmit}
        onSaved={onSaved}
      />
    );

    await user.type(screen.getByLabelText('Nome'), 'Maria');
    await user.click(screen.getByRole('button', { name: /enviar/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('falhou');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('uses submitLabel and submitClassName on the submit button', () => {
    render(
      <DynamicForm revisar={false}
        schema={schemaWith([])}
        submitLabel="Salvar"
        submitClassName="meu-botao"
        onSubmit={vi.fn()}
      />
    );

    const botao = screen.getByRole('button', { name: 'Salvar' });
    expect(botao).toHaveClass('pci-form-submit', 'meu-botao');
  });

  it('prefixes every field id with idPrefix so several forms can share a page', () => {
    const fields: FieldSchema[] = Object.keys(fieldRegistry).map((type) => ({
      name: `campo_${type}`,
      type,
      label: `Campo ${type}`,
      required: false,
      options: type === 'picker' || type === 'multi' ? [{ label: 'A', value: 'a' }] : null,
      fk: null,
      config: {},
    }));
    const { container } = render(
      <>
        <DynamicForm revisar={false} schema={schemaWith(fields)} idPrefix="f1-" onSubmit={vi.fn()} />
        <DynamicForm revisar={false} schema={schemaWith(fields)} idPrefix="f2-" onSubmit={vi.fn()} />
      </>
    );

    const labels = Array.from(container.querySelectorAll('label[for]'));
    expect(labels).toHaveLength(fields.length * 2);
    const ids = labels.map((label) => label.getAttribute('for') ?? '');
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^f[12]-campo_/);
      expect(document.getElementById(id)).not.toBeNull();
    }
  });

  it('marks required fields with the pci-field-required class', () => {
    const { container } = render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
          { name: 'obs', type: 'textarea', label: 'Obs', required: false, options: null, fk: null, config: {} },
        ])}
        onSubmit={vi.fn()}
      />
    );

    const obrigatorios = container.querySelectorAll('.pci-field-required');
    expect(obrigatorios).toHaveLength(1);
    expect(obrigatorios[0]).toContainElement(screen.getByLabelText('Nome'));
  });

  it('disables the submit button while onSubmit is pending', async () => {
    const user = userEvent.setup();
    let resolver!: () => void;
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => { resolver = resolve; }));

    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
        ])}
        onSubmit={onSubmit}
      />
    );

    await user.type(screen.getByLabelText('Nome'), 'Maria');
    await user.click(screen.getByRole('button', { name: /enviar/i }));

    expect(screen.getByRole('button', { name: /enviar/i })).toBeDisabled();
    resolver();
    await waitFor(() => expect(screen.getByRole('button', { name: /enviar/i })).toBeEnabled());
  });

  it('clears the fields after a successful submit when resetOnSuccess is set', async () => {
    const user = userEvent.setup();

    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
        ])}
        resetOnSuccess
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />
    );

    await user.type(screen.getByLabelText('Nome'), 'Maria');
    await user.click(screen.getByRole('button', { name: /enviar/i }));

    await waitFor(() => expect(screen.getByLabelText('Nome')).toHaveValue(''));
  });

  it('shows server field errors next to each field and the rest as a form error', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(
      new SubmitError('Dados inválidos.', {
        nome: ['Já existe um registro com este nome.'],
        non_field_errors: ['Combinação inválida.'],
      })
    );

    const { container } = render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
        ])}
        onSubmit={onSubmit}
      />
    );

    await user.type(screen.getByLabelText('Nome'), 'Maria');
    await user.click(screen.getByRole('button', { name: /enviar/i }));

    const campo = container.querySelector('.pci-field') as HTMLElement;
    expect(await within(campo).findByRole('alert')).toHaveTextContent('Já existe um registro com este nome.');
    const erroForm = container.querySelector('.pci-form-error');
    expect(erroForm).toHaveTextContent('Dados inválidos.');
    expect(erroForm).toHaveTextContent('Combinação inválida.');
  });

  it('accepts any Error carrying fieldErrors, not only SubmitError', async () => {
    const user = userEvent.setup();
    const erro = Object.assign(new Error('Inválido.'), { fieldErrors: { nome: 'Nome repetido.' } });

    render(
      <DynamicForm revisar={false}
        schema={schemaWith([
          { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
        ])}
        onSubmit={vi.fn().mockRejectedValue(erro)}
      />
    );

    await user.type(screen.getByLabelText('Nome'), 'Maria');
    await user.click(screen.getByRole('button', { name: /enviar/i }));

    expect(await screen.findByText('Nome repetido.')).toBeInTheDocument();
  });
});

const texto = (name: string, label: string, required = true): FieldSchema => ({
  name, type: 'text', label, required, options: null, fk: null, config: {},
});

const pedido: FormSchema = {
  fields: [texto('cliente', 'Cliente'), texto('observacao', 'Observação', false)],
  nested: [{ name: 'itens', label: 'Itens', min: 1, max: 2, fields: [texto('descricao', 'Descrição')] }],
  etapas: [
    { titulo: 'Dados', campos: ['cliente', 'observacao'], nested: [] },
    { titulo: 'Itens', campos: [], nested: ['itens'] },
  ],
};

async function preencherPedido(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Cliente'), 'Ana');
  await user.click(screen.getByRole('button', { name: 'Próximo' }));
  await user.click(await screen.findByRole('button', { name: 'Adicionar em Itens' }));
  await user.type(screen.getByLabelText('Descrição'), 'Caneta');
}

describe('DynamicForm com etapas, inline e revisão', () => {
  it('Próximo valida só a etapa atual; Voltar mantém os valores', async () => {
    const user = userEvent.setup();
    render(<DynamicForm schema={pedido} onSubmit={vi.fn()} />);

    expect(screen.getByText('Etapa 1 de 2 · Dados')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    expect(await screen.findByText('Cliente é obrigatório')).toBeInTheDocument();
    expect(screen.getByText('Etapa 1 de 2 · Dados')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Cliente'), 'Ana');
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    expect(await screen.findByText('Etapa 2 de 2 · Itens')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByLabelText('Cliente')).toHaveValue('Ana');
  });

  it('valida o mínimo de linhas antes da revisão', async () => {
    const user = userEvent.setup();
    render(<DynamicForm schema={pedido} onSubmit={vi.fn()} />);
    await user.type(screen.getByLabelText('Cliente'), 'Ana');
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    await user.click(await screen.findByRole('button', { name: 'Revisar' }));
    expect(await screen.findByText('Mínimo de 1 item(ns).')).toBeInTheDocument();
  });

  it('revisa, volta para editar e confirma o envio', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DynamicForm schema={pedido} onSubmit={onSubmit} />);
    await preencherPedido(user);
    await user.click(screen.getByRole('button', { name: 'Revisar' }));

    expect(await screen.findByText('Confira os dados antes de enviar.')).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Editar Dados' }));
    expect(screen.getByText('Etapa 1 de 2 · Dados')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    await user.click(await screen.findByRole('button', { name: 'Revisar' }));
    await user.click(await screen.findByRole('button', { name: 'Enviar' }));

    expect(onSubmit).toHaveBeenCalledWith({ cliente: 'Ana', observacao: '', itens: [{ descricao: 'Caneta' }] }, expect.anything());
  });

  it('erro do servidor numa linha volta para a etapa e para o campo', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(new SubmitError('Verifique.', { itens: [{ descricao: ['Inválida.'] }] }));
    render(<DynamicForm schema={pedido} onSubmit={onSubmit} />);
    await preencherPedido(user);
    await user.click(screen.getByRole('button', { name: 'Revisar' }));
    await user.click(await screen.findByRole('button', { name: 'Enviar' }));

    expect(await screen.findByText('Inválida.')).toBeInTheDocument();
    expect(screen.getByText('Etapa 2 de 2 · Itens')).toBeInTheDocument();
  });

  it('erro de quantidade do servidor aparece no bloco', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(new SubmitError('Verifique.', { itens: ['Máximo de 2 item(ns).'] }));
    render(<DynamicForm schema={pedido} onSubmit={onSubmit} />);
    await preencherPedido(user);
    await user.click(screen.getByRole('button', { name: 'Revisar' }));
    await user.click(await screen.findByRole('button', { name: 'Enviar' }));

    expect(await screen.findByText('Máximo de 2 item(ns).')).toBeInTheDocument();
  });
});

describe('DynamicForm: robustez das etapas e do payload', () => {
  it('schema trocado por um com menos etapas mostra a última disponível', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<DynamicForm schema={pedido} onSubmit={vi.fn()} />);
    await user.type(screen.getByLabelText('Cliente'), 'Ana');
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    expect(await screen.findByText('Etapa 2 de 2 · Itens')).toBeInTheDocument();

    rerender(<DynamicForm schema={{ ...pedido, etapas: [pedido.etapas![0]!] }} onSubmit={vi.fn()} />);
    expect(screen.getByLabelText('Cliente')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revisar' })).toBeInTheDocument();
  });

  it('o segundo clique de um duplo clique no Próximo não envia a última etapa', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const semMinimo: FormSchema = { ...pedido, nested: [{ ...pedido.nested![0]!, min: 0 }] };
    render(<DynamicForm schema={semMinimo} revisar={false} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText('Cliente'), 'Ana');
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    await screen.findByText('Etapa 2 de 2 · Itens');

    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }), { detail: 2 });
    await new Promise((r) => setTimeout(r, 50));
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });

  it('remoções depois de um envio com erro não alteram o payload já entregue', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValueOnce(new SubmitError('Verifique.'));
    const schema: FormSchema = {
      fields: [texto('cliente', 'Cliente')],
      nested: [{ name: 'itens', label: 'Itens', min: 0, max: null, fields: [texto('descricao', 'Descrição')] }],
    };
    render(
      <DynamicForm
        schema={schema}
        initialData={{ cliente: 'Ana', itens: [{ id: 7, descricao: 'A' }, { id: 8, descricao: 'B' }] }}
        mode="edit"
        revisar={false}
        onSubmit={onSubmit}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Remover Itens 1' }));
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(await screen.findByText('Verifique.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remover Itens 1' }));
    expect(onSubmit.mock.calls[0]![0]._removidos).toEqual({ itens: [7] });
  });
});

describe('DynamicForm com campos condicionais e calculados', () => {
  const c = (name: string, type: string, label: string, extra: Partial<FieldSchema> = {}): FieldSchema => ({
    name, type, label, required: false, options: null, fk: null, config: {}, ...extra,
  });
  const apontamento: FormSchema = {
    fields: [
      c('parada', 'checkbox', 'Houve parada'),
      c('motivo', 'text', 'Motivo', { required: true, mostrarSe: { campo: 'parada', valores: [true] } }),
      c('detalhe', 'text', 'Detalhe', { mostrarSe: { campo: 'motivo', valores: ['outro'] } }),
      c('inicial', 'number', 'Peso inicial'),
      c('final', 'number', 'Peso final'),
      c('ganho', 'number', 'Ganho', {
        formula: { op: '-', a: { campo: 'final' }, b: { campo: 'inicial' } }, readonly: true, config: { casas: 2 },
      }),
    ],
    nested: [],
  };

  it('mostra e esconde conforme o controlador, em cascata', async () => {
    const user = userEvent.setup();
    render(<DynamicForm revisar={false} schema={apontamento} onSubmit={vi.fn()} />);
    expect(screen.queryByLabelText('Motivo')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Houve parada'));
    await user.type(screen.getByLabelText('Motivo'), 'outro');
    expect(screen.getByLabelText('Detalhe')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Houve parada'));
    expect(screen.queryByLabelText('Motivo')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Detalhe')).not.toBeInTheDocument();
  });

  it('obrigatório escondido não bloqueia e sai do payload', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DynamicForm revisar={false} schema={apontamento} onSubmit={onSubmit} />);
    await user.click(screen.getByLabelText('Houve parada'));
    await user.type(screen.getByLabelText('Motivo'), 'quebra');
    await user.click(screen.getByLabelText('Houve parada'));
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('motivo');
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('detalhe');
  });

  it('obrigatório visível bloqueia', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DynamicForm revisar={false} schema={apontamento} onSubmit={onSubmit} />);
    await user.click(screen.getByLabelText('Houve parada'));
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('Motivo é obrigatório')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('calculado atualiza, é só leitura e vai no payload', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DynamicForm revisar={false} schema={apontamento} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText('Peso inicial'), '10');
    // Inteiros: <input type="number"> sem step bloqueia o submit com decimal (validação nativa).
    await user.type(screen.getByLabelText('Peso final'), '13');
    const ganho = screen.getByLabelText('Ganho');
    await waitFor(() => expect(ganho).toHaveValue(3));
    expect(ganho).toHaveAttribute('readonly');
    expect(ganho.closest('.pci-field')).toHaveClass('pci-field-calculado');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ ganho: 3 }), expect.anything()));
  });

  it('calcula nas linhas do inline e soma no mestre', async () => {
    const user = userEvent.setup();
    const pedido: FormSchema = {
      fields: [c('total', 'number', 'Total', { formula: { soma: { inline: 'itens', campo: 'subtotal' } }, readonly: true, config: { casas: 2 } })],
      nested: [{
        name: 'itens', label: 'Itens', min: 0, max: null,
        fields: [
          c('qtd', 'number', 'Qtd'), c('preco', 'number', 'Preço'),
          c('subtotal', 'number', 'Subtotal', { formula: { op: '*', a: { campo: 'qtd' }, b: { campo: 'preco' } }, readonly: true }),
        ],
      }],
    };
    render(<DynamicForm revisar={false} schema={pedido} onSubmit={vi.fn()} />);
    for (const [qtd, preco] of [['2', '1.25'], ['1', '3']]) {
      await user.click(screen.getByRole('button', { name: 'Adicionar em Itens' }));
      const linhas = screen.getAllByRole('group', { name: /^Itens \d+$/ });
      const linha = within(linhas[linhas.length - 1]!);
      await user.type(linha.getByLabelText('Qtd'), qtd!);
      await user.type(linha.getByLabelText('Preço'), preco!);
    }
    await waitFor(() => expect(screen.getByLabelText('Total')).toHaveValue(5.5));
    expect(within(screen.getByRole('group', { name: 'Itens 1' })).getByLabelText('Subtotal')).toHaveValue(2.5);
  });

  it('revisão omite o escondido e mostra o calculado', async () => {
    const user = userEvent.setup();
    render(<DynamicForm schema={apontamento} onSubmit={vi.fn()} />);
    await user.type(screen.getByLabelText('Peso inicial'), '10');
    await user.type(screen.getByLabelText('Peso final'), '12');
    await user.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByText('Confira os dados antes de enviar.')).toBeInTheDocument();
    expect(screen.queryByText('Motivo')).not.toBeInTheDocument();
    expect(screen.getByText('Ganho')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('etapa sem campo visível é pulada', async () => {
    const user = userEvent.setup();
    const comEtapas: FormSchema = {
      ...apontamento,
      etapas: [
        { titulo: 'Dados', campos: ['parada', 'inicial', 'final', 'ganho'], nested: [] },
        { titulo: 'Parada', campos: ['motivo', 'detalhe'], nested: [] },
        { titulo: 'Fim', campos: [], nested: [] },
      ],
      fields: [...apontamento.fields, c('obs', 'text', 'Obs')],
    };
    comEtapas.etapas![2]!.campos.push('obs');
    render(<DynamicForm schema={comEtapas} onSubmit={vi.fn()} />);
    expect(screen.getByText('Etapa 1 de 2 · Dados')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    expect(await screen.findByText('Etapa 2 de 2 · Fim')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    await user.click(screen.getByLabelText('Houve parada'));
    expect(screen.getByText('Etapa 1 de 3 · Dados')).toBeInTheDocument();
  });
});

describe('DynamicForm: condição por atributo da FK (via)', () => {
  const c = (name: string, type: string, label: string, extra: Partial<FieldSchema> = {}): FieldSchema => ({
    name, type, label, required: false, options: null, fk: null, config: {}, ...extra,
  });
  const via = (valores: string[]) => ({ campo: 'mercadoria', via: 'unidade__sigla', valores });
  const saida: FormSchema = {
    fields: [],
    nested: [{
      name: 'itens', label: 'Itens', min: 1, max: null,
      fields: [
        c('mercadoria', 'picker', 'Mercadoria', {
          required: true,
          fk: { endpoint: '/opcoes/itens.mercadoria/', labelField: 'label', atributos: ['unidade__sigla'] },
        }),
        c('qtde', 'number', 'Qtde', { mostrarSe: via(['un']) }),
        c('peso', 'text', 'Peso', { required: true, mostrarSe: via(['kg']) }),
        c('litros', 'text', 'Litros', { mostrarSe: via(['l']) }),
      ],
    }],
  };
  const MERCADORIAS = [
    { value: 1, label: 'Arroz', atributos: { unidade__sigla: 'kg' } },
    { value: 2, label: 'Caneta', atributos: { unidade__sigla: 'un' } },
    { value: 3, label: 'Leite', atributos: { unidade__sigla: 'l' } },
    { value: 4, label: 'Fita', atributos: { unidade__sigla: null } },
  ];
  const buscar = (completo = true): BuscarOpcoes => async (_f, filtro) => ({
    opcoes: filtro.ids ? MERCADORIAS.filter((m) => filtro.ids!.includes(String(m.value))) : MERCADORIAS,
    completo,
  });
  const linha = (n: number) => within(screen.getByRole('group', { name: `Itens ${n}` }));
  const visiveis = (n: number) => ['Qtde', 'Peso', 'Litros'].filter((r) => linha(n).queryByLabelText(r));

  async function adicionarLinha(user: ReturnType<typeof userEvent.setup>, mercadoria: string) {
    await user.click(screen.getByRole('button', { name: 'Adicionar em Itens' }));
    const n = screen.getAllByRole('group', { name: /^Itens \d+$/ }).length;
    const select = await linha(n).findByRole('combobox', { name: 'Mercadoria' });
    await waitFor(() => expect(select).toBeEnabled());
    await user.selectOptions(linha(n).getByRole('combobox', { name: 'Mercadoria' }), mercadoria);
    return n;
  }

  it('cada linha mostra só o campo da unidade do produto escolhido', async () => {
    const user = userEvent.setup();
    render(<DynamicForm revisar={false} schema={saida} buscarOpcoes={buscar()} onSubmit={vi.fn()} />);
    await adicionarLinha(user, 'Arroz');
    await adicionarLinha(user, 'Caneta');
    await adicionarLinha(user, 'Fita');
    await waitFor(() => expect(visiveis(1)).toEqual(['Peso']));
    expect(visiveis(2)).toEqual(['Qtde']);
    expect(visiveis(3)).toEqual([]);
  });

  it('trocar o produto troca o campo e descarta o valor do que sumiu', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DynamicForm revisar={false} schema={saida} buscarOpcoes={buscar()} onSubmit={onSubmit} />);
    await adicionarLinha(user, 'Arroz');
    await user.type(await linha(1).findByLabelText('Peso'), '5kg');
    await user.selectOptions(linha(1).getByRole('combobox', { name: 'Mercadoria' }), 'Leite');
    await user.type(await linha(1).findByLabelText('Litros'), '2L');
    expect(visiveis(1)).toEqual(['Litros']);
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const [item] = onSubmit.mock.calls[0][0].itens;
    expect(item).toMatchObject({ mercadoria: '3', litros: '2L' });
    expect(item.peso ?? null).toBeNull();
  });

  it('a revisão mostra o campo da unidade de cada linha (inclusive com negar)', async () => {
    const user = userEvent.setup();
    const comNegar: FormSchema = {
      ...saida,
      nested: [{
        ...saida.nested![0]!,
        fields: saida.nested![0]!.fields.map((f) =>
          f.name === 'qtde' ? { ...f, mostrarSe: { ...via(['kg', 'l']), negar: true } } : f),
      }],
    };
    render(<DynamicForm schema={comNegar} buscarOpcoes={buscar()} onSubmit={vi.fn()} />);
    await adicionarLinha(user, 'Arroz');
    await user.type(await linha(1).findByLabelText('Peso'), '2,5');
    await adicionarLinha(user, 'Caneta');
    await user.type(await linha(2).findByLabelText('Qtde'), '3');
    await user.click(screen.getByRole('button', { name: 'Revisar' }));
    const itens = await screen.findAllByRole('listitem');
    expect(itens[0]).toHaveTextContent('Peso: 2,5');
    expect(itens[0]).not.toHaveTextContent('Qtde');
    expect(itens[1]).toHaveTextContent('Qtde: 3');
    expect(itens[1]).not.toHaveTextContent('Peso');
  });

  it('obrigatório que ficou visível pela unidade bloqueia na linha', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DynamicForm revisar={false} schema={saida} buscarOpcoes={buscar()} onSubmit={onSubmit} />);
    await adicionarLinha(user, 'Caneta');
    await adicionarLinha(user, 'Arroz');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await linha(2).findByText('Peso é obrigatório')).toBeInTheDocument();
    expect(linha(1).queryByText('Peso é obrigatório')).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('na edição (autocomplete), mostra o campo depois de buscar os atributos por id', async () => {
    render(
      <DynamicForm revisar={false} schema={saida} buscarOpcoes={buscar(false)} onSubmit={vi.fn()}
        initialData={{ itens: [{ id: 9, mercadoria: 3, litros: '1L' }] }} />,
    );
    expect(await linha(1).findByLabelText('Litros')).toHaveValue('1L');
    expect(visiveis(1)).toEqual(['Litros']);
  });
});

describe('valoresIniciais: inline de número exato de linhas', () => {
  const campos: FieldSchema[] = [
    { name: 'preco', label: 'Preço', type: 'number', required: false } as FieldSchema,
    { name: 'nome', label: 'Nome', type: 'text', required: false } as FieldSchema,
  ];
  const bloco = (extra: Partial<NestedSchema> = {}): NestedSchema => ({ name: 'itens', label: 'Itens', fields: campos, min: 1, max: 1, ...extra });

  it('criação sem dados abre com as linhas vazias', () => {
    expect(valoresIniciais([bloco({ min: 2, max: 2 })], undefined, 'create')).toEqual({
      itens: [{ preco: undefined, nome: '' }, { preco: undefined, nome: '' }],
    });
    expect(valoresIniciais([bloco()], { produto: '5' }, 'create')).toEqual({ produto: '5', itens: [{ preco: undefined, nome: '' }] });
  });

  it('não mexe em dados existentes, edição, linhas fixas, inline opcional nem sem máximo', () => {
    expect(valoresIniciais([bloco({ max: null })], undefined, 'create')).toBeUndefined();
    expect(valoresIniciais([bloco({ max: 3 })], undefined, 'create')).toBeUndefined();
    const dados = { itens: [] };
    expect(valoresIniciais([bloco()], dados, 'create')).toBe(dados);
    expect(valoresIniciais([bloco()], undefined, 'edit')).toBeUndefined();
    expect(valoresIniciais([bloco({ fixas: true })], undefined, 'create')).toBeUndefined();
    expect(valoresIniciais([bloco({ min: 0 })], undefined, 'create')).toBeUndefined();
  });
});
